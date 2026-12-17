import type { AuctionState, PlayerRole, TeamAuctionSnapshot } from '../shared/types.ts';
import { PLAYER_BASE_POINTS, TEAM_TOTAL_BUDGET, VPL_TEAM_MAP } from '../shared/vplData.ts';

export const MIN_SQUAD_QUOTA = 5;
export const MAX_SQUAD_QUOTA = 8;

export const VPL_CREST_IMAGE = '/src/assets/images/vpl_league_crest_1797479763575.jpg';

export function getPlayerPortrait(role: PlayerRole): string {
  switch (role) {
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
  return currentBid === 0 ? PLAYER_BASE_POINTS : currentBid + 5;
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
  if (!state.currentPlayerId) {
    return { valid: false, reason: 'No player currently on the block.' };
  }
  if (state.lotStatus !== 'idle' && state.lotStatus !== 'live') {
    return { valid: false, reason: 'Bidding is closed for this lot.' };
  }
  if (state.soldRecords[state.currentPlayerId]) {
    return { valid: false, reason: 'Player has already been sold.' };
  }

  const team = VPL_TEAM_MAP[teamId];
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

  if (state.currentBid === 0) {
    if (numericAmount < PLAYER_BASE_POINTS) {
      return {
        valid: false,
        reason: `Minimum base point is ${PLAYER_BASE_POINTS} PTS.`,
      };
    }
  } else if (numericAmount < state.currentBid + 5) {
    return {
      valid: false,
      reason: `Bid must be at least ${state.currentBid + 5} PTS (+5 increment).`,
    };
  }

  if (numericAmount > snapshot.remainingBudget) {
    return {
      valid: false,
      reason: `Exceeds ${team.shortCode} remaining purse (${snapshot.remainingBudget} / ${TEAM_TOTAL_BUDGET} PTS).`,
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
