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
  BidEvent,
  ClientWsMessage,
  CompletedBiddingRecord,
  PlayerRole,
  PlayerTier,
  ServerWsMessage,
  TeamAuctionSnapshot,
  UserSessionRole,
  VplPlayer,
  VplTeam,
} from './src/shared/types.ts';
import {
  AUCTION_POOL_TARGET,
  BID_INCREMENT_POINTS,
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
import {
  createViewerAccount,
  deleteCompletedBiddingRecordsInDb,
  deletePlayersInDb,
  deleteSoldRecordsInDb,
  findViewerByIdentifier,
  getAdminCredentialsFromDb,
  getMediaAssetFromDb,
  importPlayersInDb,
  loadOrSeedAuctionState,
  replaceAllTeamsAndPlayersInDb,
  saveAdminCredentialsInDb,
  saveAuctionMetaInDb,
  saveMediaAssetInDb,
  seedFullStateInDb,
  upsertCompletedBiddingRecordInDb,
  upsertFirebaseUser,
  upsertPlayerInDb,
  upsertSoldRecordInDb,
  upsertTeamInDb,
} from './src/db/auctionRepo.ts';
import { verifyFirebaseIdToken } from './src/middleware/auth.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const AUTH_FILE = path.join(os.tmpdir(), 'vpl-admin-auth.json');
const UPLOAD_DIR = path.join(os.tmpdir(), 'vpl-uploads');
const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export const MIN_SQUAD_QUOTA = 5;
export const MAX_SQUAD_QUOTA = 8;
const INITIAL_LOT_SECONDS = 25;
const BID_RESET_SECONDS = 15;
const MAX_LOT_SECONDS = 300;

interface StoredAdminAuth {
  username: string;
  salt: string;
  hash: string;
}

interface SessionPayload {
  sub: string;
  role: UserSessionRole;
  mobileNumber?: string;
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

async function loadLegacyFileAuth(): Promise<StoredAdminAuth | null> {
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
    // Not initialized in legacy file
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
    raisedHandTeamIds: [],
    bidHistory: [],
    lotEndsAt: null,
    remainingSecondsOnPause: null,
    lotDurationSeconds: INITIAL_LOT_SECONDS,
    soldRecords: {},
    completedRecords: {},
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
  const teamMap = buildTeamMap(state);
  for (const record of Object.values(state.soldRecords)) {
    const snap = nextBudgets[record.teamId];
    if (!snap || !state.players[record.playerId]) continue;
    snap.playerIds.push(record.playerId);
    snap.spentBudget += record.price;
    snap.remainingBudget = Math.max(
      0,
      (teamMap[record.teamId]?.totalBudget ?? TEAM_TOTAL_BUDGET) - snap.spentBudget
    );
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
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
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

  // Lazily initialized from Cloud SQL PostgreSQL on the first request/connection (no boot-time probes)
  let state: AuctionState | null = null;
  let claimedAdminAuth: StoredAdminAuth | null = null;
  let initPromise: Promise<void> | null = null;
  let setupLock = false;
  let dbWriteQueue: Promise<void> = Promise.resolve();

  function enqueueDbWrite(task: () => Promise<void>): void {
    dbWriteQueue = dbWriteQueue
      .then(() => task())
      .catch((err) => {
        console.error('Background PostgreSQL sync error:', err);
      });
  }

  async function runDbMutation<T>(task: () => Promise<T>): Promise<T> {
    const run = dbWriteQueue.then(() => task());
    dbWriteQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async function ensureInitialized(): Promise<AuctionState> {
    if (state) return state;
    if (!initPromise) {
      initPromise = (async () => {
        const dbAdmin = await getAdminCredentialsFromDb();
        const loadedState = await loadOrSeedAuctionState(
          createInitialState,
          recomputeTeamBudgets,
          INITIAL_LOT_SECONDS
        );
        if (dbAdmin) {
          claimedAdminAuth = dbAdmin;
        } else {
          const legacyAuth = await loadLegacyFileAuth();
          if (legacyAuth) {
            await saveAdminCredentialsInDb(legacyAuth.username, legacyAuth.salt, legacyAuth.hash);
            claimedAdminAuth = legacyAuth;
          }
        }
        state = loadedState;
        void (async () => {
          try {
            const files = await fs.readdir(UPLOAD_DIR);
            for (const f of files) {
              if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(f)) continue;
              const existing = await getMediaAssetFromDb(f);
              if (existing) continue;
              const buf = await fs.readFile(path.join(UPLOAD_DIR, f));
              const ext = path.extname(f).slice(1);
              const contentType =
                ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
              await saveMediaAssetInDb(f, contentType, buf.toString('base64'));
            }
          } catch {
            // Ignore optional legacy upload directory sync errors
          }
        })();
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    await initPromise;
    return state!;
  }

  const revokedTokens = new Map<string, number>();
  const authAttempts = new Map<string, { count: number; resetAt: number }>();
  const authenticatedSockets = new Map<
    WebSocket,
    { username: string; jti: string; role: UserSessionRole }
  >();

  function pruneRevokedTokens(): void {
    const now = Date.now();
    for (const [jti, exp] of revokedTokens.entries()) {
      if (exp <= now) revokedTokens.delete(jti);
    }
  }

  function signSessionToken(
    username: string,
    role: UserSessionRole,
    mobileNumber?: string
  ): string {
    const now = Date.now();
    const payload: SessionPayload = {
      sub: username,
      role,
      mobileNumber,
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
        (parsed.role !== 'admin' && parsed.role !== 'viewer') ||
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

  function requireAuthenticated(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    const token = extractBearerToken(req);
    const session = verifySessionToken(token);
    if (!session) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    next();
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
    if (session.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required for this action.' });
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
    return record.count <= 15;
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastState(currentState: AuctionState): void {
    currentState.connectedClients = authenticatedSockets.size;
    currentState.serverTime = Date.now();
    const payload: ServerWsMessage = { type: 'auction:state', state: currentState };
    const serialized = JSON.stringify(payload);
    for (const client of authenticatedSockets.keys()) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  function sendError(ws: WebSocket, message: string): void {
    if (ws.readyState === WebSocket.OPEN) {
      const payload: ServerWsMessage = { type: 'auction:error', message };
      ws.send(JSON.stringify(payload));
    }
  }

  function settleCurrentLotAsSold(currentState: AuctionState, viaTimer = false): string | null {
    const playerId = currentState.currentPlayerId;
    const winnerId = currentState.highestBidderTeamId;
    if (!playerId || !winnerId || currentState.currentBid <= 0) {
      return 'Cannot hammer SOLD without an active bid.';
    }
    const teamMap = buildTeamMap(currentState);
    const teamSnapshot = currentState.teamBudgets[winnerId];
    const team = teamMap[winnerId];
    const player = currentState.players[playerId];
    if (!teamSnapshot || !team || !player) {
      return 'Invalid team or player record.';
    }

    const nowMs = Date.now();
    const soldRecord = {
      playerId,
      teamId: winnerId,
      price: currentState.currentBid,
      lotNumber: currentState.currentLotIndex + 1,
      timestamp: nowMs,
    };
    const completedRecord: CompletedBiddingRecord = {
      playerId,
      lotNumber: currentState.currentLotIndex + 1,
      outcome: 'sold',
      winningTeamId: winnerId,
      finalPrice: currentState.currentBid,
      openingBid: currentState.bidHistory[0]?.amount ?? currentState.currentBid,
      bidCount: currentState.bidHistory.length,
      bidHistory: currentState.bidHistory.map((b) => ({ ...b })),
      completedAt: nowMs,
    };
    currentState.soldRecords[playerId] = soldRecord;
    currentState.completedRecords[playerId] = completedRecord;
    recomputeTeamBudgets(currentState);
    currentState.unsoldIds = currentState.unsoldIds.filter((id) => id !== playerId);
    currentState.lotStatus = 'sold';
    currentState.raisedHandTeamIds = [];
    currentState.lotEndsAt = null;
    currentState.remainingSecondsOnPause = null;

    pushActivity(currentState, {
      type: 'sold',
      teamId: winnerId,
      amount: currentState.currentBid,
      message: `${player.name} SOLD to ${team.name} (${team.shortCode}) for ${currentState.currentBid} PTS${viaTimer ? ' as clock expired' : ''}.`,
    });

    enqueueDbWrite(async () => {
      await upsertSoldRecordInDb(soldRecord);
      await upsertCompletedBiddingRecordInDb(completedRecord);
      await saveAuctionMetaInDb(currentState);
    });
    return null;
  }

  function settleCurrentLotAsUnsold(currentState: AuctionState, viaTimer = false): string | null {
    const playerId = currentState.currentPlayerId;
    if (!playerId) return 'No player currently on the block.';
    const player = currentState.players[playerId];
    if (!currentState.unsoldIds.includes(playerId) && !currentState.soldRecords[playerId]) {
      currentState.unsoldIds.push(playerId);
    }
    const completedRecord: CompletedBiddingRecord = {
      playerId,
      lotNumber: currentState.currentLotIndex + 1,
      outcome: 'unsold',
      winningTeamId: null,
      finalPrice: 0,
      openingBid: currentState.bidHistory[0]?.amount ?? 0,
      bidCount: currentState.bidHistory.length,
      bidHistory: currentState.bidHistory.map((b) => ({ ...b })),
      completedAt: Date.now(),
    };
    currentState.completedRecords[playerId] = completedRecord;
    currentState.lotStatus = 'unsold';
    currentState.raisedHandTeamIds = [];
    currentState.lotEndsAt = null;
    currentState.remainingSecondsOnPause = null;

    pushActivity(currentState, {
      type: 'unsold',
      message: `${player ? player.name : playerId} went UNSOLD${viaTimer ? ' (no opening bid before clock expired)' : ''}.`,
    });

    enqueueDbWrite(async () => {
      await upsertCompletedBiddingRecordInDb(completedRecord);
      await saveAuctionMetaInDb(currentState);
    });
    return null;
  }

  function loadLot(currentState: AuctionState, lotIndex: number, autoLive: boolean): void {
    const targetId = currentState.auctionPoolIds[lotIndex];
    if (!targetId || !currentState.players[targetId]) {
      currentState.lotStatus = 'completed';
      currentState.currentPlayerId = null;
      currentState.lotEndsAt = null;
      currentState.lotDurationSeconds = INITIAL_LOT_SECONDS;
      return;
    }
    const existingSale = currentState.soldRecords[targetId];
    const existingCompleted = currentState.completedRecords[targetId];
    currentState.currentLotIndex = lotIndex;
    currentState.currentPlayerId = targetId;
    currentState.currentBid = existingSale ? existingSale.price : 0;
    currentState.highestBidderTeamId = existingSale ? existingSale.teamId : null;
    currentState.raisedHandTeamIds = [];
    currentState.bidHistory = existingCompleted?.bidHistory
      ? existingCompleted.bidHistory.map((b) => ({ ...b }))
      : [];
    currentState.remainingSecondsOnPause = null;
    currentState.lotDurationSeconds = INITIAL_LOT_SECONDS;
    if (existingSale) {
      currentState.lotStatus = 'sold';
      currentState.lotEndsAt = null;
    } else if (currentState.unsoldIds.includes(targetId)) {
      currentState.lotStatus = 'unsold';
      currentState.lotEndsAt = null;
    } else if (autoLive) {
      currentState.lotStatus = 'live';
      currentState.lotEndsAt = Date.now() + INITIAL_LOT_SECONDS * 1000;
    } else {
      currentState.lotStatus = 'idle';
      currentState.lotEndsAt = null;
    }
  }

  const socketAlive = new WeakMap<WebSocket, boolean>();

  // Server-authoritative countdown expiration check
  setInterval(() => {
    if (!state) return;
    if (state.lotStatus === 'live' && state.lotEndsAt !== null && Date.now() >= state.lotEndsAt) {
      if (state.highestBidderTeamId && state.currentBid > 0) {
        settleCurrentLotAsSold(state, true);
      } else {
        settleCurrentLotAsUnsold(state, true);
      }
      broadcastState(state);
    }
  }, 400);

  // WebSocket keep-alive ping/pong heartbeat to prevent silent proxy/idle disconnects
  setInterval(() => {
    for (const client of wss.clients) {
      if (socketAlive.get(client) === false) {
        client.terminate();
        continue;
      }
      socketAlive.set(client, false);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 15000);

  wss.on('connection', (ws) => {
    socketAlive.set(ws, true);
    ws.on('pong', () => {
      socketAlive.set(ws, true);
    });

    const authTimeout = setTimeout(() => {
      if (!authenticatedSockets.has(ws) && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'auth:unauthorized',
            message: 'Sign in required.',
          } satisfies ServerWsMessage)
        );
        ws.close(4001, 'Unauthorized');
      }
    }, 10000);

    ws.on('message', async (raw) => {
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
        try {
          const currentState = await ensureInitialized();
          clearTimeout(authTimeout);
          authenticatedSockets.set(ws, {
            username: session.sub,
            jti: session.jti,
            role: session.role,
          });
          currentState.connectedClients = authenticatedSockets.size;
          currentState.serverTime = Date.now();
          ws.send(
            JSON.stringify({ type: 'auction:state', state: currentState } satisfies ServerWsMessage)
          );
          broadcastState(currentState);
        } catch {
          sendError(ws, 'Could not initialize auction state.');
        }
        return;
      }

      const activeAuth = authenticatedSockets.get(ws);
      if (!activeAuth || revokedTokens.has(activeAuth.jti)) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'auth:unauthorized',
              message: 'Sign in required.',
            } satisfies ServerWsMessage)
          );
          ws.close(4001, 'Unauthorized');
        }
        return;
      }

      if (activeAuth.role !== 'admin') {
        sendError(ws, 'Live viewer accounts are read-only and cannot modify auction state.');
        return;
      }

      const currentState = await ensureInitialized();
      const teamMap = buildTeamMap(currentState);

      switch (msg.type) {
        case 'bid:place': {
          const { teamId, amount, isCustom } = msg;
          if (!currentState.currentPlayerId || !currentState.players[currentState.currentPlayerId]) {
            sendError(ws, 'No active player on the auction block.');
            return;
          }
          if (
            currentState.lotStatus !== 'idle' &&
            currentState.lotStatus !== 'live' &&
            currentState.lotStatus !== 'paused'
          ) {
            sendError(ws, 'Bidding is only permitted when a lot is live or ready on the block.');
            return;
          }
          if (currentState.soldRecords[currentState.currentPlayerId]) {
            sendError(ws, 'This player has already been sold.');
            return;
          }

          const team = teamMap[teamId];
          const snapshot = currentState.teamBudgets[teamId];
          if (!team || !snapshot) {
            sendError(ws, 'Unknown franchise team.');
            return;
          }

          const numericAmount = Math.floor(Number(amount));
          if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            sendError(ws, 'Invalid bid amount.');
            return;
          }

          if (!isCustom) {
            if (currentState.highestBidderTeamId === teamId) {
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

            const minBase = Math.max(
              PLAYER_BASE_POINTS,
              currentState.players[currentState.currentPlayerId]?.basePoints ?? PLAYER_BASE_POINTS
            );
            if (currentState.currentBid === 0) {
              if (numericAmount < minBase) {
                sendError(ws, `Opening bid must be at least the base point of ${minBase} PTS.`);
                return;
              }
            } else if (numericAmount < currentState.currentBid + BID_INCREMENT_POINTS) {
              sendError(
                ws,
                `Minimum increment is ${BID_INCREMENT_POINTS} PTS. Next valid bid is ${currentState.currentBid + BID_INCREMENT_POINTS} PTS.`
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
          }

          const wasPaused = currentState.lotStatus === 'paused';
          const pausedSec = currentState.remainingSecondsOnPause ?? INITIAL_LOT_SECONDS;
          currentState.lotStatus = 'live';
          currentState.currentBid = numericAmount;
          currentState.highestBidderTeamId = teamId;
          const existingHands = currentState.raisedHandTeamIds ?? [];
          currentState.raisedHandTeamIds = [
            teamId,
            ...existingHands.filter((id) => id !== teamId),
          ];
          currentState.bidHistory.push({
            id: `bid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            teamId,
            amount: numericAmount,
            timestamp: Date.now(),
          });

          const nowMs = Date.now();
          const minClockEnd = nowMs + BID_RESET_SECONDS * 1000;
          if (wasPaused) {
            currentState.lotEndsAt = Math.max(nowMs + pausedSec * 1000, minClockEnd);
            currentState.remainingSecondsOnPause = null;
          } else {
            currentState.lotEndsAt = Math.max(currentState.lotEndsAt ?? 0, minClockEnd);
          }
          const activeSecLeft = Math.ceil((currentState.lotEndsAt - nowMs) / 1000);
          currentState.lotDurationSeconds = Math.max(
            currentState.lotDurationSeconds ?? INITIAL_LOT_SECONDS,
            activeSecLeft
          );

          const player = currentState.players[currentState.currentPlayerId];
          pushActivity(currentState, {
            type: 'bid',
            teamId,
            amount: numericAmount,
            message: `${team.shortCode} bids ${numericAmount} PTS for ${player?.name ?? currentState.currentPlayerId}.`,
          });
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'bid:undo': {
          if (currentState.lotStatus === 'sold' && currentState.currentPlayerId) {
            const pid = currentState.currentPlayerId;
            const player = currentState.players[pid];
            const existingSale = currentState.soldRecords[pid];
            const completedRec = currentState.completedRecords[pid];
            const priorBids: BidEvent[] = completedRec?.bidHistory?.length
              ? completedRec.bidHistory.map((b) => ({ ...b }))
              : existingSale
                ? [
                    {
                      id: `bid-restored-${Date.now()}`,
                      teamId: existingSale.teamId,
                      amount: existingSale.price,
                      timestamp: existingSale.timestamp,
                    },
                  ]
                : currentState.bidHistory.map((b) => ({ ...b }));

            const removed = priorBids.pop();
            delete currentState.soldRecords[pid];
            delete currentState.completedRecords[pid];
            currentState.unsoldIds = currentState.unsoldIds.filter((id) => id !== pid);
            recomputeTeamBudgets(currentState);

            const prev = priorBids[priorBids.length - 1];
            currentState.bidHistory = priorBids;
            currentState.currentBid = prev ? prev.amount : 0;
            currentState.highestBidderTeamId = prev ? prev.teamId : null;
            currentState.lotStatus = 'paused';
            currentState.remainingSecondsOnPause = INITIAL_LOT_SECONDS;
            currentState.lotDurationSeconds = INITIAL_LOT_SECONDS;
            currentState.lotEndsAt = null;

            pushActivity(currentState, {
              type: 'admin',
              message: `Final bid${removed ? ` of ${removed.amount} PTS (${teamMap[removed.teamId]?.shortCode ?? removed.teamId})` : ''} undone for ${player?.name ?? pid}${prev ? ` — restored previous bid of ${prev.amount} PTS (${teamMap[prev.teamId]?.shortCode ?? prev.teamId})` : ''}.`,
            });
            enqueueDbWrite(async () => {
              await deleteSoldRecordsInDb([pid]);
              await deleteCompletedBiddingRecordsInDb([pid]);
              await saveAuctionMetaInDb(currentState);
            });
            broadcastState(currentState);
            break;
          }

          if (currentState.lotStatus !== 'live' && currentState.lotStatus !== 'paused') {
            sendError(ws, 'Can only undo bids on an active or recently hammered lot.');
            return;
          }
          if (currentState.bidHistory.length === 0) {
            sendError(ws, 'No bids to undo for this lot.');
            return;
          }
          const removed = currentState.bidHistory.pop()!;
          const prev = currentState.bidHistory[currentState.bidHistory.length - 1];
          currentState.currentBid = prev ? prev.amount : 0;
          currentState.highestBidderTeamId = prev ? prev.teamId : null;
          if (currentState.lotStatus === 'live') {
            currentState.lotEndsAt = Math.max(
              currentState.lotEndsAt ?? 0,
              Date.now() + BID_RESET_SECONDS * 1000
            );
          }
          pushActivity(currentState, {
            type: 'system',
            message: `Bid of ${removed.amount} PTS (${teamMap[removed.teamId]?.shortCode ?? removed.teamId}) undone by Auctioneer.`,
          });
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:toggleRaisedHand': {
          const { teamId } = msg;
          if (!currentState.currentPlayerId || !currentState.players[currentState.currentPlayerId]) {
            sendError(ws, 'No active player on the auction block.');
            return;
          }
          if (
            currentState.lotStatus !== 'idle' &&
            currentState.lotStatus !== 'live' &&
            currentState.lotStatus !== 'paused'
          ) {
            sendError(ws, 'Raised hands can only be toggled while a lot is active or ready.');
            return;
          }
          const team = teamMap[teamId];
          if (!team) {
            sendError(ws, 'Unknown franchise team.');
            return;
          }
          const existingHands = currentState.raisedHandTeamIds ?? [];
          if (existingHands.includes(teamId)) {
            currentState.raisedHandTeamIds = existingHands.filter((id) => id !== teamId);
          } else {
            currentState.raisedHandTeamIds = [teamId, ...existingHands];
          }
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:clearRaisedHands': {
          if (!currentState.currentPlayerId) {
            return;
          }
          currentState.raisedHandTeamIds = [];
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:start': {
          const targetIdx =
            typeof msg.lotIndex === 'number' ? msg.lotIndex : currentState.currentLotIndex;
          if (targetIdx < 0 || targetIdx >= currentState.auctionPoolIds.length) {
            sendError(ws, 'Requested lot index is out of range.');
            return;
          }
          loadLot(currentState, targetIdx, true);
          const p = currentState.currentPlayerId
            ? currentState.players[currentState.currentPlayerId]
            : null;
          if (p) {
            pushActivity(currentState, {
              type: 'system',
              message: `Lot #${targetIdx + 1}: ${p.name} (${p.role}, Base ${p.basePoints} PTS) is live on the block.`,
            });
          }
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:pause': {
          if (currentState.lotStatus !== 'live') {
            sendError(ws, 'Only a live lot can be paused.');
            return;
          }
          const remainingMs = Math.max(1000, (currentState.lotEndsAt ?? Date.now()) - Date.now());
          currentState.remainingSecondsOnPause = Math.ceil(remainingMs / 1000);
          currentState.lotStatus = 'paused';
          currentState.lotEndsAt = null;
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:resume': {
          if (currentState.lotStatus !== 'paused') {
            sendError(ws, 'Lot is not paused.');
            return;
          }
          const secs = currentState.remainingSecondsOnPause ?? BID_RESET_SECONDS;
          currentState.lotStatus = 'live';
          currentState.lotEndsAt = Date.now() + secs * 1000;
          currentState.remainingSecondsOnPause = null;
          currentState.lotDurationSeconds = Math.max(
            currentState.lotDurationSeconds ?? INITIAL_LOT_SECONDS,
            secs
          );
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:extendClock': {
          if (!currentState.currentPlayerId || !currentState.players[currentState.currentPlayerId]) {
            sendError(ws, 'No active player on the block.');
            return;
          }
          if (
            currentState.lotStatus !== 'idle' &&
            currentState.lotStatus !== 'live' &&
            currentState.lotStatus !== 'paused'
          ) {
            sendError(ws, 'Clock can only be increased when a player is brought to bid.');
            return;
          }

          const nowMs = Date.now();
          const currentRemaining =
            currentState.lotStatus === 'paused'
              ? (currentState.remainingSecondsOnPause ?? INITIAL_LOT_SECONDS)
              : currentState.lotStatus === 'live' && currentState.lotEndsAt !== null
                ? Math.max(0, Math.ceil((currentState.lotEndsAt - nowMs) / 1000))
                : INITIAL_LOT_SECONDS;

          let nextSeconds: number;
          if (typeof msg.setSeconds === 'number' && Number.isFinite(msg.setSeconds)) {
            nextSeconds = Math.min(MAX_LOT_SECONDS, Math.max(10, Math.round(msg.setSeconds)));
          } else {
            const add =
              typeof msg.addSeconds === 'number' && Number.isFinite(msg.addSeconds)
                ? Math.round(msg.addSeconds)
                : 60;
            nextSeconds = Math.min(MAX_LOT_SECONDS, Math.max(10, currentRemaining + add));
          }

          currentState.lotDurationSeconds = Math.max(INITIAL_LOT_SECONDS, nextSeconds);

          if (currentState.lotStatus === 'paused') {
            currentState.remainingSecondsOnPause = nextSeconds;
            currentState.lotEndsAt = null;
          } else {
            currentState.lotStatus = 'live';
            currentState.lotEndsAt = nowMs + nextSeconds * 1000;
            currentState.remainingSecondsOnPause = null;
          }

          const p = currentState.players[currentState.currentPlayerId];
          const mins = Math.floor(nextSeconds / 60);
          const secs = nextSeconds % 60;
          const label = mins > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${nextSeconds}s`;
          pushActivity(currentState, {
            type: 'system',
            message: `Auctioneer set bidding clock to ${label} for ${p?.name ?? currentState.currentPlayerId}.`,
          });
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:hammerSold': {
          const err = settleCurrentLotAsSold(currentState, false);
          if (err) {
            sendError(ws, err);
            return;
          }
          broadcastState(currentState);
          break;
        }

        case 'lot:markUnsold': {
          if (
            currentState.lotStatus !== 'idle' &&
            currentState.lotStatus !== 'live' &&
            currentState.lotStatus !== 'paused'
          ) {
            sendError(ws, 'Current lot cannot be marked unsold.');
            return;
          }
          const err = settleCurrentLotAsUnsold(currentState, false);
          if (err) {
            sendError(ws, err);
            return;
          }
          broadcastState(currentState);
          break;
        }

        case 'lot:undoCompleted': {
          const { playerId, mode } = msg;
          const player = currentState.players[playerId];
          if (!player) {
            sendError(ws, 'Player record not found.');
            return;
          }
          const existingSale = currentState.soldRecords[playerId];
          const isUnsold = currentState.unsoldIds.includes(playerId);
          const completedRec = currentState.completedRecords[playerId];
          if (!existingSale && !isUnsold && !completedRec) {
            sendError(ws, `${player.name} does not have a completed bidding record to undo.`);
            return;
          }

          if (
            mode !== 'returnToPending' &&
            currentState.currentPlayerId &&
            currentState.currentPlayerId !== playerId &&
            currentState.lotStatus === 'live' &&
            currentState.bidHistory.length > 0
          ) {
            sendError(
              ws,
              'Pause, hammer, or finish the current live lot before bringing a previous completed player back to the block.'
            );
            return;
          }

          const priorBids: BidEvent[] = completedRec?.bidHistory?.length
            ? completedRec.bidHistory.map((b) => ({ ...b }))
            : existingSale
              ? [
                  {
                    id: `bid-restored-${Date.now()}`,
                    teamId: existingSale.teamId,
                    amount: existingSale.price,
                    timestamp: existingSale.timestamp,
                  },
                ]
              : currentState.currentPlayerId === playerId
                ? currentState.bidHistory.map((b) => ({ ...b }))
                : [];

          delete currentState.soldRecords[playerId];
          delete currentState.completedRecords[playerId];
          currentState.unsoldIds = currentState.unsoldIds.filter((id) => id !== playerId);
          recomputeTeamBudgets(currentState);

          if (mode === 'returnToPending') {
            if (currentState.currentPlayerId === playerId) {
              currentState.lotStatus = 'idle';
              currentState.currentBid = 0;
              currentState.highestBidderTeamId = null;
              currentState.raisedHandTeamIds = [];
              currentState.bidHistory = [];
              currentState.lotEndsAt = null;
              currentState.remainingSecondsOnPause = null;
              currentState.lotDurationSeconds = INITIAL_LOT_SECONDS;
            }
            pushActivity(currentState, {
              type: 'admin',
              teamId: existingSale?.teamId,
              message: `Auctioneer undid ${existingSale ? `sale (${existingSale.price} PTS)` : 'unsold status'} for ${player.name} and returned them to Pending pool.`,
            });
          } else {
            const poolIdx = currentState.auctionPoolIds.indexOf(playerId);
            if (poolIdx !== -1) {
              currentState.currentLotIndex = poolIdx;
            }
            currentState.currentPlayerId = playerId;

            if (mode === 'previousBid' && priorBids.length > 0) {
              priorBids.pop();
            }

            const prevTop = priorBids[priorBids.length - 1];
            const restoredHands: string[] = [];
            for (let idx = priorBids.length - 1; idx >= 0; idx--) {
              const tid = priorBids[idx].teamId;
              if (!restoredHands.includes(tid)) restoredHands.push(tid);
            }
            currentState.bidHistory = priorBids;
            currentState.currentBid = prevTop ? prevTop.amount : 0;
            currentState.highestBidderTeamId = prevTop ? prevTop.teamId : null;
            currentState.raisedHandTeamIds = restoredHands;
            currentState.lotStatus = 'paused';
            currentState.remainingSecondsOnPause = INITIAL_LOT_SECONDS;
            currentState.lotDurationSeconds = INITIAL_LOT_SECONDS;
            currentState.lotEndsAt = null;

            pushActivity(currentState, {
              type: 'admin',
              teamId: prevTop?.teamId ?? existingSale?.teamId,
              amount: prevTop?.amount,
              message:
                mode === 'previousBid'
                  ? `Auctioneer undid final bid for ${player.name}${prevTop ? ` — restored previous bid of ${prevTop.amount} PTS (${teamMap[prevTop.teamId]?.shortCode ?? prevTop.teamId})` : ' — cleared to 0 bids'} (clock paused).`
                  : `Auctioneer reopened ${player.name} on the block${prevTop ? ` at ${prevTop.amount} PTS (${teamMap[prevTop.teamId]?.shortCode ?? prevTop.teamId})` : ''} (clock paused).`,
            });
          }

          enqueueDbWrite(async () => {
            await deleteSoldRecordsInDb([playerId]);
            await deleteCompletedBiddingRecordsInDb([playerId]);
            await saveAuctionMetaInDb(currentState);
          });
          broadcastState(currentState);
          break;
        }

        case 'lot:updateCompletedBid': {
          const { playerId, price, teamId } = msg;
          const player = currentState.players[playerId];
          if (!player) {
            sendError(ws, 'Player record not found.');
            return;
          }
          const existingSale = currentState.soldRecords[playerId];
          if (!existingSale) {
            sendError(ws, `${player.name} does not have a completed sold bid to edit.`);
            return;
          }
          const numericPrice = Math.floor(Number(price));
          if (!Number.isFinite(numericPrice) || numericPrice < 1) {
            sendError(ws, 'Bid value must be a valid positive number (minimum 1 PTS).');
            return;
          }
          const nextTeamId =
            teamId && teamMap[teamId] ? teamId : existingSale.teamId;
          const previousPrice = existingSale.price;
          const previousTeamId = existingSale.teamId;
          const nextTeam = teamMap[nextTeamId];
          const prevTeam = teamMap[previousTeamId];

          const updatedSale = {
            ...existingSale,
            price: numericPrice,
            teamId: nextTeamId,
          };
          currentState.soldRecords[playerId] = updatedSale;

          const existingCompleted = currentState.completedRecords[playerId];
          const updatedBidHistory: BidEvent[] = existingCompleted?.bidHistory?.length
            ? existingCompleted.bidHistory.map((b) => ({ ...b }))
            : [];
          if (updatedBidHistory.length > 0) {
            const lastIdx = updatedBidHistory.length - 1;
            updatedBidHistory[lastIdx] = {
              ...updatedBidHistory[lastIdx],
              teamId: nextTeamId,
              amount: numericPrice,
            };
          } else {
            updatedBidHistory.push({
              id: `bid-edited-${Date.now()}`,
              teamId: nextTeamId,
              amount: numericPrice,
              timestamp: Date.now(),
            });
          }

          const updatedCompleted: CompletedBiddingRecord = existingCompleted
            ? {
                ...existingCompleted,
                outcome: 'sold',
                winningTeamId: nextTeamId,
                finalPrice: numericPrice,
                bidHistory: updatedBidHistory,
              }
            : {
                playerId,
                lotNumber: existingSale.lotNumber,
                outcome: 'sold',
                winningTeamId: nextTeamId,
                finalPrice: numericPrice,
                openingBid: numericPrice,
                bidCount: updatedBidHistory.length,
                bidHistory: updatedBidHistory,
                completedAt: existingSale.timestamp,
              };
          currentState.completedRecords[playerId] = updatedCompleted;

          if (
            currentState.currentPlayerId === playerId &&
            currentState.lotStatus === 'sold'
          ) {
            currentState.currentBid = numericPrice;
            currentState.highestBidderTeamId = nextTeamId;
            currentState.bidHistory = updatedBidHistory.map((b) => ({ ...b }));
          }

          recomputeTeamBudgets(currentState);

          const teamChanged = previousTeamId !== nextTeamId;
          pushActivity(currentState, {
            type: 'admin',
            teamId: nextTeamId,
            amount: numericPrice,
            message: teamChanged
              ? `Admin updated completed bid for ${player.name}: ${prevTeam?.shortCode ?? previousTeamId} ${previousPrice} PTS → ${nextTeam?.shortCode ?? nextTeamId} ${numericPrice} PTS.`
              : `Admin updated completed bid for ${player.name} (${nextTeam?.shortCode ?? nextTeamId}): ${previousPrice} PTS → ${numericPrice} PTS.`,
          });

          enqueueDbWrite(async () => {
            await upsertSoldRecordInDb(updatedSale);
            await upsertCompletedBiddingRecordInDb(updatedCompleted);
            await saveAuctionMetaInDb(currentState);
          });
          broadcastState(currentState);
          break;
        }

        case 'lot:next': {
          const nextIdx = findNextPendingLotIndex(
            currentState,
            currentState.currentLotIndex + 1
          );
          if (nextIdx === null) {
            currentState.lotStatus = 'completed';
            currentState.currentPlayerId = null;
            currentState.lotEndsAt = null;
            pushActivity(currentState, {
              type: 'system',
              message: `All ${currentState.auctionPoolIds.length} players in the VPL Auction Pool have been processed!`,
            });
          } else {
            loadLot(currentState, nextIdx, true);
            const p = currentState.currentPlayerId
              ? currentState.players[currentState.currentPlayerId]
              : null;
            if (p) {
              pushActivity(currentState, {
                type: 'system',
                message: `Lot #${nextIdx + 1}: ${p.name} (${p.role}, Base ${p.basePoints} PTS) enters the auction floor.`,
              });
            }
          }
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'lot:reauctionUnsold': {
          if (currentState.unsoldIds.length === 0) {
            sendError(ws, 'There are no unsold players to re-auction.');
            return;
          }
          const firstUnsoldId = currentState.unsoldIds.shift()!;
          const idx = currentState.auctionPoolIds.indexOf(firstUnsoldId);
          if (idx === -1) {
            sendError(ws, 'Unsold player not found in auction pool.');
            return;
          }
          loadLot(currentState, idx, true);
          const p = currentState.players[firstUnsoldId];
          pushActivity(currentState, {
            type: 'system',
            message: `Accelerated Round: ${p?.name ?? firstUnsoldId} brought back to the block.`,
          });
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'pool:swapPlayer': {
          const { addPlayerId, removePlayerId } = msg;
          if (!currentState.players[addPlayerId] || !currentState.players[removePlayerId]) {
            sendError(ws, 'Invalid player selected for auction shortlist swap.');
            return;
          }
          if (currentState.auctionPoolIds.includes(addPlayerId)) {
            sendError(ws, 'Selected player is already in the auction shortlist.');
            return;
          }
          const removeIdx = currentState.auctionPoolIds.indexOf(removePlayerId);
          if (removeIdx === -1) {
            sendError(ws, 'Player to remove is not in the auction shortlist.');
            return;
          }
          if (
            currentState.soldRecords[removePlayerId] ||
            currentState.currentPlayerId === removePlayerId
          ) {
            sendError(
              ws,
              'Cannot swap out a player who is currently on the block or already sold.'
            );
            return;
          }
          currentState.auctionPoolIds[removeIdx] = addPlayerId;
          currentState.unsoldIds = currentState.unsoldIds.filter((id) => id !== removePlayerId);
          const added = currentState.players[addPlayerId];
          const removed = currentState.players[removePlayerId];
          pushActivity(currentState, {
            type: 'pool',
            message: `Auction shortlist updated (${currentState.auctionPoolIds.length}/${AUCTION_POOL_TARGET}): ${added.name} replaced ${removed.name}.`,
          });
          enqueueDbWrite(() => saveAuctionMetaInDb(currentState));
          broadcastState(currentState);
          break;
        }

        case 'auction:reset': {
          const fresh = createInitialState();
          currentState.teams = fresh.teams;
          currentState.players = fresh.players;
          currentState.auctionPoolIds = fresh.auctionPoolIds;
          currentState.currentLotIndex = fresh.currentLotIndex;
          currentState.currentPlayerId = fresh.currentPlayerId;
          currentState.lotStatus = fresh.lotStatus;
          currentState.currentBid = fresh.currentBid;
          currentState.highestBidderTeamId = fresh.highestBidderTeamId;
          currentState.raisedHandTeamIds = fresh.raisedHandTeamIds;
          currentState.bidHistory = fresh.bidHistory;
          currentState.lotEndsAt = fresh.lotEndsAt;
          currentState.remainingSecondsOnPause = fresh.remainingSecondsOnPause;
          currentState.lotDurationSeconds = fresh.lotDurationSeconds;
          currentState.soldRecords = fresh.soldRecords;
          currentState.completedRecords = fresh.completedRecords;
          currentState.unsoldIds = fresh.unsoldIds;
          currentState.teamBudgets = fresh.teamBudgets;
          currentState.activityFeed = fresh.activityFeed;
          enqueueDbWrite(() => seedFullStateInDb(currentState));
          broadcastState(currentState);
          break;
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      const wasAuthenticated = authenticatedSockets.delete(ws);
      if (state) {
        state.connectedClients = authenticatedSockets.size;
        if (wasAuthenticated && authenticatedSockets.size > 0) {
          broadcastState(state);
        }
      }
    });
  });

  // Public Auth Status & Sign-In Routes
  app.get('/api/auth/status', async (req, res) => {
    try {
      await ensureInitialized();
      const token = extractBearerToken(req);
      const session = verifySessionToken(token);
      const configured = hasEnvAdminCredentials() || Boolean(claimedAdminAuth);
      res.json({
        ok: true,
        configured,
        mode: configured ? 'login' : 'setup',
        authenticated: Boolean(session),
        username: session?.sub ?? null,
        role: session?.role ?? null,
      });
    } catch (error) {
      console.error('Auth status check failed:', error);
      res.status(500).json({ error: 'Unable to check server authentication status.' });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
      return;
    }

    try {
      await ensureInitialized();
    } catch (error) {
      console.error('Auth setup ensureInitialized failed:', error);
      res.status(500).json({ error: 'Database connection unavailable.' });
      return;
    }

    if (hasEnvAdminCredentials() || claimedAdminAuth || setupLock) {
      res.status(403).json({ error: 'Administrator credentials are already configured.' });
      return;
    }

    const rawUser = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!rawUser || rawUser.length > 160) {
      res.status(400).json({ error: 'Please enter a valid username or email (up to 160 characters).' });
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
      };
      await saveAdminCredentialsInDb(record.username, record.salt, record.hash);
      claimedAdminAuth = record;
      authAttempts.delete(clientIp);
      const token = signSessionToken(record.username, 'admin');
      res.json({ ok: true, token, username: record.username, role: 'admin' });
    } catch {
      res.status(500).json({ error: 'Could not save administrator credentials.' });
    } finally {
      setupLock = false;
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
      return;
    }

    try {
      await ensureInitialized();
    } catch (error) {
      console.error('Auth login ensureInitialized failed:', error);
      res.status(500).json({ error: 'Database connection unavailable.' });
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
    const token = signSessionToken(verifiedUser, 'admin');
    res.json({ ok: true, token, username: verifiedUser, role: 'admin' });
  });

  // General User (Viewer) Account Creation & Sign-In
  app.post('/api/viewer/register', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many registration attempts. Please wait a few minutes.' });
      return;
    }

    const rawUser = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const normalizedUser = rawUser.toLowerCase();
    const rawMobile = typeof req.body?.mobileNumber === 'string' ? req.body.mobileNumber.trim() : '';
    const digitsMobile = rawMobile.replace(/\D/g, '');
    const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUser || rawUser.length > 160) {
      res.status(400).json({
        error: 'Please enter a username or email address (up to 160 characters).',
      });
      return;
    }
    if (digitsMobile.length < 10 || digitsMobile.length > 15) {
      res.status(400).json({ error: 'Please enter a valid 10 to 15 digit mobile number.' });
      return;
    }
    if (rawPass.length < 6 || rawPass.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    try {
      await ensureInitialized();
      const { salt, hash } = hashPasswordScrypt(rawPass);
      const created = await createViewerAccount({
        username: normalizedUser,
        mobileNumber: digitsMobile,
        passwordSalt: salt,
        passwordHash: hash,
      });
      authAttempts.delete(clientIp);
      const token = signSessionToken(created.username, 'viewer', created.mobileNumber);
      res.json({
        ok: true,
        token,
        username: created.username,
        mobileNumber: created.mobileNumber,
        role: 'viewer',
      });
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === 'USERNAME_TAKEN') {
          res.status(409).json({ error: 'That username is already registered. Please sign in.' });
          return;
        }
        if (error.message === 'MOBILE_TAKEN') {
          res.status(409).json({
            error: 'That mobile number is already registered. Please sign in.',
          });
          return;
        }
      }
      res.status(500).json({ error: 'Could not create viewer account.' });
    }
  });

  app.post('/api/viewer/login', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
      return;
    }

    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!identifier || !rawPass) {
      res.status(400).json({ error: 'Enter your username or mobile number and password.' });
      return;
    }

    try {
      await ensureInitialized();
      const account = await findViewerByIdentifier(identifier);
      if (!account || !verifyPasswordScrypt(rawPass, account.passwordSalt, account.passwordHash)) {
        res.status(401).json({ error: 'Invalid username/mobile number or password.' });
        return;
      }
      authAttempts.delete(clientIp);
      const token = signSessionToken(account.username, 'viewer', account.mobileNumber);
      res.json({
        ok: true,
        token,
        username: account.username,
        mobileNumber: account.mobileNumber,
        role: 'viewer',
      });
    } catch {
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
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
      if (state) {
        state.connectedClients = authenticatedSockets.size;
      }
    }
    res.json({ ok: true });
  });

  // Sync Firebase Workspace user into PostgreSQL `users` table
  app.post('/api/workspace/sync-user', requireAdminAuth, async (req, res) => {
    const firebaseIdToken =
      typeof req.body?.firebaseIdToken === 'string' ? req.body.firebaseIdToken.trim() : '';
    if (!firebaseIdToken) {
      res.status(400).json({ error: 'Missing Firebase ID token.' });
      return;
    }
    const decoded = await verifyFirebaseIdToken(firebaseIdToken);
    if (!decoded) {
      res.status(401).json({ error: 'Invalid Google sign-in verification token.' });
      return;
    }
    try {
      const synced = await upsertFirebaseUser(decoded.uid, decoded.email ?? '');
      res.json({ ok: true, user: { id: synced.id, uid: synced.uid, email: synced.email } });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not sync Workspace user.';
      res.status(500).json({ error: message });
    }
  });

  // Serve uploaded photos from local cache or Cloud SQL PostgreSQL media_assets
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
    const ext = path.extname(filename).slice(1);
    const fallbackType =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

    try {
      const diskBuf = await fs.readFile(resolved);
      // Opportunistically backfill legacy tmp uploads into PostgreSQL once
      void getMediaAssetFromDb(filename)
        .then((existing) => {
          if (!existing) {
            return saveMediaAssetInDb(filename, fallbackType, diskBuf.toString('base64'));
          }
        })
        .catch(() => {});
      res.setHeader('Content-Type', fallbackType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(diskBuf);
      return;
    } catch {
      // Cache miss on this container — load from Cloud SQL PostgreSQL
    }

    try {
      const dbAsset = await getMediaAssetFromDb(filename);
      if (!dbAsset) {
        res.status(404).json({ error: 'Uploaded image not found.' });
        return;
      }
      const buf = Buffer.from(dbAsset.dataBase64, 'base64');
      await fs.writeFile(resolved, buf).catch(() => {});
      res.setHeader('Content-Type', dbAsset.contentType || fallbackType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(buf);
    } catch {
      res.status(404).json({ error: 'Uploaded image not found.' });
    }
  });

  // Upload photo endpoint (requires admin auth; persists to Cloud SQL PostgreSQL & tmp cache)
  app.post('/api/upload-photo', requireAdminAuth, async (req, res) => {
    try {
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
      const contentType =
        detectedExt === 'png'
          ? 'image/png'
          : detectedExt === 'webp'
            ? 'image/webp'
            : 'image/jpeg';

      await saveMediaAssetInDb(safeName, contentType, buf.toString('base64'));

      const targetPath = path.resolve(UPLOAD_DIR, safeName);
      if (targetPath.startsWith(UPLOAD_DIR + path.sep)) {
        await fs.writeFile(targetPath, buf).catch(() => {});
      }
      res.json({ url: `/uploads/${safeName}` });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Photo upload failed.';
      res.status(500).json({ error: message });
    }
  });

  // Enforce admin bearer authentication on all /api/admin/* endpoints
  app.use('/api/admin', requireAdminAuth);

  // Admin: Add new player to a team (writes live to PostgreSQL)
  app.post('/api/admin/players', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const body = req.body ?? {};
      const teamMap = buildTeamMap(currentState);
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

      await runDbMutation(async () => {
        await upsertPlayerInDb(player, Object.keys(currentState.players).length);
        currentState.players[id] = player;

        if (body.addToAuctionPool) {
          if (currentState.auctionPoolIds.length < AUCTION_POOL_TARGET) {
            currentState.auctionPoolIds.push(id);
          } else {
            for (let i = currentState.auctionPoolIds.length - 1; i >= 0; i--) {
              const candId = currentState.auctionPoolIds[i];
              if (!currentState.soldRecords[candId] && currentState.currentPlayerId !== candId) {
                currentState.auctionPoolIds[i] = id;
                break;
              }
            }
          }
        }

        pushActivity(currentState, {
          type: 'admin',
          teamId: homeTeamId,
          message: `Admin added ${player.name} (${player.role}) to ${teamMap[homeTeamId].name}.`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true, player });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save player.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Edit player details & photo (writes live to PostgreSQL)
  app.put('/api/admin/players/:playerId', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { playerId } = req.params;
      const existing = currentState.players[playerId];
      if (!existing) {
        res.status(404).json({ error: 'Player not found.' });
        return;
      }

      const body = req.body ?? {};
      const teamMap = buildTeamMap(currentState);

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
      } else if (typeof body.serialNumber === 'string' || typeof body.serialNumber === 'number') {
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

      await runDbMutation(async () => {
        await upsertPlayerInDb(updated);
        currentState.players[playerId] = updated;
        pushActivity(currentState, {
          type: 'admin',
          teamId: homeTeamId,
          message: `Admin updated ${updated.name} (${teamMap[homeTeamId]?.shortCode ?? homeTeamId}).`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true, player: updated });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update player.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Delete player from team & registry (writes live to PostgreSQL)
  app.delete('/api/admin/players/:playerId', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { playerId } = req.params;
      const existing = currentState.players[playerId];
      if (!existing) {
        res.status(404).json({ error: 'Player not found.' });
        return;
      }
      const teamMap = buildTeamMap(currentState);
      const homeName = teamMap[existing.homeTeamId]?.shortCode ?? existing.homeTeamId;

      await runDbMutation(async () => {
        await deletePlayersInDb([playerId]);

        delete currentState.players[playerId];
        delete currentState.soldRecords[playerId];
        delete currentState.completedRecords[playerId];
        currentState.unsoldIds = currentState.unsoldIds.filter((id) => id !== playerId);
        currentState.auctionPoolIds = currentState.auctionPoolIds.filter((id) => id !== playerId);
        recomputeTeamBudgets(currentState);

        if (currentState.currentPlayerId === playerId) {
          const nextIdx = findNextPendingLotIndex(currentState, currentState.currentLotIndex);
          if (nextIdx !== null) {
            loadLot(currentState, nextIdx, false);
          } else {
            currentState.currentPlayerId = null;
            currentState.lotStatus = 'completed';
            currentState.lotEndsAt = null;
          }
        } else if (currentState.currentPlayerId) {
          const newIdx = currentState.auctionPoolIds.indexOf(currentState.currentPlayerId);
          if (newIdx !== -1) currentState.currentLotIndex = newIdx;
        }

        pushActivity(currentState, {
          type: 'admin',
          message: `Admin removed ${existing.name} (${homeName}) from the league registry.`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to remove player.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Edit team details & logo photo (writes live to PostgreSQL)
  app.put('/api/admin/teams/:teamId', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { teamId } = req.params;
      const idx = currentState.teams.findIndex((t) => t.id === teamId);
      if (idx === -1) {
        res.status(404).json({ error: 'Team not found.' });
        return;
      }
      const existing = currentState.teams[idx];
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

      await runDbMutation(async () => {
        await upsertTeamInDb(updated, idx);
        currentState.teams[idx] = updated;
        recomputeTeamBudgets(currentState);
        pushActivity(currentState, {
          type: 'admin',
          teamId,
          message: `Admin updated franchise profile for ${updated.name} (${updated.shortCode}).`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true, team: updated });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update team.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Directly assign a player into a team's drafted squad (writes live to PostgreSQL)
  app.post('/api/admin/squad/assign', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { teamId, playerId, price } = req.body ?? {};
      const teamMap = buildTeamMap(currentState);
      const team = teamMap[teamId];
      const player = currentState.players[playerId];
      if (!team || !player) {
        res.status(400).json({ error: 'Valid team and player are required.' });
        return;
      }
      if (currentState.soldRecords[playerId]) {
        res.status(400).json({ error: `${player.name} is already drafted by another franchise.` });
        return;
      }
      const snap = currentState.teamBudgets[teamId];
      if (!snap) {
        res.status(400).json({ error: 'Team budget snapshot missing.' });
        return;
      }
      if (snap.playerIds.length >= MAX_SQUAD_QUOTA) {
        res
          .status(400)
          .json({ error: `${team.name} has reached the max squad quota (${MAX_SQUAD_QUOTA}).` });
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

      const lotIdx = currentState.auctionPoolIds.indexOf(playerId);
      const nowMs = Date.now();
      const record = {
        playerId,
        teamId,
        price: numericPrice,
        lotNumber: lotIdx >= 0 ? lotIdx + 1 : 0,
        timestamp: nowMs,
      };
      const completedRec: CompletedBiddingRecord = {
        playerId,
        lotNumber: record.lotNumber,
        outcome: 'sold',
        winningTeamId: teamId,
        finalPrice: numericPrice,
        openingBid: numericPrice,
        bidCount: 1,
        bidHistory: [
          {
            id: `bid-assign-${nowMs}`,
            teamId,
            amount: numericPrice,
            timestamp: nowMs,
          },
        ],
        completedAt: nowMs,
      };
      await runDbMutation(async () => {
        await upsertSoldRecordInDb(record);
        await upsertCompletedBiddingRecordInDb(completedRec);

        currentState.soldRecords[playerId] = record;
        currentState.completedRecords[playerId] = completedRec;
        currentState.unsoldIds = currentState.unsoldIds.filter((id) => id !== playerId);
        recomputeTeamBudgets(currentState);

        if (currentState.currentPlayerId === playerId) {
          currentState.lotStatus = 'sold';
          currentState.currentBid = numericPrice;
          currentState.highestBidderTeamId = teamId;
          currentState.bidHistory = completedRec.bidHistory.map((b) => ({ ...b }));
          currentState.lotEndsAt = null;
        }

        pushActivity(currentState, {
          type: 'admin',
          teamId,
          amount: numericPrice,
          message: `Admin drafted ${player.name} directly to ${team.name} (${team.shortCode}) for ${numericPrice} PTS.`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to assign player to squad.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Release/remove a player from a team's drafted squad (writes live to PostgreSQL)
  app.post('/api/admin/squad/release', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { playerId } = req.body ?? {};
      const record = currentState.soldRecords[playerId];
      const player = currentState.players[playerId];
      if (!record || !player) {
        res.status(404).json({ error: 'Drafted player record not found.' });
        return;
      }
      const teamMap = buildTeamMap(currentState);
      const team = teamMap[record.teamId];

      await runDbMutation(async () => {
        await deleteSoldRecordsInDb([playerId]);
        await deleteCompletedBiddingRecordsInDb([playerId]);
        delete currentState.soldRecords[playerId];
        delete currentState.completedRecords[playerId];
        recomputeTeamBudgets(currentState);

        pushActivity(currentState, {
          type: 'admin',
          teamId: record.teamId,
          message: `Admin released ${player.name} from ${team?.name ?? record.teamId} (+${record.price} PTS refunded).`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to release player.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Bulk release drafted players from a team's squad (writes live to PostgreSQL)
  app.post('/api/admin/squad/bulk-release', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { teamId, playerIds } = req.body ?? {};
      const teamMap = buildTeamMap(currentState);
      const team = typeof teamId === 'string' ? teamMap[teamId] : null;
      if (!team) {
        res.status(400).json({ error: 'Valid teamId is required.' });
        return;
      }

      const idsToRelease: string[] = [];
      let refundedPoints = 0;

      if (Array.isArray(playerIds) && playerIds.length > 0) {
        for (const pid of playerIds) {
          if (typeof pid !== 'string') continue;
          const rec = currentState.soldRecords[pid];
          if (rec && rec.teamId === teamId) {
            refundedPoints += rec.price;
            idsToRelease.push(pid);
          }
        }
      } else {
        for (const [pid, rec] of Object.entries(currentState.soldRecords)) {
          if (rec.teamId === teamId) {
            refundedPoints += rec.price;
            idsToRelease.push(pid);
          }
        }
      }

      if (idsToRelease.length === 0) {
        res.status(400).json({ error: 'No matching drafted players found to release.' });
        return;
      }

      await runDbMutation(async () => {
        await deleteSoldRecordsInDb(idsToRelease);
        await deleteCompletedBiddingRecordsInDb(idsToRelease);
        for (const pid of idsToRelease) {
          delete currentState.soldRecords[pid];
          delete currentState.completedRecords[pid];
        }

        recomputeTeamBudgets(currentState);
        pushActivity(currentState, {
          type: 'admin',
          teamId,
          message: `Admin released ${idsToRelease.length} drafted player(s) from ${team.name} (+${refundedPoints} PTS refunded).`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true, releasedCount: idsToRelease.length, refundedPoints });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to bulk release squad players.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Bulk remove players from a team, selection of IDs, or entire registry (live PostgreSQL)
  app.post('/api/admin/players/bulk-delete', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { mode, playerIds, teamId } = req.body ?? {};
      const teamMap = buildTeamMap(currentState);

      let targetIds: string[] = [];
      let label = '';

      if (mode === 'ids') {
        if (!Array.isArray(playerIds) || playerIds.length === 0) {
          res.status(400).json({ error: 'No player IDs supplied for bulk removal.' });
          return;
        }
        targetIds = playerIds.filter(
          (id): id is string => typeof id === 'string' && Boolean(currentState.players[id])
        );
        label = `${targetIds.length} selected player(s)`;
      } else if (mode === 'team') {
        if (typeof teamId !== 'string' || !teamMap[teamId]) {
          res.status(400).json({ error: 'Valid teamId is required.' });
          return;
        }
        targetIds = Object.values(currentState.players)
          .filter((p) => p.homeTeamId === teamId)
          .map((p) => p.id);
        label = `all ${targetIds.length} player(s) in ${teamMap[teamId].name}`;
      } else if (mode === 'all') {
        targetIds = Object.keys(currentState.players);
        label = `all ${targetIds.length} player(s) across the league registry`;
      } else {
        res.status(400).json({ error: 'Invalid bulk delete mode.' });
        return;
      }

      if (targetIds.length === 0) {
        res.status(400).json({ error: 'No matching players found to remove.' });
        return;
      }

      await runDbMutation(async () => {
        await deletePlayersInDb(targetIds);

        const removeSet = new Set(targetIds);
        for (const pid of targetIds) {
          delete currentState.players[pid];
          delete currentState.soldRecords[pid];
          delete currentState.completedRecords[pid];
        }

        currentState.unsoldIds = currentState.unsoldIds.filter((id) => !removeSet.has(id));
        currentState.auctionPoolIds = currentState.auctionPoolIds.filter((id) => !removeSet.has(id));
        recomputeTeamBudgets(currentState);

        if (currentState.currentPlayerId && removeSet.has(currentState.currentPlayerId)) {
          const nextIdx = findNextPendingLotIndex(currentState, 0);
          if (nextIdx !== null) {
            loadLot(currentState, nextIdx, false);
          } else {
            currentState.currentPlayerId = null;
            currentState.currentLotIndex = 0;
            currentState.currentBid = 0;
            currentState.highestBidderTeamId = null;
            currentState.raisedHandTeamIds = [];
            currentState.bidHistory = [];
            currentState.lotEndsAt = null;
            currentState.lotStatus = currentState.auctionPoolIds.length === 0 ? 'idle' : 'completed';
          }
        } else if (currentState.currentPlayerId) {
          const newIdx = currentState.auctionPoolIds.indexOf(currentState.currentPlayerId);
          if (newIdx !== -1) currentState.currentLotIndex = newIdx;
        }

        pushActivity(currentState, {
          type: 'admin',
          teamId: typeof teamId === 'string' ? teamId : undefined,
          message: `Admin bulk-removed ${label}.`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true, removedCount: targetIds.length });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Bulk delete failed.';
      res.status(500).json({ error: message });
    }
  });

  // Admin: Bulk Excel / CSV / Google Sheets import into teams (writes live to PostgreSQL)
  app.post('/api/admin/import-players', async (req, res) => {
    try {
      const currentState = await ensureInitialized();
      const { rows, mode, source } = req.body ?? {};
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'No player rows supplied for import.' });
        return;
      }
      if (rows.length > 5000) {
        res.status(400).json({ error: 'Maximum 5,000 rows per upload batch.' });
        return;
      }

      const teamMap = buildTeamMap(currentState);
      const importMode =
        mode === 'replaceAllTeams'
          ? 'replaceAllTeams'
          : mode === 'replaceTeam'
            ? 'replaceTeam'
            : 'append';
      const sourceLabel = source === 'google-sheets' ? 'Google Sheets sync' : 'Excel import';

      if (importMode === 'replaceAllTeams') {
        const TEAM_COLORS = [
          ['#1E3A8A', '#F59E0B'],
          ['#065F46', '#34D399'],
          ['#991B1B', '#FBBF24'],
          ['#3730A3', '#38BDF8'],
          ['#581C87', '#EAB308'],
          ['#92400E', '#FDE047'],
          ['#0F766E', '#FACC15'],
          ['#1D4ED8', '#FB923C'],
          ['#7C2D12', '#FCD34D'],
          ['#B91C1C', '#F8FAFC'],
          ['#0369A1', '#FDE047'],
          ['#047857', '#FBBF24'],
          ['#334155', '#38BDF8'],
          ['#155E75', '#FBBF24'],
          ['#C2410C', '#FEF08A'],
        ];

        const seenTeamNames = new Map<string, VplTeam>();
        const usedCodes = new Set<string>();

        const makeShortCode = (teamName: string, index: number): string => {
          const words = teamName
            .replace(/[^a-zA-Z0-9\s]/g, ' ')
            .trim()
            .split(/\s+/)
            .filter(Boolean);
          let code = '';
          if (words.length >= 2) {
            code = words
              .slice(0, 3)
              .map((w) => w[0])
              .join('')
              .toUpperCase();
          } else if (words.length === 1) {
            code = words[0].slice(0, 3).toUpperCase();
          }
          if (!code) code = `T${index + 1}`;
          let candidate = code.slice(0, 4);
          let suffix = 1;
          while (usedCodes.has(candidate)) {
            candidate = `${code.slice(0, 2)}${suffix}`.slice(0, 4);
            suffix++;
          }
          usedCodes.add(candidate);
          return candidate;
        };

        const validated: VplPlayer[] = [];
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i] ?? {};
          const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
          const existingMatched =
            typeof r.homeTeamId === 'string' && teamMap[r.homeTeamId]
              ? teamMap[r.homeTeamId].name
              : '';
          const rawTeamName =
            typeof r.teamName === 'string' && r.teamName.trim()
              ? r.teamName.trim().slice(0, 60)
              : existingMatched;

          if (!name || !rawTeamName) {
            res.status(400).json({
              error: `Row ${i + 1} is missing a valid player name or Home Team Name.`,
            });
            return;
          }

          const teamKey = rawTeamName.toLowerCase();
          let teamObj = seenTeamNames.get(teamKey);
          if (!teamObj) {
            const idx = seenTeamNames.size;
            const existingByName = currentState.teams.find(
              (t) => t.name.toLowerCase() === teamKey || t.shortCode.toLowerCase() === teamKey
            );
            const [primary, accent] = TEAM_COLORS[idx % TEAM_COLORS.length];
            const id = `t${String(idx + 1).padStart(2, '0')}`;
            teamObj = {
              id,
              name: rawTeamName,
              shortCode:
                existingByName && !usedCodes.has(existingByName.shortCode)
                  ? (usedCodes.add(existingByName.shortCode), existingByName.shortCode)
                  : makeShortCode(rawTeamName, idx),
              zone: existingByName?.zone ?? rawTeamName,
              ownerName: existingByName?.ownerName ?? 'Team Owner',
              primaryColor: existingByName?.primaryColor ?? primary,
              accentColor: existingByName?.accentColor ?? accent,
              totalBudget: existingByName?.totalBudget ?? TEAM_TOTAL_BUDGET,
              logoUrl: existingByName?.logoUrl,
            };
            seenTeamNames.set(teamKey, teamObj);
          }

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
          const age = Number.isFinite(ageNum)
            ? Math.min(50, Math.max(15, Math.round(ageNum)))
            : 24;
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
            homeTeamId: teamObj.id,
            role,
            battingStyle,
            bowlingStyle,
            age,
            tier,
            basePoints,
            defaultInAuctionPool: true,
            stats: sanitizeStats(r.stats),
          });
        }

        const nextTeams = Array.from(seenTeamNames.values());
        await runDbMutation(async () => {
          await replaceAllTeamsAndPlayersInDb(nextTeams, validated);

          currentState.teams = nextTeams;
          const nextPlayersMap: Record<string, VplPlayer> = {};
          for (const p of validated) nextPlayersMap[p.id] = p;
          currentState.players = nextPlayersMap;
          currentState.soldRecords = {};
          currentState.completedRecords = {};
          currentState.unsoldIds = [];
          currentState.bidHistory = [];
          currentState.currentBid = 0;
          currentState.highestBidderTeamId = null;
          currentState.raisedHandTeamIds = [];
          currentState.lotEndsAt = null;
          currentState.remainingSecondsOnPause = null;
          currentState.lotDurationSeconds = INITIAL_LOT_SECONDS;
          currentState.auctionPoolIds = validated.map((p) => p.id);
          currentState.currentLotIndex = 0;
          currentState.currentPlayerId = currentState.auctionPoolIds[0] ?? null;
          currentState.lotStatus = currentState.currentPlayerId ? 'idle' : 'completed';
          recomputeTeamBudgets(currentState);

          pushActivity(currentState, {
            type: 'admin',
            message: `${sourceLabel} replaced the league roster with ${nextTeams.length} team(s) and ${validated.length} player(s).`,
          });
          await saveAuctionMetaInDb(currentState);
        });
        broadcastState(currentState);
        res.json({
          ok: true,
          importedCount: validated.length,
          teamsUpdated: nextTeams.length,
        });
        return;
      }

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

      const removePlayerIds: string[] = [];
      if (importMode === 'replaceTeam') {
        for (const pid of Object.keys(currentState.players)) {
          const p = currentState.players[pid];
          if (
            affectedTeams.has(p.homeTeamId) &&
            !currentState.soldRecords[pid] &&
            currentState.currentPlayerId !== pid
          ) {
            removePlayerIds.push(pid);
          }
        }
      }

      await runDbMutation(async () => {
        await importPlayersInDb(validated, removePlayerIds);

        for (const pid of removePlayerIds) {
          delete currentState.players[pid];
          currentState.auctionPoolIds = currentState.auctionPoolIds.filter((id) => id !== pid);
          currentState.unsoldIds = currentState.unsoldIds.filter((id) => id !== pid);
        }

        for (const p of validated) {
          currentState.players[p.id] = p;
          if (p.defaultInAuctionPool && currentState.auctionPoolIds.length < AUCTION_POOL_TARGET) {
            currentState.auctionPoolIds.push(p.id);
          }
        }

        pushActivity(currentState, {
          type: 'admin',
          message: `${sourceLabel} completed: ${validated.length} player(s) imported across ${affectedTeams.size} team(s) (${importMode === 'replaceTeam' ? 'replaced non-drafted roster' : 'appended'}).`,
        });
        await saveAuctionMetaInDb(currentState);
      });
      broadcastState(currentState);
      res.json({ ok: true, importedCount: validated.length, teamsUpdated: affectedTeams.size });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Bulk import failed.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Live state endpoint accessible by authenticated Admin & Viewer accounts
  app.get('/api/state', requireAuthenticated, async (_req, res) => {
    try {
      const currentState = await ensureInitialized();
      res.json({
        ...currentState,
        connectedClients: authenticatedSockets.size,
        serverTime: Date.now(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load live auction state.';
      res.status(500).json({ error: message });
    }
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
