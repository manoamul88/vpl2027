import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs/promises';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  ActivityLogItem,
  AuctionState,
  BattingStyle,
  ClientWsMessage,
  PlayerRole,
  PlayerTier,
  ServerWsMessage,
  TeamAuctionSnapshot,
  VplPlayer,
  VplTeam,
} from './src/shared/types.ts';
import {
  AUCTION_POOL_TARGET,
  PLAYER_BASE_POINTS,
  TEAM_TOTAL_BUDGET,
  getDefaultAuctionPoolIds,
} from './src/shared/vplData.ts';
import {
  buildTeamMap,
  createSeedPlayersMap,
  createSeedTeams,
  sanitizeStats,
} from './src/shared/stateHelpers.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const STATE_FILE = path.join(os.tmpdir(), 'vpl-auction-state-v2.json');
const AUTH_FILE = path.join(os.tmpdir(), 'vpl-admin-auth.json');
const UPLOAD_DIR = path.join(os.tmpdir(), 'vpl-uploads');
const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export const MIN_SQUAD_QUOTA = 5;
export const MAX_SQUAD_QUOTA = 8;
const INITIAL_LOT_SECONDS = 25;
const BID_RESET_SECONDS = 15;

interface StoredAdminAuth {
  username: string;
  salt: string;
  hash: string;
  createdAt: number;
}

interface SessionPayload {
  sub: string;
  jti: string;
  iat: number;
  exp: number;
}

function timingSafeTextMatch(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function hashPasswordScrypt(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPasswordScrypt(password: string, salt: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

async function loadClaimedAdminAuth(): Promise<StoredAdminAuth | null> {
  try {
    const raw = await fs.readFile(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminAuth>;
    if (
      parsed &&
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string'
    ) {
      return parsed as StoredAdminAuth;
    }
  } catch {
    // Not initialized yet
  }
  return null;
}

function hasEnvAdminCredentials(): boolean {
  return typeof process.env.ADMIN_PASSWORD === 'string' && process.env.ADMIN_PASSWORD.length > 0;
}

function verifyAdminCredentials(
  usernameInput: string,
  passwordInput: string,
  claimedAuth: StoredAdminAuth | null
): string | null {
  const envPass = process.env.ADMIN_PASSWORD;
  if (typeof envPass === 'string' && envPass.length > 0) {
    const expectedUser = process.env.ADMIN_USERNAME?.trim() || claimedAuth?.username || 'admin';
    if (
      timingSafeTextMatch(usernameInput, expectedUser) &&
      timingSafeTextMatch(passwordInput, envPass)
    ) {
      return expectedUser;
    }
    return null;
  }

  if (claimedAuth) {
    if (
      timingSafeTextMatch(usernameInput, claimedAuth.username) &&
      verifyPasswordScrypt(passwordInput, claimedAuth.salt, claimedAuth.hash)
    ) {
      return claimedAuth.username;
    }
  }
  return null;
}

const VALID_ROLES = new Set<PlayerRole>(['Batsman', 'Bowler', 'All-Rounder', 'Wicket-Keeper']);
const VALID_TIERS = new Set<PlayerTier>(['Marquee', 'Tier A', 'Tier B', 'Emerging']);
const VALID_BATTING = new Set<BattingStyle>(['Right-Hand Bat', 'Left-Hand Bat']);

function isSafeMediaUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    /^\/uploads\/[a-f0-9-]+\.(jpg|png|webp)$/.test(trimmed) ||
    /^\/src\/assets\/images\/[a-zA-Z0-9_.-]+\.(jpg|png|webp)$/.test(trimmed)
  );
}

function isSafeHexColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

function createInitialState(): AuctionState {
  const teams = createSeedTeams();
  const players = createSeedPlayersMap();
  const pool = getDefaultAuctionPoolIds();
  const teamBudgets: Record<string, TeamAuctionSnapshot> = {};
  for (const team of teams) {
    teamBudgets[team.id] = {
      teamId: team.id,
      remainingBudget: team.totalBudget,
      spentBudget: 0,
      playerIds: [],
    };
  }

  return {
    teams,
    players,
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
        message: `VPL Auction Room initialized with ${teams.length} teams (1000 PTS each) and ${pool.length} shortlisted players.`,
        timestamp: Date.now(),
      },
    ],
    connectedClients: 0,
    serverTime: Date.now(),
  };
}

function recomputeTeamBudgets(state: AuctionState): void {
  const nextBudgets: Record<string, TeamAuctionSnapshot> = {};
  for (const team of state.teams) {
    nextBudgets[team.id] = {
      teamId: team.id,
      remainingBudget: team.totalBudget,
      spentBudget: 0,
      playerIds: [],
    };
  }
  for (const record of Object.values(state.soldRecords)) {
    const snap = nextBudgets[record.teamId];
    if (!snap || !state.players[record.playerId]) continue;
    snap.playerIds.push(record.playerId);
    snap.spentBudget += record.price;
    snap.remainingBudget = Math.max(0, (buildTeamMap(state)[record.teamId]?.totalBudget ?? TEAM_TOTAL_BUDGET) - snap.spentBudget);
  }
  state.teamBudgets = nextBudgets;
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
    const parsed = JSON.parse(raw) as Partial<AuctionState>;
    if (parsed && Array.isArray(parsed.auctionPoolIds) && parsed.teamBudgets) {
      const base = createInitialState();
      const hydrated: AuctionState = {
        ...base,
        ...parsed,
        teams: Array.isArray(parsed.teams) && parsed.teams.length > 0 ? parsed.teams : base.teams,
        players:
          parsed.players && Object.keys(parsed.players).length > 0
            ? parsed.players
            : base.players,
      };
      if (hydrated.lotStatus === 'live') {
        hydrated.lotStatus = 'paused';
        hydrated.remainingSecondsOnPause = INITIAL_LOT_SECONDS;
        hydrated.lotEndsAt = null;
      }
      recomputeTeamBudgets(hydrated);
      hydrated.connectedClients = 0;
      hydrated.serverTime = Date.now();
      return hydrated;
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
    if (state.players[pid] && !state.soldRecords[pid] && !state.unsoldIds.includes(pid)) {
      return i;
    }
  }
  for (let i = 0; i < startFrom; i++) {
    const pid = state.auctionPoolIds[i];
    if (state.players[pid] && !state.soldRecords[pid] && !state.unsoldIds.includes(pid)) {
      return i;
    }
  }
  return null;
}

function detectImageMagic(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

async function startServer() {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const state = await loadPersistedState();
  let claimedAdminAuth = await loadClaimedAdminAuth();
  let setupLock = false;

  const revokedTokens = new Map<string, number>();
  const authAttempts = new Map<string, { count: number; resetAt: number }>();
  const authenticatedSockets = new Map<WebSocket, { username: string; jti: string }>();

  function pruneRevokedTokens(): void {
    const now = Date.now();
    for (const [jti, exp] of revokedTokens.entries()) {
      if (exp <= now) revokedTokens.delete(jti);
    }
  }

  function signSessionToken(username: string): string {
    const now = Date.now();
    const payload: SessionPayload = {
      sub: username,
      jti: crypto.randomUUID(),
      iat: now,
      exp: now + SESSION_TTL_MS,
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');
    return `${payloadB64}.${sig}`;
  }

  function verifySessionToken(token: unknown): SessionPayload | null {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');
    if (!timingSafeTextMatch(sigB64, expectedSig)) return null;

    try {
      const parsed = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8')
      ) as Partial<SessionPayload>;
      if (
        !parsed ||
        typeof parsed.sub !== 'string' ||
        typeof parsed.jti !== 'string' ||
        typeof parsed.exp !== 'number'
      ) {
        return null;
      }
      if (parsed.exp <= Date.now()) return null;
      pruneRevokedTokens();
      if (revokedTokens.has(parsed.jti)) return null;
      return parsed as SessionPayload;
    } catch {
      return null;
    }
  }

  function extractBearerToken(req: express.Request): string | null {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string') return null;
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    return match ? match[1] : null;
  }

  function requireAdminAuth(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const token = extractBearerToken(req);
    const session = verifySessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'Administrator login required.' });
      return;
    }
    next();
  }

  function checkRateLimit(ip: string): boolean {
    const now = Date.now();
    const record = authAttempts.get(ip);
    if (!record || record.resetAt <= now) {
      authAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
      return true;
    }
    record.count += 1;
    return record.count <= 12;
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastState(): void {
    state.connectedClients = authenticatedSockets.size;
    state.serverTime = Date.now();
    const payload: ServerWsMessage = { type: 'auction:state', state };
    const serialized = JSON.stringify(payload);
    for (const client of authenticatedSockets.keys()) {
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
    const teamMap = buildTeamMap(state);
    const teamSnapshot = state.teamBudgets[winnerId];
    const team = teamMap[winnerId];
    const player = state.players[playerId];
    if (!teamSnapshot || !team || !player) {
      return 'Invalid team or player record.';
    }
    if (teamSnapshot.remainingBudget < state.currentBid) {
      return `${team.name} does not have enough points remaining.`;
    }
    if (teamSnapshot.playerIds.length >= MAX_SQUAD_QUOTA) {
      return `${team.name} has already reached the maximum squad quota of ${MAX_SQUAD_QUOTA}.`;
    }

    state.soldRecords[playerId] = {
      playerId,
      teamId: winnerId,
      price: state.currentBid,
      lotNumber: state.currentLotIndex + 1,
      timestamp: Date.now(),
    };
    recomputeTeamBudgets(state);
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
    const player = state.players[playerId];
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
    if (!targetId || !state.players[targetId]) {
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
    const authTimeout = setTimeout(() => {
      if (!authenticatedSockets.has(ws) && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'auth:unauthorized',
            message: 'Administrator login required.',
          } satisfies ServerWsMessage)
        );
        ws.close(4001, 'Unauthorized');
      }
    }, 10000);

    ws.on('message', (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientWsMessage;
      } catch {
        sendError(ws, 'Malformed WebSocket message.');
        return;
      }

      if (msg.type === 'auth:authenticate') {
        const session = verifySessionToken(msg.token);
        if (!session) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'auth:unauthorized',
                message: 'Session expired or invalid. Please sign in again.',
              } satisfies ServerWsMessage)
            );
            ws.close(4001, 'Unauthorized');
          }
          return;
        }
        clearTimeout(authTimeout);
        authenticatedSockets.set(ws, { username: session.sub, jti: session.jti });
        state.connectedClients = authenticatedSockets.size;
        state.serverTime = Date.now();
        ws.send(JSON.stringify({ type: 'auction:state', state } satisfies ServerWsMessage));
        broadcastState();
        return;
      }

      const activeAuth = authenticatedSockets.get(ws);
      if (!activeAuth || revokedTokens.has(activeAuth.jti)) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'auth:unauthorized',
              message: 'Administrator login required.',
            } satisfies ServerWsMessage)
          );
          ws.close(4001, 'Unauthorized');
        }
        return;
      }

      const teamMap = buildTeamMap(state);

      switch (msg.type) {
        case 'bid:place': {
          const { teamId, amount } = msg;
          if (!state.currentPlayerId || !state.players[state.currentPlayerId]) {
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

          const team = teamMap[teamId];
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
            sendError(
              ws,
              `${team.name} has reached the maximum squad quota of ${MAX_SQUAD_QUOTA} players.`
            );
            return;
          }

          const numericAmount = Math.floor(Number(amount));
          if (!Number.isFinite(numericAmount)) {
            sendError(ws, 'Invalid bid amount.');
            return;
          }

          const minBase = state.players[state.currentPlayerId]?.basePoints ?? PLAYER_BASE_POINTS;
          if (state.currentBid === 0) {
            if (numericAmount < minBase) {
              sendError(ws, `Opening bid must be at least the base point of ${minBase} PTS.`);
              return;
            }
          } else if (numericAmount < state.currentBid + 5) {
            sendError(
              ws,
              `Minimum increment is 5 PTS. Next valid bid is ${state.currentBid + 5} PTS.`
            );
            return;
          }

          if (numericAmount > snapshot.remainingBudget) {
            sendError(
              ws,
              `Insufficient purse: ${team.name} only has ${snapshot.remainingBudget} PTS remaining out of ${team.totalBudget} PTS.`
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

          const player = state.players[state.currentPlayerId];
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
            message: `Bid of ${removed.amount} PTS (${teamMap[removed.teamId]?.shortCode ?? removed.teamId}) undone by Auctioneer.`,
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
          const p = state.currentPlayerId ? state.players[state.currentPlayerId] : null;
          if (p) {
            pushActivity(state, {
              type: 'system',
              message: `Lot #${targetIdx + 1}: ${p.name} (${p.role}, Base ${p.basePoints} PTS) is live on the block.`,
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
              message: `All ${state.auctionPoolIds.length} players in the VPL Auction Pool have been processed!`,
            });
          } else {
            loadLot(nextIdx, true);
            const p = state.currentPlayerId ? state.players[state.currentPlayerId] : null;
            if (p) {
              pushActivity(state, {
                type: 'system',
                message: `Lot #${nextIdx + 1}: ${p.name} (${p.role}, Base ${p.basePoints} PTS) enters the auction floor.`,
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
          const p = state.players[firstUnsoldId];
          pushActivity(state, {
            type: 'system',
            message: `Accelerated Round: ${p?.name ?? firstUnsoldId} brought back to the block.`,
          });
          broadcastState();
          break;
        }

        case 'pool:swapPlayer': {
          const { addPlayerId, removePlayerId } = msg;
          if (!state.players[addPlayerId] || !state.players[removePlayerId]) {
            sendError(ws, 'Invalid player selected for auction shortlist swap.');
            return;
          }
          if (state.auctionPoolIds.includes(addPlayerId)) {
            sendError(ws, 'Selected player is already in the auction shortlist.');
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
          const added = state.players[addPlayerId];
          const removed = state.players[removePlayerId];
          pushActivity(state, {
            type: 'pool',
            message: `Auction shortlist updated (${state.auctionPoolIds.length}/${AUCTION_POOL_TARGET}): ${added.name} replaced ${removed.name}.`,
          });
          broadcastState();
          break;
        }

        case 'auction:reset': {
          const fresh = createInitialState();
          state.teams = fresh.teams;
          state.players = fresh.players;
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
      clearTimeout(authTimeout);
      const wasAuthenticated = authenticatedSockets.delete(ws);
      state.connectedClients = authenticatedSockets.size;
      if (wasAuthenticated && authenticatedSockets.size > 0) {
        broadcastState();
      }
    });
  });

  // Public Auth Status & Sign-In Routes
  app.get('/api/auth/status', (req, res) => {
    const token = extractBearerToken(req);
    const session = verifySessionToken(token);
    const configured = hasEnvAdminCredentials() || Boolean(claimedAdminAuth);
    res.json({
      ok: true,
      configured,
      mode: configured ? 'login' : 'setup',
      authenticated: Boolean(session),
      username: session?.sub ?? null,
    });
  });

  app.post('/api/auth/setup', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
      return;
    }
    if (hasEnvAdminCredentials() || claimedAdminAuth || setupLock) {
      res.status(403).json({ error: 'Administrator credentials are already configured.' });
      return;
    }

    const rawUser = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';
    if (rawUser.length < 3 || rawUser.length > 60 || /\s/.test(rawUser)) {
      res.status(400).json({ error: 'Username must be 3 to 60 characters with no spaces.' });
      return;
    }
    if (rawPass.length < 6 || rawPass.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    setupLock = true;
    try {
      const { salt, hash } = hashPasswordScrypt(rawPass);
      const record: StoredAdminAuth = {
        username: rawUser,
        salt,
        hash,
        createdAt: Date.now(),
      };
      await fs.writeFile(AUTH_FILE, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
      claimedAdminAuth = record;
      authAttempts.delete(clientIp);
      const token = signSessionToken(record.username);
      res.json({ ok: true, token, username: record.username });
    } catch {
      res.status(500).json({ error: 'Could not save administrator credentials.' });
    } finally {
      setupLock = false;
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
      return;
    }

    const configured = hasEnvAdminCredentials() || Boolean(claimedAdminAuth);
    if (!configured) {
      res.status(409).json({ error: 'Initial administrator setup is required first.' });
      return;
    }

    const rawUser = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';
    const verifiedUser = verifyAdminCredentials(rawUser, rawPass, claimedAdminAuth);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Invalid administrator username or password.' });
      return;
    }

    authAttempts.delete(clientIp);
    const token = signSessionToken(verifiedUser);
    res.json({ ok: true, token, username: verifiedUser });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    const session = verifySessionToken(token);
    if (session) {
      revokedTokens.set(session.jti, session.exp);
      for (const [sock, info] of authenticatedSockets.entries()) {
        if (info.jti === session.jti) {
          authenticatedSockets.delete(sock);
          if (sock.readyState === WebSocket.OPEN) {
            sock.close(4001, 'Signed out');
          }
        }
      }
      state.connectedClients = authenticatedSockets.size;
    }
    res.json({ ok: true });
  });

  // Serve uploaded photos safely with path confinement
  app.get('/uploads/:filename', async (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid upload filename.' });
      return;
    }
    const resolved = path.resolve(UPLOAD_DIR, filename);
    if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(403).json({ error: 'Forbidden path.' });
      return;
    }
    try {
      const data = await fs.readFile(resolved);
      const ext = path.extname(filename).slice(1);
      const contentType =
        ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(data);
    } catch {
      res.status(404).json({ error: 'Uploaded image not found.' });
    }
  });

  // Upload photo endpoint (requires admin auth; validates base64 image & magic bytes)
  app.post('/api/upload-photo', requireAdminAuth, async (req, res) => {
    const raw = req.body?.dataUrl;
    if (typeof raw !== 'string') {
      res.status(400).json({ error: 'Image dataUrl is required.' });
      return;
    }
    const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(raw.trim());
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are supported.' });
      return;
    }
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length === 0 || buf.length > 2.5 * 1024 * 1024) {
      res.status(400).json({ error: 'Image must be smaller than 2.5 MB.' });
      return;
    }
    const detectedExt = detectImageMagic(buf);
    if (!detectedExt) {
      res.status(400).json({ error: 'Uploaded file failed image format verification.' });
      return;
    }

    const safeName = `${crypto.randomUUID()}.${detectedExt}`;
    const targetPath = path.resolve(UPLOAD_DIR, safeName);
    if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(500).json({ error: 'Storage path error.' });
      return;
    }
    await fs.writeFile(targetPath, buf);
    res.json({ url: `/uploads/${safeName}` });
  });

  // Enforce admin bearer authentication on all /api/admin/* endpoints
  app.use('/api/admin', requireAdminAuth);

  // Admin: Add new player to a team
  app.post('/api/admin/players', (req, res) => {
    const body = req.body ?? {};
    const teamMap = buildTeamMap(state);
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const homeTeamId = typeof body.homeTeamId === 'string' ? body.homeTeamId : '';
    if (!name) {
      res.status(400).json({ error: 'Player name is required.' });
      return;
    }
    if (!teamMap[homeTeamId]) {
      res.status(400).json({ error: 'Valid home team is required.' });
      return;
    }

    const role: PlayerRole = VALID_ROLES.has(body.role) ? body.role : 'All-Rounder';
    const tier: PlayerTier = VALID_TIERS.has(body.tier) ? body.tier : 'Tier B';
    const battingStyle: BattingStyle = VALID_BATTING.has(body.battingStyle)
      ? body.battingStyle
      : 'Right-Hand Bat';
    const bowlingStyle =
      typeof body.bowlingStyle === 'string' && body.bowlingStyle.trim()
        ? body.bowlingStyle.trim().slice(0, 40)
        : 'Right-Arm Medium';
    const ageNum = Number(body.age);
    const age = Number.isFinite(ageNum) ? Math.min(50, Math.max(15, Math.round(ageNum))) : 24;
    const baseNum = Number(body.basePoints);
    const basePoints = Number.isFinite(baseNum)
      ? Math.min(500, Math.max(PLAYER_BASE_POINTS, Math.round(baseNum)))
      : PLAYER_BASE_POINTS;
    const serialNumber =
      typeof body.serialNumber === 'string' || typeof body.serialNumber === 'number'
        ? String(body.serialNumber).trim().slice(0, 32) || undefined
        : undefined;
    const photoUrl = isSafeMediaUrl(body.photoUrl) ? body.photoUrl : undefined;

    const id = `p-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const player: VplPlayer = {
      id,
      serialNumber,
      name,
      homeTeamId,
      role,
      battingStyle,
      bowlingStyle,
      age,
      tier,
      basePoints,
      defaultInAuctionPool: Boolean(body.addToAuctionPool),
      photoUrl,
      stats: sanitizeStats(body.stats),
    };

    state.players[id] = player;

    if (body.addToAuctionPool) {
      if (state.auctionPoolIds.length < AUCTION_POOL_TARGET) {
        state.auctionPoolIds.push(id);
      } else {
        // Replace the last pending, unsold, non-current lot so pool stays at 115
        for (let i = state.auctionPoolIds.length - 1; i >= 0; i--) {
          const candId = state.auctionPoolIds[i];
          if (!state.soldRecords[candId] && state.currentPlayerId !== candId) {
            state.auctionPoolIds[i] = id;
            break;
          }
        }
      }
    }

    pushActivity(state, {
      type: 'admin',
      teamId: homeTeamId,
      message: `Admin added ${player.name} (${player.role}) to ${teamMap[homeTeamId].name}.`,
    });
    broadcastState();
    res.json({ ok: true, player });
  });

  // Admin: Edit player details & photo
  app.put('/api/admin/players/:playerId', (req, res) => {
    const { playerId } = req.params;
    const existing = state.players[playerId];
    if (!existing) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }

    const body = req.body ?? {};
    const teamMap = buildTeamMap(state);

    const name =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : existing.name;
    const homeTeamId =
      typeof body.homeTeamId === 'string' && teamMap[body.homeTeamId]
        ? body.homeTeamId
        : existing.homeTeamId;
    const role: PlayerRole = VALID_ROLES.has(body.role) ? body.role : existing.role;
    const tier: PlayerTier = VALID_TIERS.has(body.tier) ? body.tier : existing.tier;
    const battingStyle: BattingStyle = VALID_BATTING.has(body.battingStyle)
      ? body.battingStyle
      : existing.battingStyle;
    const bowlingStyle =
      typeof body.bowlingStyle === 'string' && body.bowlingStyle.trim()
        ? body.bowlingStyle.trim().slice(0, 40)
        : existing.bowlingStyle;
    const ageNum = Number(body.age);
    const age = Number.isFinite(ageNum)
      ? Math.min(50, Math.max(15, Math.round(ageNum)))
      : existing.age;
    const baseNum = Number(body.basePoints);
    const basePoints = Number.isFinite(baseNum)
      ? Math.min(500, Math.max(PLAYER_BASE_POINTS, Math.round(baseNum)))
      : existing.basePoints;

    let photoUrl = existing.photoUrl;
    if (body.photoUrl === '') {
      photoUrl = undefined;
    } else if (isSafeMediaUrl(body.photoUrl)) {
      photoUrl = body.photoUrl;
    }

    let serialNumber = existing.serialNumber;
    if (body.serialNumber === '') {
      serialNumber = undefined;
    } else if (
      typeof body.serialNumber === 'string' ||
      typeof body.serialNumber === 'number'
    ) {
      serialNumber = String(body.serialNumber).trim().slice(0, 32) || undefined;
    }

    const updated: VplPlayer = {
      ...existing,
      serialNumber,
      name,
      homeTeamId,
      role,
      battingStyle,
      bowlingStyle,
      age,
      tier,
      basePoints,
      photoUrl,
      stats: body.stats ? sanitizeStats({ ...existing.stats, ...body.stats }) : existing.stats,
    };

    state.players[playerId] = updated;
    pushActivity(state, {
      type: 'admin',
      teamId: homeTeamId,
      message: `Admin updated ${updated.name} (${teamMap[homeTeamId]?.shortCode ?? homeTeamId}).`,
    });
    broadcastState();
    res.json({ ok: true, player: updated });
  });

  // Admin: Delete player from team & registry
  app.delete('/api/admin/players/:playerId', (req, res) => {
    const { playerId } = req.params;
    const existing = state.players[playerId];
    if (!existing) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }
    const teamMap = buildTeamMap(state);
    const homeName = teamMap[existing.homeTeamId]?.shortCode ?? existing.homeTeamId;

    delete state.players[playerId];
    delete state.soldRecords[playerId];
    state.unsoldIds = state.unsoldIds.filter((id) => id !== playerId);
    state.auctionPoolIds = state.auctionPoolIds.filter((id) => id !== playerId);
    recomputeTeamBudgets(state);

    if (state.currentPlayerId === playerId) {
      const nextIdx = findNextPendingLotIndex(state, state.currentLotIndex);
      if (nextIdx !== null) {
        loadLot(nextIdx, false);
      } else {
        state.currentPlayerId = null;
        state.lotStatus = 'completed';
        state.lotEndsAt = null;
      }
    } else if (state.currentPlayerId) {
      const newIdx = state.auctionPoolIds.indexOf(state.currentPlayerId);
      if (newIdx !== -1) state.currentLotIndex = newIdx;
    }

    pushActivity(state, {
      type: 'admin',
      message: `Admin removed ${existing.name} (${homeName}) from the league registry.`,
    });
    broadcastState();
    res.json({ ok: true });
  });

  // Admin: Edit team details & logo photo
  app.put('/api/admin/teams/:teamId', (req, res) => {
    const { teamId } = req.params;
    const idx = state.teams.findIndex((t) => t.id === teamId);
    if (idx === -1) {
      res.status(404).json({ error: 'Team not found.' });
      return;
    }
    const existing = state.teams[idx];
    const body = req.body ?? {};

    const name =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 60)
        : existing.name;
    const shortCode =
      typeof body.shortCode === 'string' && body.shortCode.trim()
        ? body.shortCode.trim().toUpperCase().slice(0, 4)
        : existing.shortCode;
    const zone =
      typeof body.zone === 'string' && body.zone.trim()
        ? body.zone.trim().slice(0, 40)
        : existing.zone;
    const ownerName =
      typeof body.ownerName === 'string' && body.ownerName.trim()
        ? body.ownerName.trim().slice(0, 60)
        : existing.ownerName;
    const budgetNum = Number(body.totalBudget);
    const totalBudget = Number.isFinite(budgetNum)
      ? Math.min(10000, Math.max(100, Math.round(budgetNum)))
      : existing.totalBudget;

    let logoUrl = existing.logoUrl;
    if (body.logoUrl === '') {
      logoUrl = undefined;
    } else if (isSafeMediaUrl(body.logoUrl)) {
      logoUrl = body.logoUrl;
    }

    const updated: VplTeam = {
      ...existing,
      name,
      shortCode,
      zone,
      ownerName,
      primaryColor: isSafeHexColor(body.primaryColor, existing.primaryColor),
      accentColor: isSafeHexColor(body.accentColor, existing.accentColor),
      totalBudget,
      logoUrl,
    };

    state.teams[idx] = updated;
    recomputeTeamBudgets(state);
    pushActivity(state, {
      type: 'admin',
      teamId,
      message: `Admin updated franchise profile for ${updated.name} (${updated.shortCode}).`,
    });
    broadcastState();
    res.json({ ok: true, team: updated });
  });

  // Admin: Directly assign a player into a team's drafted squad
  app.post('/api/admin/squad/assign', (req, res) => {
    const { teamId, playerId, price } = req.body ?? {};
    const teamMap = buildTeamMap(state);
    const team = teamMap[teamId];
    const player = state.players[playerId];
    if (!team || !player) {
      res.status(400).json({ error: 'Valid team and player are required.' });
      return;
    }
    if (state.soldRecords[playerId]) {
      res.status(400).json({ error: `${player.name} is already drafted by another franchise.` });
      return;
    }
    const snap = state.teamBudgets[teamId];
    if (!snap) {
      res.status(400).json({ error: 'Team budget snapshot missing.' });
      return;
    }
    if (snap.playerIds.length >= MAX_SQUAD_QUOTA) {
      res.status(400).json({ error: `${team.name} has reached the max squad quota (${MAX_SQUAD_QUOTA}).` });
      return;
    }
    const numericPrice = Math.round(Number(price ?? player.basePoints));
    if (!Number.isFinite(numericPrice) || numericPrice < PLAYER_BASE_POINTS) {
      res.status(400).json({ error: `Draft price must be at least ${PLAYER_BASE_POINTS} PTS.` });
      return;
    }
    if (numericPrice > snap.remainingBudget) {
      res.status(400).json({
        error: `Insufficient budget: ${team.name} only has ${snap.remainingBudget} PTS remaining.`,
      });
      return;
    }

    const lotIdx = state.auctionPoolIds.indexOf(playerId);
    state.soldRecords[playerId] = {
      playerId,
      teamId,
      price: numericPrice,
      lotNumber: lotIdx >= 0 ? lotIdx + 1 : 0,
      timestamp: Date.now(),
    };
    state.unsoldIds = state.unsoldIds.filter((id) => id !== playerId);
    recomputeTeamBudgets(state);

    if (state.currentPlayerId === playerId) {
      state.lotStatus = 'sold';
      state.currentBid = numericPrice;
      state.highestBidderTeamId = teamId;
      state.lotEndsAt = null;
    }

    pushActivity(state, {
      type: 'admin',
      teamId,
      amount: numericPrice,
      message: `Admin drafted ${player.name} directly to ${team.name} (${team.shortCode}) for ${numericPrice} PTS.`,
    });
    broadcastState();
    res.json({ ok: true });
  });

  // Admin: Release/remove a player from a team's drafted squad (refunds points)
  app.post('/api/admin/squad/release', (req, res) => {
    const { playerId } = req.body ?? {};
    const record = state.soldRecords[playerId];
    const player = state.players[playerId];
    if (!record || !player) {
      res.status(404).json({ error: 'Drafted player record not found.' });
      return;
    }
    const teamMap = buildTeamMap(state);
    const team = teamMap[record.teamId];

    delete state.soldRecords[playerId];
    recomputeTeamBudgets(state);

    pushActivity(state, {
      type: 'admin',
      teamId: record.teamId,
      message: `Admin released ${player.name} from ${team?.name ?? record.teamId} (+${record.price} PTS refunded).`,
    });
    broadcastState();
    res.json({ ok: true });
  });

  // Admin: Bulk release drafted players from a team's squad (refunds points)
  app.post('/api/admin/squad/bulk-release', (req, res) => {
    const { teamId, playerIds } = req.body ?? {};
    const teamMap = buildTeamMap(state);
    const team = typeof teamId === 'string' ? teamMap[teamId] : null;
    if (!team) {
      res.status(400).json({ error: 'Valid teamId is required.' });
      return;
    }

    let releasedCount = 0;
    let refundedPoints = 0;

    if (Array.isArray(playerIds) && playerIds.length > 0) {
      for (const pid of playerIds) {
        if (typeof pid !== 'string') continue;
        const rec = state.soldRecords[pid];
        if (rec && rec.teamId === teamId) {
          refundedPoints += rec.price;
          delete state.soldRecords[pid];
          releasedCount++;
        }
      }
    } else {
      for (const [pid, rec] of Object.entries(state.soldRecords)) {
        if (rec.teamId === teamId) {
          refundedPoints += rec.price;
          delete state.soldRecords[pid];
          releasedCount++;
        }
      }
    }

    if (releasedCount === 0) {
      res.status(400).json({ error: 'No matching drafted players found to release.' });
      return;
    }

    recomputeTeamBudgets(state);
    pushActivity(state, {
      type: 'admin',
      teamId,
      message: `Admin released ${releasedCount} drafted player(s) from ${team.name} (+${refundedPoints} PTS refunded).`,
    });
    broadcastState();
    res.json({ ok: true, releasedCount, refundedPoints });
  });

  // Admin: Bulk remove players from a team, selection of IDs, or entire registry
  app.post('/api/admin/players/bulk-delete', (req, res) => {
    const { mode, playerIds, teamId } = req.body ?? {};
    const teamMap = buildTeamMap(state);

    let targetIds: string[] = [];
    let label = '';

    if (mode === 'ids') {
      if (!Array.isArray(playerIds) || playerIds.length === 0) {
        res.status(400).json({ error: 'No player IDs supplied for bulk removal.' });
        return;
      }
      targetIds = playerIds.filter(
        (id): id is string => typeof id === 'string' && Boolean(state.players[id])
      );
      label = `${targetIds.length} selected player(s)`;
    } else if (mode === 'team') {
      if (typeof teamId !== 'string' || !teamMap[teamId]) {
        res.status(400).json({ error: 'Valid teamId is required.' });
        return;
      }
      targetIds = Object.values(state.players)
        .filter((p) => p.homeTeamId === teamId)
        .map((p) => p.id);
      label = `all ${targetIds.length} player(s) in ${teamMap[teamId].name}`;
    } else if (mode === 'all') {
      targetIds = Object.keys(state.players);
      label = `all ${targetIds.length} player(s) across the league registry`;
    } else {
      res.status(400).json({ error: 'Invalid bulk delete mode.' });
      return;
    }

    if (targetIds.length === 0) {
      res.status(400).json({ error: 'No matching players found to remove.' });
      return;
    }

    const removeSet = new Set(targetIds);
    for (const pid of targetIds) {
      delete state.players[pid];
      delete state.soldRecords[pid];
    }

    state.unsoldIds = state.unsoldIds.filter((id) => !removeSet.has(id));
    state.auctionPoolIds = state.auctionPoolIds.filter((id) => !removeSet.has(id));
    recomputeTeamBudgets(state);

    if (state.currentPlayerId && removeSet.has(state.currentPlayerId)) {
      const nextIdx = findNextPendingLotIndex(state, 0);
      if (nextIdx !== null) {
        loadLot(nextIdx, false);
      } else {
        state.currentPlayerId = null;
        state.currentLotIndex = 0;
        state.currentBid = 0;
        state.highestBidderTeamId = null;
        state.bidHistory = [];
        state.lotEndsAt = null;
        state.lotStatus = state.auctionPoolIds.length === 0 ? 'idle' : 'completed';
      }
    } else if (state.currentPlayerId) {
      const newIdx = state.auctionPoolIds.indexOf(state.currentPlayerId);
      if (newIdx !== -1) state.currentLotIndex = newIdx;
    }

    pushActivity(state, {
      type: 'admin',
      teamId: typeof teamId === 'string' ? teamId : undefined,
      message: `Admin bulk-removed ${label}.`,
    });
    broadcastState();
    res.json({ ok: true, removedCount: targetIds.length });
  });

  // Admin: Bulk Excel / CSV import into teams
  app.post('/api/admin/import-players', (req, res) => {
    const { rows, mode } = req.body ?? {};
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'No player rows supplied for import.' });
      return;
    }
    if (rows.length > 5000) {
      res.status(400).json({ error: 'Maximum 5,000 rows per upload batch.' });
      return;
    }

    const teamMap = buildTeamMap(state);
    const importMode = mode === 'replaceTeam' ? 'replaceTeam' : 'append';

    // Validate all rows first
    const validated: VplPlayer[] = [];
    const affectedTeams = new Set<string>();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
      const homeTeamId = typeof r.homeTeamId === 'string' ? r.homeTeamId : '';
      if (!name || !teamMap[homeTeamId]) {
        res.status(400).json({
          error: `Row ${i + 1} is missing a valid player name or matched VPL team.`,
        });
        return;
      }

      affectedTeams.add(homeTeamId);
      const role: PlayerRole = VALID_ROLES.has(r.role) ? r.role : 'All-Rounder';
      const tier: PlayerTier = VALID_TIERS.has(r.tier) ? r.tier : 'Tier B';
      const battingStyle: BattingStyle = VALID_BATTING.has(r.battingStyle)
        ? r.battingStyle
        : 'Right-Hand Bat';
      const bowlingStyle =
        typeof r.bowlingStyle === 'string' && r.bowlingStyle.trim()
          ? r.bowlingStyle.trim().slice(0, 40)
          : 'Right-Arm Medium';
      const ageNum = Number(r.age);
      const age = Number.isFinite(ageNum) ? Math.min(50, Math.max(15, Math.round(ageNum))) : 24;
      const baseNum = Number(r.basePoints);
      const basePoints = Number.isFinite(baseNum)
        ? Math.min(500, Math.max(PLAYER_BASE_POINTS, Math.round(baseNum)))
        : PLAYER_BASE_POINTS;

      const serialNumber =
        typeof r.serialNumber === 'string' || typeof r.serialNumber === 'number'
          ? String(r.serialNumber).trim().slice(0, 32) || undefined
          : undefined;

      const id = `p-xls-${Date.now().toString(36)}-${i}-${crypto.randomBytes(2).toString('hex')}`;
      validated.push({
        id,
        serialNumber,
        name,
        homeTeamId,
        role,
        battingStyle,
        bowlingStyle,
        age,
        tier,
        basePoints,
        defaultInAuctionPool: Boolean(r.addToAuctionPool),
        stats: sanitizeStats(r.stats),
      });
    }

    if (importMode === 'replaceTeam') {
      for (const pid of Object.keys(state.players)) {
        const p = state.players[pid];
        if (
          affectedTeams.has(p.homeTeamId) &&
          !state.soldRecords[pid] &&
          state.currentPlayerId !== pid
        ) {
          delete state.players[pid];
          state.auctionPoolIds = state.auctionPoolIds.filter((id) => id !== pid);
          state.unsoldIds = state.unsoldIds.filter((id) => id !== pid);
        }
      }
    }

    for (const p of validated) {
      state.players[p.id] = p;
      if (p.defaultInAuctionPool && state.auctionPoolIds.length < AUCTION_POOL_TARGET) {
        state.auctionPoolIds.push(p.id);
      }
    }

    pushActivity(state, {
      type: 'admin',
      message: `Excel import completed: ${validated.length} player(s) imported across ${affectedTeams.size} team(s) (${importMode === 'replaceTeam' ? 'replaced non-drafted roster' : 'appended'}).`,
    });
    broadcastState();
    res.json({ ok: true, importedCount: validated.length, teamsUpdated: affectedTeams.size });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/state', requireAdminAuth, (_req, res) => {
    res.json({ ...state, connectedClients: authenticatedSockets.size, serverTime: Date.now() });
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
