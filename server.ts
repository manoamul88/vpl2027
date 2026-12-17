import express from 'express';
import http from 'http';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  ActivityLogItem,
  AuctionState,
  ClientWsMessage,
  ServerWsMessage,
  TeamAuctionSnapshot,
} from './src/shared/types.ts';
import {
  AUCTION_POOL_TARGET,
  PLAYER_BASE_POINTS,
  TEAM_TOTAL_BUDGET,
  VPL_PLAYER_MAP,
  VPL_TEAM_MAP,
  VPL_TEAMS,
  getDefaultAuctionPoolIds,
} from './src/shared/vplData.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const STATE_FILE = path.join(os.tmpdir(), 'vpl-auction-state-v1.json');

export const MIN_SQUAD_QUOTA = 5;
export const MAX_SQUAD_QUOTA = 8;
const INITIAL_LOT_SECONDS = 25;
const BID_RESET_SECONDS = 15;

function createInitialState(): AuctionState {
  const pool = getDefaultAuctionPoolIds();
  const teamBudgets: Record<string, TeamAuctionSnapshot> = {};
  for (const team of VPL_TEAMS) {
    teamBudgets[team.id] = {
      teamId: team.id,
      remainingBudget: TEAM_TOTAL_BUDGET,
      spentBudget: 0,
      playerIds: [],
    };
  }

  return {
    auctionPoolIds: pool,
    currentLotIndex: 0,
    currentPlayerId: pool[0] ?? null,
    lotStatus: 'idle',
    currentBid: 0,
    highestBidderTeamId: null,
    bidHistory: [],
    lotEndsAt: null,
    remainingSecondsOnPause: null,
    soldRecords: {},
    unsoldIds: [],
    teamBudgets,
    activityFeed: [
      {
        id: `act-${Date.now()}`,
        type: 'system',
        message: `VPL Auction Room initialized with 20 teams (1000 PTS each) and ${pool.length} shortlisted players.`,
        timestamp: Date.now(),
      },
    ],
    connectedClients: 0,
    serverTime: Date.now(),
  };
}

function getMaxSafeBid(snapshot: TeamAuctionSnapshot): number {
  const draftedCount = snapshot.playerIds.length;
  if (draftedCount >= MAX_SQUAD_QUOTA) {
    return 0;
  }
  const remainingRequiredAfterThis = Math.max(0, MIN_SQUAD_QUOTA - draftedCount - 1);
  const reserve = remainingRequiredAfterThis * PLAYER_BASE_POINTS;
  return Math.max(0, snapshot.remainingBudget - reserve);
}

function pushActivity(state: AuctionState, item: Omit<ActivityLogItem, 'id' | 'timestamp'>): void {
  const entry: ActivityLogItem = {
    ...item,
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
  state.activityFeed = [entry, ...state.activityFeed].slice(0, 60);
}

async function loadPersistedState(): Promise<AuctionState> {
  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as AuctionState;
    if (
      parsed &&
      Array.isArray(parsed.auctionPoolIds) &&
      parsed.auctionPoolIds.length === AUCTION_POOL_TARGET &&
      parsed.teamBudgets &&
      Object.keys(parsed.teamBudgets).length === VPL_TEAMS.length
    ) {
      // If server restarted mid-countdown, pause cleanly so timer doesn't auto-expire unexpectedly
      if (parsed.lotStatus === 'live') {
        parsed.lotStatus = 'paused';
        parsed.remainingSecondsOnPause = INITIAL_LOT_SECONDS;
        parsed.lotEndsAt = null;
      }
      parsed.connectedClients = 0;
      parsed.serverTime = Date.now();
      return parsed;
    }
  } catch {
    // Fresh state on first run or invalid file
  }
  return createInitialState();
}

let persistTimer: NodeJS.Timeout | null = null;
function schedulePersist(state: AuctionState): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(async () => {
    try {
      const snapshot = { ...state, connectedClients: 0 };
      await fs.writeFile(STATE_FILE, JSON.stringify(snapshot), 'utf8');
    } catch {
      // Non-fatal persistence failure
    }
  }, 250);
}

function findNextPendingLotIndex(state: AuctionState, startFrom: number): number | null {
  const total = state.auctionPoolIds.length;
  for (let i = startFrom; i < total; i++) {
    const pid = state.auctionPoolIds[i];
    if (!state.soldRecords[pid] && !state.unsoldIds.includes(pid)) {
      return i;
    }
  }
  for (let i = 0; i < startFrom; i++) {
    const pid = state.auctionPoolIds[i];
    if (!state.soldRecords[pid] && !state.unsoldIds.includes(pid)) {
      return i;
    }
  }
  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  const state = await loadPersistedState();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastState(): void {
    state.connectedClients = wss.clients.size;
    state.serverTime = Date.now();
    const payload: ServerWsMessage = { type: 'auction:state', state };
    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
    schedulePersist(state);
  }

  function sendError(ws: WebSocket, message: string): void {
    if (ws.readyState === WebSocket.OPEN) {
      const payload: ServerWsMessage = { type: 'auction:error', message };
      ws.send(JSON.stringify(payload));
    }
  }

  function settleCurrentLotAsSold(viaTimer = false): string | null {
    const playerId = state.currentPlayerId;
    const winnerId = state.highestBidderTeamId;
    if (!playerId || !winnerId || state.currentBid < PLAYER_BASE_POINTS) {
      return 'Cannot hammer SOLD without an active bid.';
    }
    const teamSnapshot = state.teamBudgets[winnerId];
    const team = VPL_TEAM_MAP[winnerId];
    const player = VPL_PLAYER_MAP[playerId];
    if (!teamSnapshot || !team || !player) {
      return 'Invalid team or player record.';
    }
    if (teamSnapshot.remainingBudget < state.currentBid) {
      return `${team.name} does not have enough points remaining.`;
    }
    if (teamSnapshot.playerIds.length >= MAX_SQUAD_QUOTA) {
      return `${team.name} has already reached the maximum squad quota of ${MAX_SQUAD_QUOTA}.`;
    }

    teamSnapshot.remainingBudget -= state.currentBid;
    teamSnapshot.spentBudget += state.currentBid;
    if (!teamSnapshot.playerIds.includes(playerId)) {
      teamSnapshot.playerIds.push(playerId);
    }

    state.soldRecords[playerId] = {
      playerId,
      teamId: winnerId,
      price: state.currentBid,
      lotNumber: state.currentLotIndex + 1,
      timestamp: Date.now(),
    };
    state.unsoldIds = state.unsoldIds.filter((id) => id !== playerId);
    state.lotStatus = 'sold';
    state.lotEndsAt = null;
    state.remainingSecondsOnPause = null;

    pushActivity(state, {
      type: 'sold',
      teamId: winnerId,
      amount: state.currentBid,
      message: `${player.name} SOLD to ${team.name} (${team.shortCode}) for ${state.currentBid} PTS${viaTimer ? ' as clock expired' : ''}.`,
    });

    return null;
  }

  function settleCurrentLotAsUnsold(viaTimer = false): string | null {
    const playerId = state.currentPlayerId;
    if (!playerId) return 'No player currently on the block.';
    const player = VPL_PLAYER_MAP[playerId];
    if (!state.unsoldIds.includes(playerId) && !state.soldRecords[playerId]) {
      state.unsoldIds.push(playerId);
    }
    state.lotStatus = 'unsold';
    state.lotEndsAt = null;
    state.remainingSecondsOnPause = null;

    pushActivity(state, {
      type: 'unsold',
      message: `${player ? player.name : playerId} went UNSOLD${viaTimer ? ' (no opening bid before clock expired)' : ''}.`,
    });
    return null;
  }

  function loadLot(lotIndex: number, autoLive: boolean): void {
    const targetId = state.auctionPoolIds[lotIndex];
    if (!targetId) {
      state.lotStatus = 'completed';
      state.currentPlayerId = null;
      state.lotEndsAt = null;
      return;
    }
    state.currentLotIndex = lotIndex;
    state.currentPlayerId = targetId;
    state.currentBid = 0;
    state.highestBidderTeamId = null;
    state.bidHistory = [];
    state.remainingSecondsOnPause = null;
    if (state.soldRecords[targetId]) {
      state.lotStatus = 'sold';
      state.lotEndsAt = null;
    } else if (state.unsoldIds.includes(targetId)) {
      state.lotStatus = 'unsold';
      state.lotEndsAt = null;
    } else if (autoLive) {
      state.lotStatus = 'live';
      state.lotEndsAt = Date.now() + INITIAL_LOT_SECONDS * 1000;
    } else {
      state.lotStatus = 'idle';
      state.lotEndsAt = null;
    }
  }

  // Server-authoritative countdown expiration check
  setInterval(() => {
    if (state.lotStatus === 'live' && state.lotEndsAt !== null && Date.now() >= state.lotEndsAt) {
      if (state.highestBidderTeamId && state.currentBid >= PLAYER_BASE_POINTS) {
        settleCurrentLotAsSold(true);
      } else {
        settleCurrentLotAsUnsold(true);
      }
      broadcastState();
    }
  }, 400);

  wss.on('connection', (ws) => {
    state.connectedClients = wss.clients.size;
    state.serverTime = Date.now();
    ws.send(JSON.stringify({ type: 'auction:state', state } satisfies ServerWsMessage));
    broadcastState();

    ws.on('message', (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientWsMessage;
      } catch {
        sendError(ws, 'Malformed WebSocket message.');
        return;
      }

      switch (msg.type) {
        case 'bid:place': {
          const { teamId, amount } = msg;
          if (!state.currentPlayerId) {
            sendError(ws, 'No active player on the auction block.');
            return;
          }
          if (state.lotStatus !== 'idle' && state.lotStatus !== 'live') {
            sendError(ws, 'Bidding is only permitted when a lot is live or ready on the block.');
            return;
          }
          if (state.soldRecords[state.currentPlayerId]) {
            sendError(ws, 'This player has already been sold.');
            return;
          }

          const team = VPL_TEAM_MAP[teamId];
          const snapshot = state.teamBudgets[teamId];
          if (!team || !snapshot) {
            sendError(ws, 'Unknown franchise team.');
            return;
          }
          if (state.highestBidderTeamId === teamId) {
            sendError(ws, `${team.name} already holds the highest bid.`);
            return;
          }
          if (snapshot.playerIds.length >= MAX_SQUAD_QUOTA) {
            sendError(ws, `${team.name} has reached the maximum squad quota of ${MAX_SQUAD_QUOTA} players.`);
            return;
          }

          const numericAmount = Math.floor(Number(amount));
          if (!Number.isFinite(numericAmount)) {
            sendError(ws, 'Invalid bid amount.');
            return;
          }

          if (state.currentBid === 0) {
            if (numericAmount < PLAYER_BASE_POINTS) {
              sendError(ws, `Opening bid must be at least the base point of ${PLAYER_BASE_POINTS} PTS.`);
              return;
            }
          } else if (numericAmount < state.currentBid + 5) {
            sendError(ws, `Minimum increment is 5 PTS. Next valid bid is ${state.currentBid + 5} PTS.`);
            return;
          }

          if (numericAmount > snapshot.remainingBudget) {
            sendError(
              ws,
              `Insufficient purse: ${team.name} only has ${snapshot.remainingBudget} PTS remaining out of 1000 PTS.`
            );
            return;
          }

          const maxSafe = getMaxSafeBid(snapshot);
          if (numericAmount > maxSafe) {
            const neededAfter = Math.max(0, MIN_SQUAD_QUOTA - snapshot.playerIds.length - 1);
            sendError(
              ws,
              `Quota reserve rule: ${team.shortCode} must reserve ${neededAfter * PLAYER_BASE_POINTS} PTS for ${neededAfter} remaining required slot(s). Max allowed bid is ${maxSafe} PTS.`
            );
            return;
          }

          // Accept valid bid and start/extend live clock
          state.lotStatus = 'live';
          state.currentBid = numericAmount;
          state.highestBidderTeamId = teamId;
          state.bidHistory.push({
            id: `bid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            teamId,
            amount: numericAmount,
            timestamp: Date.now(),
          });

          const minClockEnd = Date.now() + BID_RESET_SECONDS * 1000;
          state.lotEndsAt = Math.max(state.lotEndsAt ?? 0, minClockEnd);

          const player = VPL_PLAYER_MAP[state.currentPlayerId];
          pushActivity(state, {
            type: 'bid',
            teamId,
            amount: numericAmount,
            message: `${team.shortCode} bids ${numericAmount} PTS for ${player?.name ?? state.currentPlayerId}.`,
          });
          broadcastState();
          break;
        }

        case 'bid:undo': {
          if (state.lotStatus !== 'live' && state.lotStatus !== 'paused') {
            sendError(ws, 'Can only undo bids on an active lot.');
            return;
          }
          if (state.bidHistory.length === 0) {
            sendError(ws, 'No bids to undo for this lot.');
            return;
          }
          const removed = state.bidHistory.pop()!;
          const prev = state.bidHistory[state.bidHistory.length - 1];
          state.currentBid = prev ? prev.amount : 0;
          state.highestBidderTeamId = prev ? prev.teamId : null;
          if (state.lotStatus === 'live') {
            state.lotEndsAt = Date.now() + BID_RESET_SECONDS * 1000;
          }
          pushActivity(state, {
            type: 'system',
            message: `Bid of ${removed.amount} PTS (${VPL_TEAM_MAP[removed.teamId]?.shortCode ?? removed.teamId}) undone by Auctioneer.`,
          });
          broadcastState();
          break;
        }

        case 'lot:start': {
          const targetIdx = typeof msg.lotIndex === 'number' ? msg.lotIndex : state.currentLotIndex;
          if (targetIdx < 0 || targetIdx >= state.auctionPoolIds.length) {
            sendError(ws, 'Requested lot index is out of range.');
            return;
          }
          loadLot(targetIdx, true);
          const p = state.currentPlayerId ? VPL_PLAYER_MAP[state.currentPlayerId] : null;
          if (p) {
            pushActivity(state, {
              type: 'system',
              message: `Lot #${targetIdx + 1}: ${p.name} (${p.role}, Base ${PLAYER_BASE_POINTS} PTS) is live on the block.`,
            });
          }
          broadcastState();
          break;
        }

        case 'lot:pause': {
          if (state.lotStatus !== 'live') {
            sendError(ws, 'Only a live lot can be paused.');
            return;
          }
          const remainingMs = Math.max(1000, (state.lotEndsAt ?? Date.now()) - Date.now());
          state.remainingSecondsOnPause = Math.ceil(remainingMs / 1000);
          state.lotStatus = 'paused';
          state.lotEndsAt = null;
          broadcastState();
          break;
        }

        case 'lot:resume': {
          if (state.lotStatus !== 'paused') {
            sendError(ws, 'Lot is not paused.');
            return;
          }
          const secs = state.remainingSecondsOnPause ?? BID_RESET_SECONDS;
          state.lotStatus = 'live';
          state.lotEndsAt = Date.now() + secs * 1000;
          state.remainingSecondsOnPause = null;
          broadcastState();
          break;
        }

        case 'lot:hammerSold': {
          const err = settleCurrentLotAsSold(false);
          if (err) {
            sendError(ws, err);
            return;
          }
          broadcastState();
          break;
        }

        case 'lot:markUnsold': {
          if (state.lotStatus !== 'idle' && state.lotStatus !== 'live' && state.lotStatus !== 'paused') {
            sendError(ws, 'Current lot cannot be marked unsold.');
            return;
          }
          const err = settleCurrentLotAsUnsold(false);
          if (err) {
            sendError(ws, err);
            return;
          }
          broadcastState();
          break;
        }

        case 'lot:next': {
          const nextIdx = findNextPendingLotIndex(state, state.currentLotIndex + 1);
          if (nextIdx === null) {
            state.lotStatus = 'completed';
            state.currentPlayerId = null;
            state.lotEndsAt = null;
            pushActivity(state, {
              type: 'system',
              message: 'All 115 players in the VPL Auction Pool have been processed!',
            });
          } else {
            loadLot(nextIdx, true);
            const p = state.currentPlayerId ? VPL_PLAYER_MAP[state.currentPlayerId] : null;
            if (p) {
              pushActivity(state, {
                type: 'system',
                message: `Lot #${nextIdx + 1}: ${p.name} (${p.role}, Base ${PLAYER_BASE_POINTS} PTS) enters the auction floor.`,
              });
            }
          }
          broadcastState();
          break;
        }

        case 'lot:reauctionUnsold': {
          if (state.unsoldIds.length === 0) {
            sendError(ws, 'There are no unsold players to re-auction.');
            return;
          }
          const firstUnsoldId = state.unsoldIds.shift()!;
          const idx = state.auctionPoolIds.indexOf(firstUnsoldId);
          if (idx === -1) {
            sendError(ws, 'Unsold player not found in auction pool.');
            return;
          }
          loadLot(idx, true);
          const p = VPL_PLAYER_MAP[firstUnsoldId];
          pushActivity(state, {
            type: 'system',
            message: `Accelerated Round: ${p?.name ?? firstUnsoldId} brought back to the block.`,
          });
          broadcastState();
          break;
        }

        case 'pool:swapPlayer': {
          const { addPlayerId, removePlayerId } = msg;
          if (!VPL_PLAYER_MAP[addPlayerId] || !VPL_PLAYER_MAP[removePlayerId]) {
            sendError(ws, 'Invalid player selected for auction shortlist swap.');
            return;
          }
          if (state.auctionPoolIds.includes(addPlayerId)) {
            sendError(ws, 'Selected player is already in the 115-player auction shortlist.');
            return;
          }
          const removeIdx = state.auctionPoolIds.indexOf(removePlayerId);
          if (removeIdx === -1) {
            sendError(ws, 'Player to remove is not in the auction shortlist.');
            return;
          }
          if (state.soldRecords[removePlayerId] || state.currentPlayerId === removePlayerId) {
            sendError(ws, 'Cannot swap out a player who is currently on the block or already sold.');
            return;
          }
          state.auctionPoolIds[removeIdx] = addPlayerId;
          state.unsoldIds = state.unsoldIds.filter((id) => id !== removePlayerId);
          const added = VPL_PLAYER_MAP[addPlayerId];
          const removed = VPL_PLAYER_MAP[removePlayerId];
          pushActivity(state, {
            type: 'pool',
            message: `Auction shortlist updated (115/115): ${added.name} replaced ${removed.name}.`,
          });
          broadcastState();
          break;
        }

        case 'auction:reset': {
          const fresh = createInitialState();
          state.auctionPoolIds = fresh.auctionPoolIds;
          state.currentLotIndex = fresh.currentLotIndex;
          state.currentPlayerId = fresh.currentPlayerId;
          state.lotStatus = fresh.lotStatus;
          state.currentBid = fresh.currentBid;
          state.highestBidderTeamId = fresh.highestBidderTeamId;
          state.bidHistory = fresh.bidHistory;
          state.lotEndsAt = fresh.lotEndsAt;
          state.remainingSecondsOnPause = fresh.remainingSecondsOnPause;
          state.soldRecords = fresh.soldRecords;
          state.unsoldIds = fresh.unsoldIds;
          state.teamBudgets = fresh.teamBudgets;
          state.activityFeed = fresh.activityFeed;
          broadcastState();
          break;
        }
      }
    });

    ws.on('close', () => {
      state.connectedClients = wss.clients.size;
      broadcastState();
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, clients: wss.clients.size, poolSize: state.auctionPoolIds.length });
  });

  app.get('/api/state', (_req, res) => {
    res.json({ ...state, connectedClients: wss.clients.size, serverTime: Date.now() });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Vaniyambadi Premier League auction server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VPL auction server:', err);
  process.exit(1);
});
