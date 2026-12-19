import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { ActivityLogItem, BidEvent, PlayerStats } from '../shared/types.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const viewerUsers = pgTable('viewer_users', {
  id: serial('id').primaryKey(),
  username: text('username').notNull().unique(),
  mobileNumber: text('mobile_number').notNull().unique(),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const adminConfig = pgTable('admin_config', {
  id: integer('id').primaryKey(),
  username: text('username').notNull(),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  sortOrder: integer('sort_order').notNull().default(0),
  name: text('name').notNull(),
  shortCode: text('short_code').notNull(),
  zone: text('zone').notNull(),
  ownerName: text('owner_name').notNull(),
  primaryColor: text('primary_color').notNull(),
  accentColor: text('accent_color').notNull(),
  totalBudget: integer('total_budget').notNull().default(1000),
  logoUrl: text('logo_url'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const players = pgTable('players', {
  id: text('id').primaryKey(),
  serialNumber: text('serial_number'),
  name: text('name').notNull(),
  homeTeamId: text('home_team_id').notNull(),
  role: text('role').notNull(),
  battingStyle: text('batting_style').notNull(),
  bowlingStyle: text('bowling_style').notNull(),
  age: integer('age').notNull().default(24),
  tier: text('tier').notNull().default('Tier B'),
  basePoints: integer('base_points').notNull().default(30),
  defaultInAuctionPool: boolean('default_in_auction_pool').notNull().default(false),
  photoUrl: text('photo_url'),
  statsJson: jsonb('stats_json').$type<PlayerStats>().notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const soldRecords = pgTable('sold_records', {
  playerId: text('player_id').primaryKey(),
  teamId: text('team_id').notNull(),
  price: integer('price').notNull(),
  lotNumber: integer('lot_number').notNull().default(0),
  soldAtMs: bigint('sold_at_ms', { mode: 'number' }).notNull(),
});

export const auctionMeta = pgTable('auction_meta', {
  id: integer('id').primaryKey(),
  auctionPoolIds: jsonb('auction_pool_ids').$type<string[]>().notNull(),
  currentLotIndex: integer('current_lot_index').notNull().default(0),
  currentPlayerId: text('current_player_id'),
  lotStatus: text('lot_status').notNull().default('idle'),
  currentBid: integer('current_bid').notNull().default(0),
  highestBidderTeamId: text('highest_bidder_team_id'),
  raisedHandTeamIds: jsonb('raised_hand_team_ids').$type<string[]>().notNull().default([]),
  bidHistory: jsonb('bid_history').$type<BidEvent[]>().notNull(),
  lotDurationSeconds: integer('lot_duration_seconds').notNull().default(25),
  unsoldIds: jsonb('unsold_ids').$type<string[]>().notNull(),
  activityFeed: jsonb('activity_feed').$type<ActivityLogItem[]>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const completedBiddingRecords = pgTable('completed_bidding_records', {
  playerId: text('player_id').primaryKey(),
  lotNumber: integer('lot_number').notNull().default(0),
  outcome: text('outcome').notNull(),
  winningTeamId: text('winning_team_id'),
  finalPrice: integer('final_price').notNull().default(0),
  openingBid: integer('opening_bid').notNull().default(0),
  bidCount: integer('bid_count').notNull().default(0),
  bidHistoryJson: jsonb('bid_history_json').$type<BidEvent[]>().notNull(),
  completedAtMs: bigint('completed_at_ms', { mode: 'number' }).notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const mediaAssets = pgTable('media_assets', {
  filename: text('filename').primaryKey(),
  contentType: text('content_type').notNull(),
  dataBase64: text('data_base64').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});
