import type { AuctionState, PlayerRole, TeamAuctionSnapshot, VplPlayer } from '../shared/types.ts';
import { BID_INCREMENT_POINTS, PLAYER_BASE_POINTS, TEAM_TOTAL_BUDGET } from '../shared/vplData.ts';
import { buildTeamMap, getPlayersMap } from '../shared/stateHelpers.ts';

export const MIN_SQUAD_QUOTA = 5;
export const MAX_SQUAD_QUOTA = 8;
export const INITIAL_LOT_CLOCK_SECONDS = 25;
export const MAX_LOT_CLOCK_SECONDS = 300;

export function formatAuctionClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe >= 60) {
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(safe).padStart(2, '0')}s`;
}

export const VPL_CREST_IMAGE =
  '/assets/aistudio/WhatsApp_Image_2026-12-17_at_17.52.08_b41667ec.jpeg';

export function getPlayerPortrait(roleOrPlayer: PlayerRole | VplPlayer): string {
  if (typeof roleOrPlayer !== 'string') {
    if (roleOrPlayer.photoUrl) {
      return roleOrPlayer.photoUrl;
    }
    return getPlayerPortrait(roleOrPlayer.role);
  }
  switch (roleOrPlayer) {
    case 'Bowler':
      return '/src/assets/images/player_portrait_bowler_1797479766259.jpg';
    case 'All-Rounder':
      return '/src/assets/images/player_portrait_allrounder_1797479764990.jpg';
    case 'Batsman':
    case 'Wicket-Keeper':
    default:
      return '/src/assets/images/player_portrait_batter_1797479765070.jpg';
  }
}

export function getMaxSafeBid(snapshot: TeamAuctionSnapshot | undefined): number {
  if (!snapshot) return 0;
  const draftedCount = snapshot.playerIds.length;
  if (draftedCount >= MAX_SQUAD_QUOTA) return 0;
  const remainingRequiredAfterThis = Math.max(0, MIN_SQUAD_QUOTA - draftedCount - 1);
  const reserve = remainingRequiredAfterThis * PLAYER_BASE_POINTS;
  return Math.max(0, snapshot.remainingBudget - reserve);
}

export function getReservedPoints(snapshot: TeamAuctionSnapshot | undefined): number {
  if (!snapshot) return MIN_SQUAD_QUOTA * PLAYER_BASE_POINTS;
  const remainingRequired = Math.max(0, MIN_SQUAD_QUOTA - snapshot.playerIds.length);
  return remainingRequired * PLAYER_BASE_POINTS;
}

export function getNextMinimumBid(currentBid: number): number {
  return currentBid === 0 ? PLAYER_BASE_POINTS : currentBid + BID_INCREMENT_POINTS;
}

export interface BidValidationResult {
  valid: boolean;
  reason?: string;
}

export function validateBidClient(
  teamId: string,
  amount: number,
  state: AuctionState
): BidValidationResult {
  const playersMap = getPlayersMap(state);
  const teamMap = buildTeamMap(state);

  if (!state.currentPlayerId || !playersMap[state.currentPlayerId]) {
    return { valid: false, reason: 'No player currently on the block.' };
  }
  if (
    state.lotStatus !== 'idle' &&
    state.lotStatus !== 'live' &&
    state.lotStatus !== 'paused'
  ) {
    return { valid: false, reason: 'Bidding is closed for this lot.' };
  }
  if (state.soldRecords[state.currentPlayerId]) {
    return { valid: false, reason: 'Player has already been sold.' };
  }

  const team = teamMap[teamId];
  const snapshot = state.teamBudgets[teamId];
  if (!team || !snapshot) {
    return { valid: false, reason: 'Select a valid franchise team.' };
  }

  if (state.highestBidderTeamId === teamId) {
    return { valid: false, reason: `${team.shortCode} already holds the highest bid.` };
  }

  if (snapshot.playerIds.length >= MAX_SQUAD_QUOTA) {
    return {
      valid: false,
      reason: `${team.shortCode} reached max squad limit (${MAX_SQUAD_QUOTA} players).`,
    };
  }

  const numericAmount = Math.floor(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { valid: false, reason: 'Enter a valid numeric bid.' };
  }

  const minBase = Math.max(
    PLAYER_BASE_POINTS,
    playersMap[state.currentPlayerId]?.basePoints ?? PLAYER_BASE_POINTS
  );
  if (state.currentBid === 0) {
    if (numericAmount < minBase) {
      return {
        valid: false,
        reason: `Minimum base point is ${minBase} PTS.`,
      };
    }
  } else if (numericAmount < state.currentBid + BID_INCREMENT_POINTS) {
    return {
      valid: false,
      reason: `Bid must be at least ${state.currentBid + BID_INCREMENT_POINTS} PTS (+${BID_INCREMENT_POINTS} increment).`,
    };
  }

  if (numericAmount > snapshot.remainingBudget) {
    return {
      valid: false,
      reason: `Exceeds ${team.shortCode} remaining purse (${snapshot.remainingBudget} / ${team.totalBudget ?? TEAM_TOTAL_BUDGET} PTS).`,
    };
  }

  const maxSafe = getMaxSafeBid(snapshot);
  if (numericAmount > maxSafe) {
    const neededAfter = Math.max(0, MIN_SQUAD_QUOTA - snapshot.playerIds.length - 1);
    return {
      valid: false,
      reason: `Quota reserve: keep ${neededAfter * PLAYER_BASE_POINTS} PTS for ${neededAfter} min squad slot(s). Max bid: ${maxSafe} PTS.`,
    };
  }

  return { valid: true };
}

export interface CustomBidValidationResult {
  valid: boolean;
  reason?: string;
  note?: string;
}

export function validateCustomBidClient(
  teamId: string,
  amount: number,
  state: AuctionState
): CustomBidValidationResult {
  const playersMap = getPlayersMap(state);
  const teamMap = buildTeamMap(state);

  if (!state.currentPlayerId || !playersMap[state.currentPlayerId]) {
    return { valid: false, reason: 'No player currently on the block.' };
  }
  if (
    state.lotStatus !== 'idle' &&
    state.lotStatus !== 'live' &&
    state.lotStatus !== 'paused'
  ) {
    return { valid: false, reason: 'Bidding is closed for this lot.' };
  }
  if (state.soldRecords[state.currentPlayerId]) {
    return { valid: false, reason: 'Player has already been sold.' };
  }

  const team = teamMap[teamId];
  const snapshot = state.teamBudgets[teamId];
  if (!team || !snapshot) {
    return { valid: false, reason: 'Select a valid franchise team.' };
  }

  const numericAmount = Math.floor(amount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { valid: false, reason: 'Enter any positive custom bid amount.' };
  }

  if (numericAmount > snapshot.remainingBudget) {
    return {
      valid: true,
      note: `Custom override: exceeds ${team.shortCode} remaining purse (${snapshot.remainingBudget} PTS).`,
    };
  }

  const maxSafe = getMaxSafeBid(snapshot);
  if (numericAmount > maxSafe) {
    return {
      valid: true,
      note: `Custom override: above recommended reserve max (${maxSafe} PTS).`,
    };
  }

  return { valid: true };
}
