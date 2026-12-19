import { asc, eq, inArray, lt, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  adminConfig,
  auctionMeta,
  completedBiddingRecords,
  mediaAssets,
  players,
  soldRecords,
  teams,
  users,
  viewerUsers,
} from './schema.ts';
import type {
  ActivityLogItem,
  AuctionState,
  BattingStyle,
  BidEvent,
  CompletedBiddingRecord,
  LotStatus,
  PlayerRole,
  PlayerTier,
  SoldRecord,
  TeamAuctionSnapshot,
  VplPlayer,
  VplTeam,
} from '../shared/types.ts';
import { sanitizeStats } from '../shared/stateHelpers.ts';
import { PLAYER_BASE_POINTS } from '../shared/vplData.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`${context}:`, error);
  return new Error('Database operation failed. Please try again later.', { cause: error });
}

export async function upsertFirebaseUser(uid: string, email: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    throw wrapDbError('Database Firebase user upsert failed', error);
  }
}

export async function getAdminCredentialsFromDb(): Promise<{
  username: string;
  salt: string;
  hash: string;
} | null> {
  try {
    const rows = await db
      .select()
      .from(adminConfig)
      .where(eq(adminConfig.id, 1))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      username: row.username,
      salt: row.passwordSalt,
      hash: row.passwordHash,
    };
  } catch (error) {
    throw wrapDbError('Failed to fetch admin config', error);
  }
}

export async function saveAdminCredentialsInDb(
  username: string,
  salt: string,
  hash: string
): Promise<void> {
  try {
    await db
      .insert(adminConfig)
      .values({
        id: 1,
        username,
        passwordSalt: salt,
        passwordHash: hash,
      })
      .onConflictDoNothing({ target: adminConfig.id });
  } catch (error) {
    throw wrapDbError('Failed to save admin config', error);
  }
}

export interface ViewerAccountRow {
  id: number;
  username: string;
  mobileNumber: string;
  passwordSalt: string;
  passwordHash: string;
}

export async function findViewerByIdentifier(identifier: string): Promise<ViewerAccountRow | null> {
  const trimmed = identifier.trim();
  const normalizedUser = trimmed.toLowerCase();
  const digits = trimmed.includes('@') ? '' : trimmed.replace(/\D/g, '');
  try {
    const rows = await db
      .select({
        id: viewerUsers.id,
        username: viewerUsers.username,
        mobileNumber: viewerUsers.mobileNumber,
        passwordSalt: viewerUsers.passwordSalt,
        passwordHash: viewerUsers.passwordHash,
      })
      .from(viewerUsers)
      .where(
        digits.length >= 8
          ? or(eq(viewerUsers.username, normalizedUser), eq(viewerUsers.mobileNumber, digits))
          : eq(viewerUsers.username, normalizedUser)
      )
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Failed to look up viewer account', error);
  }
}

export async function createViewerAccount(input: {
  username: string;
  mobileNumber: string;
  passwordSalt: string;
  passwordHash: string;
}): Promise<{ id: number; username: string; mobileNumber: string }> {
  try {
    const existing = await db
      .select({
        username: viewerUsers.username,
        mobileNumber: viewerUsers.mobileNumber,
      })
      .from(viewerUsers)
      .where(
        or(
          eq(viewerUsers.username, input.username),
          eq(viewerUsers.mobileNumber, input.mobileNumber)
        )
      )
      .limit(1);

    if (existing[0]) {
      if (existing[0].username === input.username) {
        throw new Error('USERNAME_TAKEN');
      }
      throw new Error('MOBILE_TAKEN');
    }

    const inserted = await db
      .insert(viewerUsers)
      .values({
        username: input.username,
        mobileNumber: input.mobileNumber,
        passwordSalt: input.passwordSalt,
        passwordHash: input.passwordHash,
      })
      .returning({
        id: viewerUsers.id,
        username: viewerUsers.username,
        mobileNumber: viewerUsers.mobileNumber,
      });
    return inserted[0];
  } catch (error) {
    if (error instanceof Error && (error.message === 'USERNAME_TAKEN' || error.message === 'MOBILE_TAKEN')) {
      throw error;
    }
    throw wrapDbError('Failed to create viewer account', error);
  }
}

function buildTeamRows(teamsList: VplTeam[]) {
  return teamsList.map((t, index) => ({
    id: t.id,
    sortOrder: index,
    name: t.name,
    shortCode: t.shortCode,
    zone: t.zone,
    ownerName: t.ownerName,
    primaryColor: t.primaryColor,
    accentColor: t.accentColor,
    totalBudget: t.totalBudget,
    logoUrl: t.logoUrl ?? null,
    updatedAt: new Date(),
  }));
}

function buildPlayerRows(playersList: VplPlayer[]) {
  return playersList.map((p, index) => ({
    id: p.id,
    serialNumber: p.serialNumber ?? null,
    name: p.name,
    homeTeamId: p.homeTeamId,
    role: p.role,
    battingStyle: p.battingStyle,
    bowlingStyle: p.bowlingStyle,
    age: p.age,
    tier: p.tier,
    basePoints: p.basePoints,
    defaultInAuctionPool: p.defaultInAuctionPool,
    photoUrl: p.photoUrl ?? null,
    statsJson: p.stats,
    sortOrder: index,
    updatedAt: new Date(),
  }));
}

export async function seedFullStateInDb(state: AuctionState): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(completedBiddingRecords);
      await tx.delete(soldRecords);
      await tx.delete(players);
      await tx.delete(teams);
      await tx.delete(auctionMeta);

      const teamRows = buildTeamRows(state.teams);
      if (teamRows.length > 0) {
        await tx.insert(teams).values(teamRows);
      }

      const playerList = Object.values(state.players);
      const playerRows = buildPlayerRows(playerList);
      for (let i = 0; i < playerRows.length; i += 100) {
        await tx.insert(players).values(playerRows.slice(i, i + 100));
      }

      const soldList = Object.values(state.soldRecords).map((r) => ({
        playerId: r.playerId,
        teamId: r.teamId,
        price: r.price,
        lotNumber: r.lotNumber,
        soldAtMs: r.timestamp,
      }));
      for (let i = 0; i < soldList.length; i += 100) {
        await tx.insert(soldRecords).values(soldList.slice(i, i + 100));
      }

      const completedList = Object.values(state.completedRecords ?? {}).map((r) => ({
        playerId: r.playerId,
        lotNumber: r.lotNumber,
        outcome: r.outcome,
        winningTeamId: r.winningTeamId,
        finalPrice: r.finalPrice,
        openingBid: r.openingBid,
        bidCount: r.bidCount,
        bidHistoryJson: r.bidHistory,
        completedAtMs: r.completedAt,
        updatedAt: new Date(),
      }));
      for (let i = 0; i < completedList.length; i += 100) {
        await tx.insert(completedBiddingRecords).values(completedList.slice(i, i + 100));
      }

      await tx.insert(auctionMeta).values({
        id: 1,
        auctionPoolIds: state.auctionPoolIds,
        currentLotIndex: state.currentLotIndex,
        currentPlayerId: state.currentPlayerId,
        lotStatus: state.lotStatus,
        currentBid: state.currentBid,
        highestBidderTeamId: state.highestBidderTeamId,
        raisedHandTeamIds: state.raisedHandTeamIds ?? [],
        bidHistory: state.bidHistory,
        lotDurationSeconds: state.lotDurationSeconds ?? 25,
        unsoldIds: state.unsoldIds,
        activityFeed: state.activityFeed,
        updatedAt: new Date(),
      });
    });
  } catch (error) {
    throw wrapDbError('Failed to persist full auction state', error);
  }
}

export async function loadOrSeedAuctionState(
  createInitialStateFn: () => AuctionState,
  recomputeBudgetsFn: (state: AuctionState) => void,
  initialLotSeconds: number
): Promise<AuctionState> {
  try {
    const teamRows = await db.select().from(teams).orderBy(asc(teams.sortOrder), asc(teams.id));

    if (teamRows.length === 0) {
      const fresh = createInitialStateFn();
      await seedFullStateInDb(fresh);
      return fresh;
    }

    const [playerRows, soldRows, completedRows, metaRows] = await Promise.all([
      db.select().from(players).orderBy(asc(players.sortOrder), asc(players.id)),
      db.select().from(soldRecords),
      db.select().from(completedBiddingRecords),
      db.select().from(auctionMeta).where(eq(auctionMeta.id, 1)).limit(1),
    ]);

    const loadedTeams: VplTeam[] = [];
    const teamsToRenameIds: string[] = [];
    for (const row of teamRows) {
      const isLegacySpartans =
        row.name.trim().toUpperCase() === 'VANIYAMBADI SPARTANS' ||
        (row.id === 't17' && row.name.trim().toUpperCase() !== 'VANIYAMBADI SUPER STRIKERS');
      if (isLegacySpartans) {
        teamsToRenameIds.push(row.id);
      }
      loadedTeams.push({
        id: row.id,
        name: isLegacySpartans ? 'VANIYAMBADI SUPER STRIKERS' : row.name,
        shortCode: isLegacySpartans ? 'VST' : row.shortCode,
        zone: row.zone,
        ownerName: row.ownerName,
        primaryColor: row.primaryColor,
        accentColor: row.accentColor,
        totalBudget: row.totalBudget,
        logoUrl: row.logoUrl ?? undefined,
      });
    }

    if (teamsToRenameIds.length > 0) {
      await db
        .update(teams)
        .set({
          name: 'VANIYAMBADI SUPER STRIKERS',
          shortCode: 'VST',
          updatedAt: new Date(),
        })
        .where(inArray(teams.id, teamsToRenameIds));
    }

    const loadedPlayers: Record<string, VplPlayer> = {};
    let hasLegacyBasePoints = false;
    for (const row of playerRows) {
      const normalizedBase = Math.max(PLAYER_BASE_POINTS, row.basePoints ?? PLAYER_BASE_POINTS);
      if (row.basePoints < PLAYER_BASE_POINTS) {
        hasLegacyBasePoints = true;
      }
      loadedPlayers[row.id] = {
        id: row.id,
        serialNumber: row.serialNumber ?? undefined,
        name: row.name,
        homeTeamId: row.homeTeamId,
        role: row.role as PlayerRole,
        battingStyle: row.battingStyle as BattingStyle,
        bowlingStyle: row.bowlingStyle,
        age: row.age,
        tier: row.tier as PlayerTier,
        basePoints: normalizedBase,
        defaultInAuctionPool: row.defaultInAuctionPool,
        photoUrl: row.photoUrl ?? undefined,
        stats: sanitizeStats(row.statsJson),
      };
    }

    if (hasLegacyBasePoints) {
      await db
        .update(players)
        .set({ basePoints: PLAYER_BASE_POINTS, updatedAt: new Date() })
        .where(lt(players.basePoints, PLAYER_BASE_POINTS));
    }

    const loadedSold: Record<string, SoldRecord> = {};
    for (const row of soldRows) {
      loadedSold[row.playerId] = {
        playerId: row.playerId,
        teamId: row.teamId,
        price: row.price,
        lotNumber: row.lotNumber,
        timestamp: Number(row.soldAtMs),
      };
    }

    const loadedCompleted: Record<string, CompletedBiddingRecord> = {};
    for (const row of completedRows) {
      loadedCompleted[row.playerId] = {
        playerId: row.playerId,
        lotNumber: row.lotNumber,
        outcome: row.outcome === 'unsold' ? 'unsold' : 'sold',
        winningTeamId: row.winningTeamId ?? null,
        finalPrice: row.finalPrice,
        openingBid: row.openingBid,
        bidCount: row.bidCount,
        bidHistory: Array.isArray(row.bidHistoryJson) ? (row.bidHistoryJson as BidEvent[]) : [],
        completedAt: Number(row.completedAtMs),
      };
    }

    const meta = metaRows[0];
    const poolIds = Array.isArray(meta?.auctionPoolIds) ? meta.auctionPoolIds : [];
    const unsoldList = Array.isArray(meta?.unsoldIds) ? meta.unsoldIds : [];

    // Backfill completedRecords for any existing sold or unsold players missing detailed records
    for (const sale of Object.values(loadedSold)) {
      if (!loadedCompleted[sale.playerId]) {
        loadedCompleted[sale.playerId] = {
          playerId: sale.playerId,
          lotNumber: sale.lotNumber,
          outcome: 'sold',
          winningTeamId: sale.teamId,
          finalPrice: sale.price,
          openingBid: sale.price,
          bidCount: 1,
          bidHistory: [
            {
              id: `bid-legacy-${sale.playerId}`,
              teamId: sale.teamId,
              amount: sale.price,
              timestamp: sale.timestamp,
            },
          ],
          completedAt: sale.timestamp,
        };
      }
    }
    for (const pid of unsoldList) {
      if (!loadedCompleted[pid] && !loadedSold[pid]) {
        const idx = poolIds.indexOf(pid);
        loadedCompleted[pid] = {
          playerId: pid,
          lotNumber: idx >= 0 ? idx + 1 : 0,
          outcome: 'unsold',
          winningTeamId: null,
          finalPrice: 0,
          openingBid: 0,
          bidCount: 0,
          bidHistory: [],
          completedAt: Date.now(),
        };
      }
    }

    const teamBudgets: Record<string, TeamAuctionSnapshot> = {};
    const hydrated: AuctionState = {
      teams: loadedTeams,
      players: loadedPlayers,
      auctionPoolIds: poolIds,
      currentLotIndex: meta?.currentLotIndex ?? 0,
      currentPlayerId: meta?.currentPlayerId ?? null,
      lotStatus: (meta?.lotStatus as LotStatus) ?? 'idle',
      currentBid: meta?.currentBid ?? 0,
      highestBidderTeamId: meta?.highestBidderTeamId ?? null,
      raisedHandTeamIds: Array.isArray(meta?.raisedHandTeamIds)
        ? (meta.raisedHandTeamIds as string[])
        : [],
      bidHistory: Array.isArray(meta?.bidHistory) ? (meta.bidHistory as BidEvent[]) : [],
      lotEndsAt: null,
      remainingSecondsOnPause: null,
      lotDurationSeconds: meta?.lotDurationSeconds ?? initialLotSeconds,
      soldRecords: loadedSold,
      completedRecords: loadedCompleted,
      unsoldIds: unsoldList,
      teamBudgets,
      activityFeed: Array.isArray(meta?.activityFeed)
        ? (meta.activityFeed as ActivityLogItem[])
        : [],
      connectedClients: 0,
      serverTime: Date.now(),
    };

    if (hydrated.lotStatus === 'live') {
      hydrated.lotStatus = 'paused';
      hydrated.remainingSecondsOnPause = initialLotSeconds;
      hydrated.lotEndsAt = null;
    }

    recomputeBudgetsFn(hydrated);
    return hydrated;
  } catch (error) {
    throw wrapDbError('Failed to load auction state from database', error);
  }
}

export async function upsertPlayerInDb(player: VplPlayer, sortOrder = 1000): Promise<void> {
  try {
    await db
      .insert(players)
      .values({
        id: player.id,
        serialNumber: player.serialNumber ?? null,
        name: player.name,
        homeTeamId: player.homeTeamId,
        role: player.role,
        battingStyle: player.battingStyle,
        bowlingStyle: player.bowlingStyle,
        age: player.age,
        tier: player.tier,
        basePoints: player.basePoints,
        defaultInAuctionPool: player.defaultInAuctionPool,
        photoUrl: player.photoUrl ?? null,
        statsJson: player.stats,
        sortOrder,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: players.id,
        set: {
          serialNumber: player.serialNumber ?? null,
          name: player.name,
          homeTeamId: player.homeTeamId,
          role: player.role,
          battingStyle: player.battingStyle,
          bowlingStyle: player.bowlingStyle,
          age: player.age,
          tier: player.tier,
          basePoints: player.basePoints,
          defaultInAuctionPool: player.defaultInAuctionPool,
          photoUrl: player.photoUrl ?? null,
          statsJson: player.stats,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    throw wrapDbError('Failed to save player in database', error);
  }
}

export async function deletePlayersInDb(playerIds: string[]): Promise<void> {
  if (playerIds.length === 0) return;
  try {
    await db.transaction(async (tx) => {
      for (let i = 0; i < playerIds.length; i += 200) {
        const chunk = playerIds.slice(i, i + 200);
        await tx
          .delete(completedBiddingRecords)
          .where(inArray(completedBiddingRecords.playerId, chunk));
        await tx.delete(soldRecords).where(inArray(soldRecords.playerId, chunk));
        await tx.delete(players).where(inArray(players.id, chunk));
      }
    });
  } catch (error) {
    throw wrapDbError('Failed to delete players from database', error);
  }
}

export async function importPlayersInDb(
  newPlayers: VplPlayer[],
  removePlayerIds: string[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      for (let i = 0; i < removePlayerIds.length; i += 200) {
        const chunk = removePlayerIds.slice(i, i + 200);
        await tx
          .delete(completedBiddingRecords)
          .where(inArray(completedBiddingRecords.playerId, chunk));
        await tx.delete(soldRecords).where(inArray(soldRecords.playerId, chunk));
        await tx.delete(players).where(inArray(players.id, chunk));
      }

      const rows = buildPlayerRows(newPlayers);
      for (let i = 0; i < rows.length; i += 100) {
        await tx.insert(players).values(rows.slice(i, i + 100));
      }
    });
  } catch (error) {
    throw wrapDbError('Failed to import players into database', error);
  }
}

export async function replaceAllTeamsAndPlayersInDb(
  newTeams: VplTeam[],
  newPlayers: VplPlayer[]
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(completedBiddingRecords);
      await tx.delete(soldRecords);
      await tx.delete(players);
      await tx.delete(teams);

      const teamRows = buildTeamRows(newTeams);
      if (teamRows.length > 0) {
        await tx.insert(teams).values(teamRows);
      }

      const playerRows = buildPlayerRows(newPlayers);
      for (let i = 0; i < playerRows.length; i += 100) {
        await tx.insert(players).values(playerRows.slice(i, i + 100));
      }
    });
  } catch (error) {
    throw wrapDbError('Failed to replace teams and players in database', error);
  }
}

export async function upsertTeamInDb(team: VplTeam, sortOrder = 0): Promise<void> {
  try {
    await db
      .insert(teams)
      .values({
        id: team.id,
        sortOrder,
        name: team.name,
        shortCode: team.shortCode,
        zone: team.zone,
        ownerName: team.ownerName,
        primaryColor: team.primaryColor,
        accentColor: team.accentColor,
        totalBudget: team.totalBudget,
        logoUrl: team.logoUrl ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: teams.id,
        set: {
          name: team.name,
          shortCode: team.shortCode,
          zone: team.zone,
          ownerName: team.ownerName,
          primaryColor: team.primaryColor,
          accentColor: team.accentColor,
          totalBudget: team.totalBudget,
          logoUrl: team.logoUrl ?? null,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    throw wrapDbError('Failed to update team in database', error);
  }
}

export async function upsertSoldRecordInDb(record: SoldRecord): Promise<void> {
  try {
    await db
      .insert(soldRecords)
      .values({
        playerId: record.playerId,
        teamId: record.teamId,
        price: record.price,
        lotNumber: record.lotNumber,
        soldAtMs: record.timestamp,
      })
      .onConflictDoUpdate({
        target: soldRecords.playerId,
        set: {
          teamId: record.teamId,
          price: record.price,
          lotNumber: record.lotNumber,
          soldAtMs: record.timestamp,
        },
      });
  } catch (error) {
    throw wrapDbError('Failed to save sold record in database', error);
  }
}

export async function deleteSoldRecordsInDb(playerIds: string[]): Promise<void> {
  if (playerIds.length === 0) return;
  try {
    await db.delete(soldRecords).where(inArray(soldRecords.playerId, playerIds));
  } catch (error) {
    throw wrapDbError('Failed to release drafted players from database', error);
  }
}

export async function upsertCompletedBiddingRecordInDb(
  record: CompletedBiddingRecord
): Promise<void> {
  try {
    await db
      .insert(completedBiddingRecords)
      .values({
        playerId: record.playerId,
        lotNumber: record.lotNumber,
        outcome: record.outcome,
        winningTeamId: record.winningTeamId,
        finalPrice: record.finalPrice,
        openingBid: record.openingBid,
        bidCount: record.bidCount,
        bidHistoryJson: record.bidHistory,
        completedAtMs: record.completedAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: completedBiddingRecords.playerId,
        set: {
          lotNumber: record.lotNumber,
          outcome: record.outcome,
          winningTeamId: record.winningTeamId,
          finalPrice: record.finalPrice,
          openingBid: record.openingBid,
          bidCount: record.bidCount,
          bidHistoryJson: record.bidHistory,
          completedAtMs: record.completedAt,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    throw wrapDbError('Failed to save completed bidding record in database', error);
  }
}

export async function deleteCompletedBiddingRecordsInDb(playerIds: string[]): Promise<void> {
  if (playerIds.length === 0) return;
  try {
    await db
      .delete(completedBiddingRecords)
      .where(inArray(completedBiddingRecords.playerId, playerIds));
  } catch (error) {
    throw wrapDbError('Failed to delete completed bidding records from database', error);
  }
}

export async function saveAuctionMetaInDb(state: AuctionState): Promise<void> {
  try {
    await db
      .insert(auctionMeta)
      .values({
        id: 1,
        auctionPoolIds: state.auctionPoolIds,
        currentLotIndex: state.currentLotIndex,
        currentPlayerId: state.currentPlayerId,
        lotStatus: state.lotStatus,
        currentBid: state.currentBid,
        highestBidderTeamId: state.highestBidderTeamId,
        raisedHandTeamIds: state.raisedHandTeamIds ?? [],
        bidHistory: state.bidHistory,
        lotDurationSeconds: state.lotDurationSeconds ?? 25,
        unsoldIds: state.unsoldIds,
        activityFeed: state.activityFeed,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: auctionMeta.id,
        set: {
          auctionPoolIds: state.auctionPoolIds,
          currentLotIndex: state.currentLotIndex,
          currentPlayerId: state.currentPlayerId,
          lotStatus: state.lotStatus,
          currentBid: state.currentBid,
          highestBidderTeamId: state.highestBidderTeamId,
          raisedHandTeamIds: state.raisedHandTeamIds ?? [],
          bidHistory: state.bidHistory,
          lotDurationSeconds: state.lotDurationSeconds ?? 25,
          unsoldIds: state.unsoldIds,
          activityFeed: state.activityFeed,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    throw wrapDbError('Failed to save auction metadata in database', error);
  }
}

export async function saveMediaAssetInDb(
  filename: string,
  contentType: string,
  dataBase64: string
): Promise<void> {
  try {
    await db
      .insert(mediaAssets)
      .values({
        filename,
        contentType,
        dataBase64,
      })
      .onConflictDoUpdate({
        target: mediaAssets.filename,
        set: {
          contentType,
          dataBase64,
        },
      });
  } catch (error) {
    throw wrapDbError('Failed to save uploaded media in database', error);
  }
}

export async function getMediaAssetFromDb(
  filename: string
): Promise<{ contentType: string; dataBase64: string } | null> {
  try {
    const rows = await db
      .select({
        contentType: mediaAssets.contentType,
        dataBase64: mediaAssets.dataBase64,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.filename, filename))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('Failed to read uploaded media from database', error);
  }
}
