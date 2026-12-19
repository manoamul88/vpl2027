export type PlayerRole = 'Batsman' | 'Bowler' | 'All-Rounder' | 'Wicket-Keeper';
export type PlayerTier = 'Marquee' | 'Tier A' | 'Tier B' | 'Emerging';
export type BattingStyle = 'Right-Hand Bat' | 'Left-Hand Bat';
export type LotStatus = 'idle' | 'live' | 'paused' | 'sold' | 'unsold' | 'completed';
export type UserSessionRole = 'admin' | 'viewer';

export interface VplTeam {
  id: string;
  name: string;
  shortCode: string;
  zone: string;
  ownerName: string;
  primaryColor: string;
  accentColor: string;
  totalBudget: number;
  logoUrl?: string;
}

export interface PlayerStats {
  matches: number;
  runs: number;
  battingAvg: number;
  strikeRate: number;
  fifties: number;
  hundreds: number;
  highScore: string;
  wickets: number;
  economy: number;
  bowlingAvg: number;
  bestBowling: string;
  catches: number;
  scoutingIndex: number;
}

export interface VplPlayer {
  id: string;
  serialNumber?: string;
  name: string;
  homeTeamId: string;
  role: PlayerRole;
  battingStyle: BattingStyle;
  bowlingStyle: string;
  age: number;
  tier: PlayerTier;
  basePoints: number;
  defaultInAuctionPool: boolean;
  photoUrl?: string;
  stats: PlayerStats;
}

export interface BidEvent {
  id: string;
  teamId: string;
  amount: number;
  timestamp: number;
}

export interface SoldRecord {
  playerId: string;
  teamId: string;
  price: number;
  lotNumber: number;
  timestamp: number;
}

export interface CompletedBiddingRecord {
  playerId: string;
  lotNumber: number;
  outcome: 'sold' | 'unsold';
  winningTeamId: string | null;
  finalPrice: number;
  openingBid: number;
  bidCount: number;
  bidHistory: BidEvent[];
  completedAt: number;
}

export interface ActivityLogItem {
  id: string;
  type: 'bid' | 'sold' | 'unsold' | 'system' | 'pool' | 'admin';
  message: string;
  teamId?: string;
  amount?: number;
  timestamp: number;
}

export interface TeamAuctionSnapshot {
  teamId: string;
  remainingBudget: number;
  spentBudget: number;
  playerIds: string[];
}

export interface AuctionState {
  teams: VplTeam[];
  players: Record<string, VplPlayer>;
  auctionPoolIds: string[];
  currentLotIndex: number;
  currentPlayerId: string | null;
  lotStatus: LotStatus;
  currentBid: number;
  highestBidderTeamId: string | null;
  raisedHandTeamIds?: string[];
  bidHistory: BidEvent[];
  lotEndsAt: number | null;
  remainingSecondsOnPause: number | null;
  lotDurationSeconds?: number;
  soldRecords: Record<string, SoldRecord>;
  completedRecords: Record<string, CompletedBiddingRecord>;
  unsoldIds: string[];
  teamBudgets: Record<string, TeamAuctionSnapshot>;
  activityFeed: ActivityLogItem[];
  connectedClients: number;
  serverTime: number;
}

export type ClientWsMessage =
  | { type: 'auth:authenticate'; token: string }
  | { type: 'bid:place'; teamId: string; amount: number; isCustom?: boolean }
  | { type: 'bid:undo' }
  | { type: 'lot:toggleRaisedHand'; teamId: string }
  | { type: 'lot:clearRaisedHands' }
  | { type: 'lot:start'; lotIndex?: number }
  | { type: 'lot:pause' }
  | { type: 'lot:resume' }
  | { type: 'lot:extendClock'; addSeconds?: number; setSeconds?: number }
  | { type: 'lot:hammerSold' }
  | { type: 'lot:markUnsold' }
  | {
      type: 'lot:undoCompleted';
      playerId: string;
      mode: 'previousBid' | 'reopenLot' | 'returnToPending';
    }
  | {
      type: 'lot:updateCompletedBid';
      playerId: string;
      price: number;
      teamId?: string;
    }
  | { type: 'lot:next' }
  | { type: 'lot:reauctionUnsold' }
  | { type: 'pool:swapPlayer'; addPlayerId: string; removePlayerId: string }
  | { type: 'auction:reset' };

export type ServerWsMessage =
  | { type: 'auction:state'; state: AuctionState }
  | { type: 'auction:error'; message: string }
  | { type: 'auth:unauthorized'; message: string };

