import { useEffect, useMemo, useState } from 'react';
import { Clock, Gavel, Hand, LogOut, Search, Users } from 'lucide-react';
import type { AuctionState, PlayerRole } from '../shared/types.ts';
import { PLAYER_BASE_POINTS, TEAM_TOTAL_BUDGET } from '../shared/vplData.ts';
import { buildTeamMap, getPlayersList, getPlayersMap, getTeamsList } from '../shared/stateHelpers.ts';
import {
  INITIAL_LOT_CLOCK_SECONDS,
  MAX_SQUAD_QUOTA,
  MIN_SQUAD_QUOTA,
  VPL_CREST_IMAGE,
  formatAuctionClock,
  getPlayerPortrait,
} from '../lib/auctionMath.ts';
import type { ConnectionStatus } from '../hooks/useAuctionSocket.ts';
import { LiveRaisedHandsStrip, TeamCrestObject } from './LiveRaisedHandsStrip.tsx';
import { LotStatusStamp } from './LotStatusStamp.tsx';

interface ViewerDashboardProps {
  state: AuctionState | null;
  viewerUsername: string;
  connectionStatus: ConnectionStatus;
  clockOffsetMs: number;
  onLogout: () => void;
}

type ViewerTab = 'live' | 'sold' | 'unsold' | 'teams';
type PlayerStatusFilter = 'all' | 'pool' | 'sold' | 'unsold';

export function ViewerDashboard({
  state,
  viewerUsername,
  connectionStatus,
  clockOffsetMs,
  onLogout,
}: ViewerDashboardProps) {
  const [activeTab, setActiveTab] = useState<ViewerTab>('live');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<'All' | PlayerRole>('All');
  const [statusFilter, setStatusFilter] = useState<PlayerStatusFilter>('all');
  const [soldSearch, setSoldSearch] = useState('');
  const [soldTeamFilter, setSoldTeamFilter] = useState<string>('all');
  const [soldRoleFilter, setSoldRoleFilter] = useState<'All' | PlayerRole>('All');
  const [unsoldSearch, setUnsoldSearch] = useState('');
  const [unsoldTeamFilter, setUnsoldTeamFilter] = useState<string>('all');
  const [unsoldRoleFilter, setUnsoldRoleFilter] = useState<'All' | PlayerRole>('All');
  const [selectedSquadTeamId, setSelectedSquadTeamId] = useState<string>('t01');
  const [crestFailed, setCrestFailed] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const teams = useMemo(() => getTeamsList(state), [state]);
  const teamMap = useMemo(() => buildTeamMap(state), [state]);
  const playersMap = useMemo(() => getPlayersMap(state), [state]);
  const allPlayers = useMemo(() => getPlayersList(state), [state]);

  const currentPlayer = state?.currentPlayerId ? playersMap[state.currentPlayerId] : null;
  const homeTeam = currentPlayer ? teamMap[currentPlayer.homeTeamId] : null;
  const leadingTeam = state?.highestBidderTeamId ? teamMap[state.highestBidderTeamId] : null;
  const minBasePoints = Math.max(
    PLAYER_BASE_POINTS,
    currentPlayer?.basePoints ?? PLAYER_BASE_POINTS
  );

  useEffect(() => {
    setImgFailed(false);
  }, [state?.currentPlayerId, currentPlayer?.photoUrl]);

  const remainingSeconds = useMemo(() => {
    if (!state) return 0;
    if (state.lotStatus === 'paused') return state.remainingSecondsOnPause ?? 0;
    if (state.lotStatus !== 'live' || state.lotEndsAt === null) return 0;
    return Math.max(0, Math.ceil((state.lotEndsAt - (nowMs + clockOffsetMs)) / 1000));
  }, [state, nowMs, clockOffsetMs]);

  const totalClockSeconds = Math.max(
    INITIAL_LOT_CLOCK_SECONDS,
    state?.lotDurationSeconds ?? INITIAL_LOT_CLOCK_SECONDS
  );

  const clockProgressPct = useMemo(() => {
    if (!state) return 0;
    if (state.lotStatus === 'paused') {
      return Math.min(100, ((state.remainingSecondsOnPause ?? 0) / totalClockSeconds) * 100);
    }
    if (state.lotStatus !== 'live' || state.lotEndsAt === null) return 0;
    const ms = Math.max(0, state.lotEndsAt - (nowMs + clockOffsetMs));
    return Math.min(100, (ms / (totalClockSeconds * 1000)) * 100);
  }, [state, totalClockSeconds, nowMs, clockOffsetMs]);

  const poolSet = useMemo(
    () => new Set(state?.auctionPoolIds ?? []),
    [state?.auctionPoolIds]
  );

  const filteredPlayers = useMemo(() => {
    if (!state) return [];
    const q = search.trim().toLowerCase();
    return allPlayers.filter((player) => {
      if (teamFilter !== 'all' && player.homeTeamId !== teamFilter) return false;
      if (roleFilter !== 'All' && player.role !== roleFilter) return false;
      if (statusFilter === 'pool' && !poolSet.has(player.id)) return false;
      if (statusFilter === 'sold' && !state.soldRecords[player.id]) return false;
      if (statusFilter === 'unsold' && !state.unsoldIds.includes(player.id)) return false;
      if (q) {
        const home = teamMap[player.homeTeamId]?.name.toLowerCase() ?? '';
        const serial = (player.serialNumber ?? '').toLowerCase();
        return (
          player.name.toLowerCase().includes(q) ||
          player.role.toLowerCase().includes(q) ||
          home.includes(q) ||
          serial.includes(q)
        );
      }
      return true;
    });
  }, [state, allPlayers, teamFilter, roleFilter, statusFilter, search, poolSet, teamMap]);

  const soldCount = state ? Object.keys(state.soldRecords).length : 0;
  const unsoldCount = state ? state.unsoldIds.length : 0;

  const soldEntries = useMemo(() => {
    if (!state) return [];
    const q = soldSearch.trim().toLowerCase();
    return Object.values(state.soldRecords)
      .sort((a, b) => b.timestamp - a.timestamp || b.lotNumber - a.lotNumber)
      .map((sale) => {
        const player = playersMap[sale.playerId];
        if (!player) return null;
        const draftedTeam = teamMap[sale.teamId] ?? null;
        const homeTeam = teamMap[player.homeTeamId] ?? null;
        const completed = state.completedRecords?.[sale.playerId] ?? null;
        return { sale, player, draftedTeam, homeTeam, completed };
      })
      .filter((entry): entry is NonNullable<typeof entry> => {
        if (!entry) return false;
        if (soldTeamFilter !== 'all' && entry.sale.teamId !== soldTeamFilter) return false;
        if (soldRoleFilter !== 'All' && entry.player.role !== soldRoleFilter) return false;
        if (q) {
          const homeName = entry.homeTeam?.name.toLowerCase() ?? '';
          const draftedName = entry.draftedTeam?.name.toLowerCase() ?? '';
          const draftedCode = entry.draftedTeam?.shortCode.toLowerCase() ?? '';
          const serial = (entry.player.serialNumber ?? '').toLowerCase();
          return (
            entry.player.name.toLowerCase().includes(q) ||
            entry.player.role.toLowerCase().includes(q) ||
            homeName.includes(q) ||
            draftedName.includes(q) ||
            draftedCode.includes(q) ||
            serial.includes(q)
          );
        }
        return true;
      });
  }, [state, playersMap, teamMap, soldSearch, soldTeamFilter, soldRoleFilter]);

  const unsoldEntries = useMemo(() => {
    if (!state) return [];
    const q = unsoldSearch.trim().toLowerCase();
    const seen = new Set<string>();
    return state.unsoldIds
      .filter((pid) => {
        if (seen.has(pid) || state.soldRecords[pid]) return false;
        seen.add(pid);
        return true;
      })
      .map((pid) => {
        const player = playersMap[pid];
        if (!player) return null;
        const homeTeam = teamMap[player.homeTeamId] ?? null;
        const completed = state.completedRecords?.[pid] ?? null;
        return { player, homeTeam, completed };
      })
      .filter((entry): entry is NonNullable<typeof entry> => {
        if (!entry) return false;
        if (unsoldTeamFilter !== 'all' && entry.player.homeTeamId !== unsoldTeamFilter) return false;
        if (unsoldRoleFilter !== 'All' && entry.player.role !== unsoldRoleFilter) return false;
        if (q) {
          const homeName = entry.homeTeam?.name.toLowerCase() ?? '';
          const serial = (entry.player.serialNumber ?? '').toLowerCase();
          return (
            entry.player.name.toLowerCase().includes(q) ||
            entry.player.role.toLowerCase().includes(q) ||
            homeName.includes(q) ||
            serial.includes(q)
          );
        }
        return true;
      });
  }, [state, playersMap, teamMap, unsoldSearch, unsoldTeamFilter, unsoldRoleFilter]);

  const totalSoldPoints = useMemo(
    () => soldEntries.reduce((sum, entry) => sum + entry.sale.price, 0),
    [soldEntries]
  );

  const activeSquadTeam = teamMap[selectedSquadTeamId] ?? teams[0];
  const activeSquadSnap = state && activeSquadTeam ? state.teamBudgets[activeSquadTeam.id] : null;
  const activeSquadRoster = useMemo(() => {
    if (!state || !activeSquadSnap) return [];
    return activeSquadSnap.playerIds
      .map((pid) => {
        const player = playersMap[pid];
        const sale = state.soldRecords[pid];
        if (!player) return null;
        return { player, price: sale?.price ?? player.basePoints };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [state, activeSquadSnap, playersMap]);

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      {/* Three-Zone Single-Row Viewer Header */}
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0B1120]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-6 py-3.5">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className="flex items-center gap-3 text-left whitespace-nowrap shrink-0"
          >
            {!crestFailed ? (
              <img
                src={VPL_CREST_IMAGE}
                alt="VPL Crest"
                referrerPolicy="no-referrer"
                onError={() => setCrestFailed(true)}
                className="h-8 w-8 rounded-md border border-slate-700 bg-black object-contain"
              />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-amber-500 font-display text-xs font-bold text-slate-950">
                VPL
              </span>
            )}
            <span className="font-display text-lg font-bold tracking-tight text-white">
              Vaniyambadi Premier League
            </span>
          </button>

          {/* Zone 2: Read-Only Viewer Navigation */}
          <nav
            aria-label="Viewer navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveTab('live')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'live'
                  ? 'border-amber-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Live Auction ({allPlayers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sold')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'sold'
                  ? 'border-emerald-500 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Sold Players ({soldCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('unsold')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'unsold'
                  ? 'border-rose-500 text-rose-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Unsold Players ({unsoldCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('teams')}
              className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'teams'
                  ? 'border-amber-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Teams &amp; Squads ({teams.length})
            </button>
          </nav>

          {/* Zone 3: Account & Sign Out */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Users className="h-3.5 w-3.5 text-amber-400" />
              <strong className="text-slate-200">{viewerUsername}</strong>
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-500 hover:text-amber-300 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Mobile Nav */}
        <nav className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-slate-800/80 px-6 py-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className={`py-1 whitespace-nowrap shrink-0 ${
              activeTab === 'live' ? 'text-amber-400 font-semibold' : 'text-slate-400'
            }`}
          >
            Live ({allPlayers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sold')}
            className={`py-1 whitespace-nowrap shrink-0 ${
              activeTab === 'sold' ? 'text-emerald-400 font-semibold' : 'text-slate-400'
            }`}
          >
            Sold ({soldCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('unsold')}
            className={`py-1 whitespace-nowrap shrink-0 ${
              activeTab === 'unsold' ? 'text-rose-400 font-semibold' : 'text-slate-400'
            }`}
          >
            Unsold ({unsoldCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('teams')}
            className={`py-1 whitespace-nowrap shrink-0 ${
              activeTab === 'teams' ? 'text-amber-400 font-semibold' : 'text-slate-400'
            }`}
          >
            Teams ({teams.length})
          </button>
        </nav>
      </header>

      <main className="mx-auto max-w-[1440px] px-6 py-6 space-y-6">
        {!state ? (
          <div className="space-y-6" aria-busy="true">
            <div className="h-72 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
            <div className="h-96 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          </div>
        ) : activeTab === 'live' ? (
          <>
            {/* Live Sync Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4 text-xs text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-2 font-medium text-slate-200">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      connectionStatus === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  {connectionStatus === 'connected' ? 'Live Updates Connected' : 'Reconnecting...'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Lot #{state.currentLotIndex + 1} of {state.auctionPoolIds.length}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Sold {soldCount}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Unsold {unsoldCount}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-amber-300 font-semibold">
                  Current Points: {state.currentBid === 0 ? minBasePoints : state.currentBid} PTS
                </span>
              </div>
              <span className="text-slate-400">Live Spectator View</span>
            </div>

            {/* Live Current Bidding Stage + Bid Trail */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section
                className={`overflow-hidden rounded-xl border bg-[#111827] transition-all duration-300 lg:col-span-8 ${
                  state.lotStatus === 'sold'
                    ? 'border-emerald-500/70 shadow-[0_0_32px_rgba(16,185,129,0.18)]'
                    : state.lotStatus === 'unsold'
                      ? 'animate-vpl-unsold-shake border-rose-500/60 shadow-[0_0_24px_rgba(244,63,94,0.12)]'
                      : 'border-slate-800'
                }`}
              >
                {currentPlayer ? (
                  <>
                    <div className="border-b border-slate-800 bg-slate-900/70 px-6 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                          <span className="font-semibold text-amber-400">
                            Lot #{state.currentLotIndex + 1} of {state.auctionPoolIds.length}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Serial No: {currentPlayer.serialNumber || `#${state.currentLotIndex + 1}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Base {minBasePoints} PTS</span>
                        </div>

                        <div className="flex items-center gap-3">
                          <span
                            className={`text-xs font-semibold ${
                              state.lotStatus === 'sold'
                                ? 'text-emerald-400'
                                : state.lotStatus === 'unsold'
                                  ? 'text-rose-400'
                                  : state.lotStatus === 'live'
                                    ? 'text-amber-400'
                                    : 'text-slate-300'
                            }`}
                          >
                            {state.lotStatus === 'live'
                              ? 'Live Bidding'
                              : state.lotStatus === 'paused'
                                ? 'Clock Paused'
                                : state.lotStatus === 'sold'
                                  ? 'Hammer Sold'
                                  : state.lotStatus === 'unsold'
                                    ? 'Lot Unsold'
                                    : 'Ready on Block'}
                          </span>
                          <div className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0B1120] px-3 py-1 font-mono text-base font-bold tabular-nums text-slate-100">
                            <Clock className="h-4 w-4 text-amber-400" />
                            <span>
                              {state.lotStatus === 'live' || state.lotStatus === 'paused'
                                ? formatAuctionClock(remainingSeconds)
                                : '--'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full transition-all duration-200 ${
                            remainingSeconds <= 4
                              ? 'bg-red-500'
                              : remainingSeconds <= 9
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${clockProgressPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
                      <div className="md:col-span-4">
                        <div
                          className={`relative aspect-square w-full overflow-hidden rounded-xl border bg-slate-900 transition-colors duration-300 ${
                            state.lotStatus === 'sold'
                              ? 'border-emerald-500/80'
                              : state.lotStatus === 'unsold'
                                ? 'border-rose-500/70'
                                : 'border-slate-800'
                          }`}
                        >
                          {!imgFailed ? (
                            <img
                              src={getPlayerPortrait(currentPlayer)}
                              alt={currentPlayer.name}
                              referrerPolicy="no-referrer"
                              onError={() => setImgFailed(true)}
                              className={`h-full w-full object-cover object-top transition-all duration-300 ${
                                state.lotStatus === 'unsold' ? 'grayscale opacity-75' : ''
                              }`}
                            />
                          ) : (
                            <div
                              className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 p-4 text-center transition-all duration-300 ${
                                state.lotStatus === 'unsold' ? 'grayscale opacity-75' : ''
                              }`}
                            >
                              <span className="font-display text-3xl font-bold text-amber-400">
                                {currentPlayer.name
                                  .split(' ')
                                  .map((w) => w[0])
                                  .join('')}
                              </span>
                              <span className="mt-2 text-xs text-slate-400">
                                {currentPlayer.role}
                              </span>
                            </div>
                          )}

                          {(state.lotStatus === 'sold' || state.lotStatus === 'unsold') && (
                            <LotStatusStamp
                              key={`${currentPlayer.id}-${state.lotStatus}`}
                              status={state.lotStatus}
                              teamShortCode={leadingTeam?.shortCode}
                              price={state.currentBid}
                            />
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col justify-between space-y-5 md:col-span-8">
                        <div>
                          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                            {currentPlayer.name}
                          </h1>
                          <p className="mt-1.5 text-sm text-slate-400">
                            {homeTeam?.name ?? currentPlayer.homeTeamId} · {currentPlayer.role}
                          </p>
                        </div>

                        <div className="grid grid-cols-1 gap-x-6 gap-y-4 border-y border-slate-800 py-4 sm:grid-cols-3">
                          <div>
                            <div className="text-xs text-slate-400">Serial Number</div>
                            <div className="mt-0.5 font-mono text-sm font-semibold text-amber-400 tabular-nums">
                              {currentPlayer.serialNumber || `#${state.currentLotIndex + 1}`}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-slate-400">Home Team Name</div>
                            <div className="mt-0.5 text-sm font-semibold text-slate-100">
                              {homeTeam?.name ?? currentPlayer.homeTeamId}
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-slate-400">Playing Role</div>
                            <div className="mt-0.5 text-sm font-semibold text-slate-100">
                              {currentPlayer.role}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1120] px-4 py-3.5">
                          <div>
                            <div className="text-xs text-slate-400">
                              {state.lotStatus === 'sold'
                                ? 'Final Hammer Price'
                                : state.currentBid === 0
                                  ? 'Opening Base Point'
                                  : 'Current Highest Bid'}
                            </div>
                            <div className="mt-0.5 font-display text-3xl font-bold text-amber-400 tabular-nums">
                              {state.currentBid === 0
                                ? `${minBasePoints} PTS`
                                : `${state.currentBid} PTS`}
                            </div>
                          </div>

                          {leadingTeam ? (
                            <div className="flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2">
                              {leadingTeam.logoUrl ? (
                                <img
                                  src={leadingTeam.logoUrl}
                                  alt={leadingTeam.shortCode}
                                  referrerPolicy="no-referrer"
                                  className="h-8 w-8 rounded-md border border-slate-700 object-cover"
                                />
                              ) : (
                                <span
                                  className="flex h-8 w-8 items-center justify-center rounded-md text-xs font-bold text-white"
                                  style={{ backgroundColor: leadingTeam.primaryColor }}
                                >
                                  {leadingTeam.shortCode}
                                </span>
                              )}
                              <div>
                                <div className="text-xs text-slate-400">
                                  {state.lotStatus === 'sold' ? 'Sold To' : 'Leading Franchise'}
                                </div>
                                <div className="text-sm font-semibold text-white">
                                  {leadingTeam.name}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="text-sm text-slate-400">
                              {state.lotStatus === 'unsold'
                                ? 'No bids placed'
                                : `Awaiting opening ${minBasePoints} PTS bid`}
                            </div>
                          )}
                        </div>

                        <LiveRaisedHandsStrip
                          teams={teams}
                          raisedHandTeamIds={state.raisedHandTeamIds}
                          highestBidderTeamId={state.highestBidderTeamId}
                          currentBid={state.currentBid}
                          lotStatus={state.lotStatus}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="p-10 text-center">
                    <Gavel className="mx-auto h-10 w-10 text-emerald-400" />
                    <h2 className="mt-3 font-display text-2xl font-bold text-white">
                      Auction Round Complete
                    </h2>
                    <p className="mt-1 text-sm text-slate-400">
                      {soldCount} players drafted across {teams.length} franchises.
                    </p>
                  </div>
                )}
              </section>

              {/* Current Lot Live Bid Trail + Activity */}
              <aside className="rounded-xl border border-slate-800 bg-[#111827] p-5 lg:col-span-4 flex flex-col justify-between space-y-5">
                <div>
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <h2 className="text-sm font-semibold text-slate-100">Current Bidding Trail</h2>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {state.bidHistory.length} bids
                    </span>
                  </div>
                  {state.bidHistory.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">
                      No bids placed yet on this lot.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-800/80 max-h-52 overflow-y-auto">
                      {state.bidHistory
                        .slice()
                        .reverse()
                        .map((b, idx) => {
                          const t = teamMap[b.teamId];
                          return (
                            <li
                              key={b.id}
                              className="flex items-center justify-between py-2.5 text-sm"
                            >
                              <div className="flex items-center gap-2.5">
                                <span
                                  className="flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold text-white"
                                  style={{ backgroundColor: t?.primaryColor ?? '#334155' }}
                                >
                                  {t?.shortCode ?? b.teamId}
                                </span>
                                <span
                                  className={
                                    idx === 0 ? 'font-semibold text-white' : 'text-slate-300'
                                  }
                                >
                                  {t?.name}
                                </span>
                              </div>
                              <span className="font-mono font-semibold text-amber-400 tabular-nums">
                                {b.amount} PTS
                              </span>
                            </li>
                          );
                        })}
                    </ul>
                  )}
                </div>

                <div className="border-t border-slate-800 pt-4">
                  <div className="mb-2 text-xs font-semibold text-slate-300">Live Updates Feed</div>
                  <ul className="divide-y divide-slate-800/70 max-h-40 overflow-y-auto">
                    {state.activityFeed.slice(0, 8).map((item) => (
                      <li key={item.id} className="py-2 text-xs text-slate-300">
                        <span
                          className={
                            item.type === 'sold'
                              ? 'font-medium text-emerald-400'
                              : item.type === 'bid'
                                ? 'text-slate-200'
                                : 'text-slate-400'
                          }
                        >
                          {item.message}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </aside>
            </div>

            {/* All Franchises Live Remaining & Current Points Board */}
            <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    All Franchises — Remaining &amp; Current Points ({teams.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Live purse balances and spent points update instantly after every bid and sale.
                    Tap any team to view its squad.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('teams')}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500 hover:text-amber-300 whitespace-nowrap shrink-0"
                >
                  Open Full Standings
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {teams.map((team) => {
                  const snap = state.teamBudgets[team.id];
                  const total = team.totalBudget || TEAM_TOTAL_BUDGET;
                  const remaining = snap?.remainingBudget ?? total;
                  const spent = snap?.spentBudget ?? Math.max(0, total - remaining);
                  const count = snap?.playerIds.length ?? 0;
                  const isLeading =
                    state.highestBidderTeamId === team.id &&
                    (state.lotStatus === 'live' ||
                      state.lotStatus === 'paused' ||
                      state.lotStatus === 'sold');
                  const remainingPct = Math.max(0, Math.min(100, (remaining / total) * 100));

                  return (
                    <button
                      key={team.id}
                      type="button"
                      onClick={() => {
                        setSelectedSquadTeamId(team.id);
                        setActiveTab('teams');
                      }}
                      className={`group rounded-lg border p-3 text-left transition-colors ${
                        isLeading
                          ? 'border-amber-500/80 bg-amber-500/10'
                          : 'border-slate-800 bg-[#0B1120] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <TeamCrestObject team={team} size="xs" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-slate-100">
                            {team.name}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {team.shortCode} · {count}/{MIN_SQUAD_QUOTA} min
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-baseline justify-between gap-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-slate-500">
                            Remaining
                          </div>
                          <div className="font-mono text-base font-bold text-amber-400 tabular-nums">
                            {remaining} PTS
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] uppercase tracking-wide text-slate-500">
                            {isLeading && state.lotStatus !== 'sold' ? 'Current Bid' : 'Spent'}
                          </div>
                          <div
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              isLeading && state.lotStatus !== 'sold'
                                ? 'text-emerald-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {isLeading && state.lotStatus !== 'sold'
                              ? `${state.currentBid} PTS`
                              : `${spent} / ${total}`}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full transition-all duration-300 ${
                            remainingPct <= 20
                              ? 'bg-rose-500'
                              : remainingPct <= 45
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${remainingPct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Live Auction Players Table */}
            <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    Live Auction Players Table ({filteredPlayers.length})
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    All players and auction outcomes update automatically in real time.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search player, serial, team..."
                      className="w-52 rounded-lg border border-slate-700 bg-[#0B1120] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as PlayerStatusFilter)}
                    aria-label="Filter by auction status"
                    className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="all">All Players</option>
                    <option value="pool">In Auction Pool</option>
                    <option value="sold">Sold / Drafted</option>
                    <option value="unsold">Unsold</option>
                  </select>

                  <select
                    value={teamFilter}
                    onChange={(e) => setTeamFilter(e.target.value)}
                    aria-label="Filter by home team"
                    className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="all">All {teams.length} Teams</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.shortCode} · {t.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value as 'All' | PlayerRole)}
                    aria-label="Filter by playing role"
                    className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="All">All Roles</option>
                    <option value="Batsman">Batsman</option>
                    <option value="Bowler">Bowler</option>
                    <option value="All-Rounder">All-Rounder</option>
                    <option value="Wicket-Keeper">Wicket-Keeper</option>
                  </select>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs text-slate-400">
                      <th className="px-3 py-3 font-medium">Serial No.</th>
                      <th className="px-3 py-3 font-medium">Player Name</th>
                      <th className="px-3 py-3 font-medium">Home Team Name</th>
                      <th className="px-3 py-3 font-medium">Playing Role</th>
                      <th className="px-3 py-3 font-medium">Auction Status</th>
                      <th className="px-3 py-3 font-medium">Bidding Details</th>
                      <th className="px-3 py-3 font-medium">Drafted Team</th>
                      <th className="px-3 py-3 text-right font-medium">Points</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredPlayers.map((player, idx) => {
                      const homeTeam = teamMap[player.homeTeamId];
                      const sale = state.soldRecords[player.id];
                      const completed = state.completedRecords?.[player.id];
                      const draftedTeam = sale ? teamMap[sale.teamId] : null;
                      const isOnBlock = state.currentPlayerId === player.id;
                      const isUnsold = state.unsoldIds.includes(player.id);
                      const inPool = poolSet.has(player.id);

                      return (
                        <tr
                          key={player.id}
                          className={isOnBlock ? 'bg-amber-500/10' : 'hover:bg-slate-900/50'}
                        >
                          <td className="px-3 py-2.5 font-mono text-xs font-semibold text-amber-400 tabular-nums">
                            {player.serialNumber || `#${idx + 1}`}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2.5">
                              <img
                                src={getPlayerPortrait(player)}
                                alt={player.name}
                                referrerPolicy="no-referrer"
                                className="h-8 w-8 rounded-md border border-slate-800 object-cover object-top"
                              />
                              <span className="font-medium text-slate-100">{player.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-300">
                            {homeTeam ? `${homeTeam.shortCode} · ${homeTeam.name}` : player.homeTeamId}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-300">{player.role}</td>
                          <td className="px-3 py-2.5 text-xs font-medium">
                            {isOnBlock && state.lotStatus === 'live' ? (
                              <span className="text-amber-400">Live Bidding Now</span>
                            ) : isOnBlock && state.lotStatus === 'paused' ? (
                              <span className="text-amber-300">Paused on Block</span>
                            ) : sale ? (
                              <span className="text-emerald-400">Sold</span>
                            ) : isUnsold ? (
                              <span className="text-rose-400">Unsold</span>
                            ) : isOnBlock ? (
                              <span className="text-sky-300">Ready on Block</span>
                            ) : inPool ? (
                              <span className="text-sky-400">Upcoming Lot</span>
                            ) : (
                              <span className="text-slate-500">Registered</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-400 tabular-nums">
                            {completed ? (
                              <span>
                                {completed.bidCount} {completed.bidCount === 1 ? 'bid' : 'bids'}
                                {completed.openingBid > 0 ? ` · Open ${completed.openingBid}` : ''}
                              </span>
                            ) : isOnBlock ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {(state.raisedHandTeamIds ?? []).length > 0 ? (
                                  <>
                                    {(state.raisedHandTeamIds ?? []).map((tid) => {
                                      const t = teamMap[tid];
                                      if (!t) return null;
                                      const isLeader = state.highestBidderTeamId === tid;
                                      return (
                                        <span
                                          key={tid}
                                          title={`${t.name} raising hand`}
                                          className={`animate-vpl-paddle-lift inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                                            isLeader
                                              ? 'border-amber-500/80 bg-amber-500/15 text-amber-300'
                                              : 'border-slate-700 bg-slate-900 text-slate-200'
                                          }`}
                                        >
                                          <TeamCrestObject team={t} size="xs" />
                                          <span>{t.shortCode}</span>
                                          <Hand className="h-3 w-3 animate-vpl-hand-wave text-amber-400" />
                                        </span>
                                      );
                                    })}
                                  </>
                                ) : state.bidHistory.length > 0 ? (
                                  <span className="text-amber-300">
                                    {state.bidHistory.length} live{' '}
                                    {state.bidHistory.length === 1 ? 'bid' : 'bids'}
                                  </span>
                                ) : (
                                  'On the block'
                                )}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-200">
                            {draftedTeam ? `${draftedTeam.shortCode} · ${draftedTeam.name}` : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold text-amber-400 tabular-nums">
                            {sale ? `${sale.price} PTS` : `${Math.max(PLAYER_BASE_POINTS, player.basePoints)} PTS`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {filteredPlayers.length === 0 && (
                  <div className="py-10 text-center text-sm text-slate-400">
                    No players match your current filters.
                  </div>
                )}
              </div>
            </section>
          </>
        ) : activeTab === 'sold' ? (
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  Sold Players List ({soldEntries.length})
                </h1>
                <p className="mt-1 text-xs text-slate-400 tabular-nums">
                  All drafted players across {teams.length} franchises · Total Spend:{' '}
                  <strong className="text-emerald-400">{totalSoldPoints} PTS</strong>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={soldSearch}
                    onChange={(e) => setSoldSearch(e.target.value)}
                    placeholder="Search player, serial, team..."
                    className="w-56 rounded-lg border border-slate-700 bg-[#0B1120] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <select
                  value={soldTeamFilter}
                  onChange={(e) => setSoldTeamFilter(e.target.value)}
                  aria-label="Filter sold players by drafted franchise"
                  className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="all">All Drafted Franchises</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.shortCode} · {t.name}
                    </option>
                  ))}
                </select>

                <select
                  value={soldRoleFilter}
                  onChange={(e) => setSoldRoleFilter(e.target.value as 'All' | PlayerRole)}
                  aria-label="Filter sold players by role"
                  className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="All">All Roles</option>
                  <option value="Batsman">Batsman</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-Rounder">All-Rounder</option>
                  <option value="Wicket-Keeper">Wicket-Keeper</option>
                </select>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="px-3 py-3 font-medium">Serial No.</th>
                    <th className="px-3 py-3 font-medium">Player Name</th>
                    <th className="px-3 py-3 font-medium">Home Team</th>
                    <th className="px-3 py-3 font-medium">Role</th>
                    <th className="px-3 py-3 font-medium">Sold To Franchise</th>
                    <th className="px-3 py-3 font-medium">Bid Details</th>
                    <th className="px-3 py-3 text-right font-medium">Final Sold Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {soldEntries.map(({ sale, player, draftedTeam, homeTeam, completed }, idx) => (
                    <tr key={player.id} className="hover:bg-slate-900/50">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-amber-400 tabular-nums">
                        {player.serialNumber || `#${sale.lotNumber || idx + 1}`}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={getPlayerPortrait(player)}
                            alt={player.name}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-md border border-slate-800 object-cover object-top"
                          />
                          <span className="font-medium text-slate-100">{player.name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-300">
                        {homeTeam ? `${homeTeam.shortCode} · ${homeTeam.name}` : player.homeTeamId}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-300">{player.role}</td>
                      <td className="px-3 py-2.5">
                        {draftedTeam ? (
                          <div className="flex items-center gap-2">
                            <TeamCrestObject team={draftedTeam} size="xs" />
                            <span className="text-xs font-medium text-slate-100">
                              {draftedTeam.name}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">{sale.teamId}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-400 tabular-nums">
                        {completed ? (
                          <span>
                            {completed.bidCount} {completed.bidCount === 1 ? 'bid' : 'bids'}
                            {completed.openingBid > 0 ? ` · Open ${completed.openingBid} PTS` : ''}
                          </span>
                        ) : (
                          'Hammer Sold'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-sm font-bold text-emerald-400 tabular-nums">
                        {sale.price} PTS
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {soldEntries.length === 0 && (
                <div className="py-12 text-center text-sm text-slate-400">
                  {soldCount === 0
                    ? 'No players have been sold yet. Drafted players will appear here live.'
                    : 'No sold players match your current filters.'}
                </div>
              )}
            </div>
          </section>
        ) : activeTab === 'unsold' ? (
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  Unsold Players List ({unsoldEntries.length})
                </h1>
                <p className="mt-1 text-xs text-slate-400">
                  All players passed unsold during the live auction rounds.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={unsoldSearch}
                    onChange={(e) => setUnsoldSearch(e.target.value)}
                    placeholder="Search player, serial, team..."
                    className="w-56 rounded-lg border border-slate-700 bg-[#0B1120] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <select
                  value={unsoldTeamFilter}
                  onChange={(e) => setUnsoldTeamFilter(e.target.value)}
                  aria-label="Filter unsold players by home team"
                  className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value="all">All {teams.length} Teams</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.shortCode} · {t.name}
                    </option>
                  ))}
                </select>

                <select
                  value={unsoldRoleFilter}
                  onChange={(e) => setUnsoldRoleFilter(e.target.value as 'All' | PlayerRole)}
                  aria-label="Filter unsold players by role"
                  className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-xs text-slate-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value="All">All Roles</option>
                  <option value="Batsman">Batsman</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-Rounder">All-Rounder</option>
                  <option value="Wicket-Keeper">Wicket-Keeper</option>
                </select>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="px-3 py-3 font-medium">Serial No.</th>
                    <th className="px-3 py-3 font-medium">Player Name</th>
                    <th className="px-3 py-3 font-medium">Home Team</th>
                    <th className="px-3 py-3 font-medium">Role</th>
                    <th className="px-3 py-3 font-medium">Bid Attempts</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 text-right font-medium">Base Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {unsoldEntries.map(({ player, homeTeam, completed }, idx) => (
                    <tr key={player.id} className="hover:bg-slate-900/50">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-amber-400 tabular-nums">
                        {player.serialNumber || `#${completed?.lotNumber || idx + 1}`}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={getPlayerPortrait(player)}
                            alt={player.name}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-md border border-slate-800 object-cover object-top"
                          />
                          <span className="font-medium text-slate-100">{player.name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-300">
                        {homeTeam ? `${homeTeam.shortCode} · ${homeTeam.name}` : player.homeTeamId}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-300">{player.role}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-400 tabular-nums">
                        {completed && completed.bidCount > 0
                          ? `${completed.bidCount} ${completed.bidCount === 1 ? 'bid' : 'bids'}`
                          : 'No bids'}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-medium text-rose-400">Unsold</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold text-amber-400 tabular-nums">
                        {Math.max(PLAYER_BASE_POINTS, player.basePoints)} PTS
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {unsoldEntries.length === 0 && (
                <div className="py-12 text-center text-sm text-slate-400">
                  {unsoldCount === 0
                    ? 'No players are currently unsold.'
                    : 'No unsold players match your current filters.'}
                </div>
              )}
            </div>
          </section>
        ) : (
          /* Read-Only 20 Franchise Standings & Drafted Squads */
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-slate-800 bg-[#111827] lg:col-span-7">
              <div className="border-b border-slate-800 p-4">
                <h2 className="text-base font-semibold text-white">
                  {teams.length} Franchises — Live Purse &amp; Squad Standings
                </h2>
                <p className="text-xs text-slate-400">
                  Select a franchise to view its drafted players.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs text-slate-400">
                      <th className="px-4 py-3 font-medium">Franchise</th>
                      <th className="px-3 py-3 text-right font-medium">Remaining PTS</th>
                      <th className="px-3 py-3 text-right font-medium">Spent PTS</th>
                      <th className="px-3 py-3 text-right font-medium">Total Purse</th>
                      <th className="px-3 py-3 text-right font-medium">Drafted</th>
                      <th className="px-4 py-3 text-right font-medium">Quota Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {teams.map((team) => {
                      const snap = state.teamBudgets[team.id];
                      const count = snap?.playerIds.length ?? 0;
                      const total = team.totalBudget || TEAM_TOTAL_BUDGET;
                      const remaining = snap?.remainingBudget ?? total;
                      const spent = snap?.spentBudget ?? Math.max(0, total - remaining);
                      const isSelected = activeSquadTeam?.id === team.id;
                      const isLeading =
                        state.highestBidderTeamId === team.id &&
                        (state.lotStatus === 'live' || state.lotStatus === 'paused');
                      const isFull = count >= MAX_SQUAD_QUOTA;
                      const quotaMet = count >= MIN_SQUAD_QUOTA;

                      return (
                        <tr
                          key={team.id}
                          onClick={() => setSelectedSquadTeamId(team.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-amber-500/10'
                              : isLeading
                                ? 'bg-emerald-500/5 hover:bg-emerald-500/10'
                                : 'hover:bg-slate-900/60'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              {team.logoUrl ? (
                                <img
                                  src={team.logoUrl}
                                  alt={team.shortCode}
                                  referrerPolicy="no-referrer"
                                  className="h-7 w-7 rounded object-cover border border-slate-700"
                                />
                              ) : (
                                <span
                                  className="flex h-7 w-7 items-center justify-center rounded text-[11px] font-bold text-white"
                                  style={{ backgroundColor: team.primaryColor }}
                                >
                                  {team.shortCode}
                                </span>
                              )}
                              <div>
                                <div className="font-medium text-slate-100">{team.name}</div>
                                <div className="text-xs text-slate-500">
                                  {team.shortCode}
                                  {isLeading ? ` · Live bid ${state.currentBid} PTS` : ` · ${team.zone}`}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold text-amber-400 tabular-nums">
                            {remaining} PTS
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-slate-200 tabular-nums">
                            {spent} PTS
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-slate-400 tabular-nums">
                            {total} PTS
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-slate-200 tabular-nums">
                            {count} / {MIN_SQUAD_QUOTA} min
                          </td>
                          <td className="px-4 py-3 text-right text-xs">
                            <span
                              className={
                                isFull
                                  ? 'font-medium text-sky-400'
                                  : quotaMet
                                    ? 'font-medium text-emerald-400'
                                    : 'text-slate-400'
                              }
                            >
                              {isFull
                                ? 'Squad Full'
                                : quotaMet
                                  ? 'Quota Met'
                                  : `Need ${MIN_SQUAD_QUOTA - count} more`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 lg:col-span-5">
              {activeSquadTeam && (
                <>
                  <div className="border-b border-slate-800 pb-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <TeamCrestObject team={activeSquadTeam} size="md" />
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-lg font-bold text-white">
                          {activeSquadTeam.name}
                        </h3>
                        <p className="text-xs text-slate-400 tabular-nums">
                          {activeSquadTeam.shortCode} · Drafted: {activeSquadRoster.length} /{' '}
                          {MIN_SQUAD_QUOTA} min (max {MAX_SQUAD_QUOTA})
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wide text-slate-500">
                          Remaining
                        </div>
                        <div className="font-mono text-sm font-bold text-amber-400 tabular-nums">
                          {activeSquadSnap?.remainingBudget ??
                            activeSquadTeam.totalBudget ??
                            TEAM_TOTAL_BUDGET}{' '}
                          PTS
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wide text-slate-500">
                          Spent
                        </div>
                        <div className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                          {activeSquadSnap?.spentBudget ?? 0} PTS
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#0B1120] px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wide text-slate-500">
                          Total Purse
                        </div>
                        <div className="font-mono text-sm font-semibold text-slate-300 tabular-nums">
                          {activeSquadTeam.totalBudget ?? TEAM_TOTAL_BUDGET} PTS
                        </div>
                      </div>
                    </div>

                    {state.highestBidderTeamId === activeSquadTeam.id &&
                      (state.lotStatus === 'live' || state.lotStatus === 'paused') && (
                        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 tabular-nums">
                          Currently leading active lot at <strong>{state.currentBid} PTS</strong>
                        </div>
                      )}
                  </div>

                  <div className="mt-4">
                    {activeSquadRoster.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-800 bg-[#0B1120] p-8 text-center text-xs text-slate-400">
                        No players drafted yet by {activeSquadTeam.name}.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-800/80">
                        {activeSquadRoster.map(({ player, price }) => (
                          <div
                            key={player.id}
                            className="flex items-center justify-between gap-3 py-3"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <img
                                src={getPlayerPortrait(player)}
                                alt={player.name}
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 rounded-md border border-slate-800 object-cover object-top"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-slate-100">
                                  {player.name}
                                </div>
                                <div className="text-xs text-slate-400">{player.role}</div>
                              </div>
                            </div>
                            <span className="font-mono text-sm font-bold text-amber-400 tabular-nums">
                              {price} PTS
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
