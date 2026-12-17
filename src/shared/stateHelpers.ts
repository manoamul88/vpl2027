import type {
  AuctionState,
  PlayerStats,
  VplPlayer,
  VplTeam,
} from './types.ts';
import {
  VPL_PLAYER_MAP,
  VPL_PLAYERS,
  VPL_TEAM_MAP,
  VPL_TEAMS,
  getDefaultAuctionPoolIds,
} from './vplData.ts';

export function buildTeamMap(state: AuctionState | null | undefined): Record<string, VplTeam> {
  if (!state || !Array.isArray(state.teams) || state.teams.length === 0) {
    return VPL_TEAM_MAP;
  }
  const map: Record<string, VplTeam> = {};
  for (const t of state.teams) {
    map[t.id] = t;
  }
  return map;
}

export function getTeamsList(state: AuctionState | null | undefined): VplTeam[] {
  return state && Array.isArray(state.teams) && state.teams.length > 0 ? state.teams : VPL_TEAMS;
}

export function getPlayersMap(state: AuctionState | null | undefined): Record<string, VplPlayer> {
  return state && state.players && Object.keys(state.players).length > 0
    ? state.players
    : VPL_PLAYER_MAP;
}

export function getPlayersList(state: AuctionState | null | undefined): VplPlayer[] {
  return state && state.players ? Object.values(state.players) : VPL_PLAYERS;
}

export function createSeedTeams(): VplTeam[] {
  return VPL_TEAMS.map((t) => ({ ...t }));
}

export function createSeedPlayersMap(): Record<string, VplPlayer> {
  const map: Record<string, VplPlayer> = {};
  for (const p of VPL_PLAYERS) {
    map[p.id] = {
      ...p,
      stats: { ...p.stats },
    };
  }
  return map;
}

export function sanitizeStats(input: Partial<PlayerStats> | undefined): PlayerStats {
  const num = (v: unknown, fallback: number, min = 0, max = 99999) => {
    if (v === undefined || v === null || v === '') return fallback;
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  const str = (v: unknown, fallback: string, maxLen = 16) => {
    if (typeof v !== 'string') return fallback;
    const trimmed = v.trim();
    return trimmed ? trimmed.slice(0, maxLen) : fallback;
  };

  return {
    matches: Math.round(num(input?.matches, 0, 0, 999)),
    runs: Math.round(num(input?.runs, 0, 0, 99999)),
    battingAvg: Number(num(input?.battingAvg, 0, 0, 999).toFixed(1)),
    strikeRate: Number(num(input?.strikeRate, 0, 0, 600).toFixed(1)),
    fifties: Math.round(num(input?.fifties, 0, 0, 500)),
    hundreds: Math.round(num(input?.hundreds, 0, 0, 200)),
    highScore: str(input?.highScore, '—', 10),
    wickets: Math.round(num(input?.wickets, 0, 0, 9999)),
    economy: Number(num(input?.economy, 0, 0, 36).toFixed(2)),
    bowlingAvg: Number(num(input?.bowlingAvg, 0, 0, 999).toFixed(1)),
    bestBowling: str(input?.bestBowling, '—', 10),
    catches: Math.round(num(input?.catches, 0, 0, 999)),
    scoutingIndex: Math.round(num(input?.scoutingIndex, 70, 0, 99)),
  };
}

export { getDefaultAuctionPoolIds };
