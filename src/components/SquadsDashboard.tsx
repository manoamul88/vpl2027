import { useEffect, useMemo, useState } from 'react';
import { FolderSync, Pencil, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import type { AuctionState, PlayerRole, VplPlayer, VplTeam } from '../shared/types.ts';
import {
  AUCTION_POOL_TARGET,
  BID_INCREMENT_POINTS,
  PLAYER_BASE_POINTS,
  TEAM_TOTAL_BUDGET,
} from '../shared/vplData.ts';
import {
  buildTeamMap,
  getPlayersList,
  getPlayersMap,
  getTeamsList,
} from '../shared/stateHelpers.ts';
import {
  MAX_SQUAD_QUOTA,
  MIN_SQUAD_QUOTA,
  getMaxSafeBid,
  getPlayerPortrait,
  getReservedPoints,
} from '../lib/auctionMath.ts';
import { authFetch } from '../lib/authSession.ts';
import type { DeskMode } from './DeskModal.tsx';

interface SquadsDashboardProps {
  state: AuctionState;
  deskMode: DeskMode;
  selectedTeamId: string;
  onSelectTeam: (teamId: string) => void;
  onSwitchToTeamDesk: (teamId: string) => void;
  onEditTeam: (team: VplTeam) => void;
  onEditPlayer: (player: VplPlayer) => void;
  onAddPlayerToTeam: (teamId: string) => void;
  onOpenExcelImport: (teamId: string) => void;
  onOpenGoogleSheets: (teamId: string) => void;
}

type SortKey = 'budget-desc' | 'drafted-desc' | 'name-asc';

export function SquadsDashboard({
  state,
  deskMode,
  selectedTeamId,
  onSelectTeam,
  onSwitchToTeamDesk,
  onEditTeam,
  onEditPlayer,
  onAddPlayerToTeam,
  onOpenExcelImport,
  onOpenGoogleSheets,
}: SquadsDashboardProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('budget-desc');
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignPlayerId, setAssignPlayerId] = useState('');
  const [assignPrice, setAssignPrice] = useState(PLAYER_BASE_POINTS);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [busyPlayerId, setBusyPlayerId] = useState<string | null>(null);

  // Bulk squad release & club roster clear
  const [selectedRosterIds, setSelectedRosterIds] = useState<Set<string>>(new Set());
  const [confirmClearClub, setConfirmClearClub] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const isAdmin = deskMode.kind === 'auctioneer';
  const teams = useMemo(() => getTeamsList(state), [state]);
  const teamMap = useMemo(() => buildTeamMap(state), [state]);
  const playersMap = useMemo(() => getPlayersMap(state), [state]);
  const playersList = useMemo(() => getPlayersList(state), [state]);

  const leagueSummary = useMemo(() => {
    let totalRemaining = 0;
    let totalBudget = 0;
    let teamsMeetingMin = 0;
    let totalDrafted = 0;

    for (const team of teams) {
      const snap = state.teamBudgets[team.id];
      totalBudget += team.totalBudget;
      if (!snap) continue;
      totalRemaining += snap.remainingBudget;
      totalDrafted += snap.playerIds.length;
      if (snap.playerIds.length >= MIN_SQUAD_QUOTA) {
        teamsMeetingMin++;
      }
    }

    const soldList = Object.values(state.soldRecords);
    const topSale = soldList.reduce<{ playerId: string; teamId: string; price: number } | null>(
      (best, curr) => (!best || curr.price > best.price ? curr : best),
      null
    );

    return {
      totalRemaining,
      totalBudget,
      totalDrafted,
      teamsMeetingMin,
      topSale,
    };
  }, [state, teams]);

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = teams.filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.shortCode.toLowerCase().includes(q) ||
        t.zone.toLowerCase().includes(q)
    );

    return list.slice().sort((a, b) => {
      const snapA = state.teamBudgets[a.id];
      const snapB = state.teamBudgets[b.id];
      if (sortBy === 'budget-desc') {
        return (snapB?.remainingBudget ?? 0) - (snapA?.remainingBudget ?? 0);
      }
      if (sortBy === 'drafted-desc') {
        return (snapB?.playerIds.length ?? 0) - (snapA?.playerIds.length ?? 0);
      }
      return a.name.localeCompare(b.name);
    });
  }, [teams, search, sortBy, state.teamBudgets]);

  const activeTeam = teamMap[selectedTeamId] ?? teams[0];
  const activeSnap = state.teamBudgets[activeTeam.id];

  const activeRoster = useMemo(() => {
    const ids = activeSnap?.playerIds ?? [];
    return ids
      .map((pid) => {
        const player = playersMap[pid];
        const sale = state.soldRecords[pid];
        if (!player) return null;
        return {
          player,
          price: sale?.price ?? player.basePoints,
          lotNumber: sale?.lotNumber ?? null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [activeSnap?.playerIds, playersMap, state.soldRecords]);

  useEffect(() => {
    setSelectedRosterIds(new Set());
    setConfirmClearClub(false);
  }, [activeTeam.id]);

  useEffect(() => {
    setSelectedRosterIds((prev) => {
      if (prev.size === 0) return prev;
      const liveIds = new Set(activeRoster.map((r) => r.player.id));
      const next = new Set<string>();
      for (const id of prev) {
        if (liveIds.has(id)) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [activeRoster]);

  const undraftedAvailable = useMemo(() => {
    return playersList
      .filter((p) => !state.soldRecords[p.id])
      .sort((a, b) => {
        if (a.homeTeamId === activeTeam.id && b.homeTeamId !== activeTeam.id) return -1;
        if (b.homeTeamId === activeTeam.id && a.homeTeamId !== activeTeam.id) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [playersList, state.soldRecords, activeTeam.id]);

  const roleCounts = useMemo(() => {
    const counts: Record<PlayerRole, number> = {
      Batsman: 0,
      Bowler: 0,
      'All-Rounder': 0,
      'Wicket-Keeper': 0,
    };
    for (const item of activeRoster) {
      counts[item.player.role]++;
    }
    return counts;
  }, [activeRoster]);

  const clubPlayerCount = useMemo(
    () => playersList.filter((p) => p.homeTeamId === activeTeam.id).length,
    [playersList, activeTeam.id]
  );

  const draftedCount = activeSnap?.playerIds.length ?? 0;
  const quotaPct = Math.min(100, Math.round((draftedCount / MIN_SQUAD_QUOTA) * 100));
  const teamBudgetCap = activeTeam.totalBudget || TEAM_TOTAL_BUDGET;
  const budgetRemainingPct = Math.round(
    ((activeSnap?.remainingBudget ?? teamBudgetCap) / teamBudgetCap) * 100
  );
  const avgSpend =
    draftedCount > 0 ? Math.round((activeSnap?.spentBudget ?? 0) / draftedCount) : 0;

  async function handleAssignSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!assignPlayerId) return;
    setAssignError(null);
    try {
      const resp = await authFetch('/api/admin/squad/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamId: activeTeam.id,
          playerId: assignPlayerId,
          price: assignPrice,
        }),
      });
      const res = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(res.error || 'Could not assign player.');
      setAssignOpen(false);
      setAssignPlayerId('');
      setAssignPrice(PLAYER_BASE_POINTS);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Assignment failed.');
    }
  }

  async function handleReleasePlayer(playerId: string) {
    setBusyPlayerId(playerId);
    try {
      await authFetch('/api/admin/squad/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId }),
      });
    } finally {
      setBusyPlayerId(null);
    }
  }

  async function handleBulkRelease(releaseAll = false) {
    setBulkBusy(true);
    try {
      await authFetch('/api/admin/squad/bulk-release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamId: activeTeam.id,
          playerIds: releaseAll ? [] : Array.from(selectedRosterIds),
        }),
      });
      setSelectedRosterIds(new Set());
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleClearTeamClubPlayers() {
    setBulkBusy(true);
    try {
      await authFetch('/api/admin/players/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'team', teamId: activeTeam.id }),
      });
      setConfirmClearClub(false);
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* League-Wide KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">League Purse Remaining</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-100 tabular-nums">
            {leagueSummary.totalRemaining.toLocaleString()} PTS
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            of {leagueSummary.totalBudget.toLocaleString()} PTS across {teams.length} teams
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Auction Draft Progress</div>
          <div className="mt-1 font-display text-2xl font-bold text-amber-400 tabular-nums">
            {leagueSummary.totalDrafted} / {state.auctionPoolIds.length || AUCTION_POOL_TARGET}
          </div>
          <div className="mt-1 text-xs text-slate-500">Players drafted from shortlist</div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Minimum Quota Completed</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-400 tabular-nums">
            {leagueSummary.teamsMeetingMin} / {teams.length} Teams
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Target {MIN_SQUAD_QUOTA} min · {MAX_SQUAD_QUOTA} max auction slots
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Highest Signing</div>
          {leagueSummary.topSale && playersMap[leagueSummary.topSale.playerId] ? (
            <>
              <div className="mt-1 truncate font-display text-xl font-bold text-white">
                {playersMap[leagueSummary.topSale.playerId].name}
              </div>
              <div className="mt-1 text-xs text-slate-400 tabular-nums">
                <span className="font-mono font-semibold text-amber-400">
                  {leagueSummary.topSale.price} PTS
                </span>{' '}
                · {teamMap[leagueSummary.topSale.teamId]?.shortCode}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1 font-display text-xl font-bold text-slate-500">No sales yet</div>
              <div className="mt-1 text-xs text-slate-500">
                Base point starts at {PLAYER_BASE_POINTS} PTS
              </div>
            </>
          )}
        </div>
      </section>

      {/* Master-Detail 20-Team Squad Management Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 Cols */}
        <section className="rounded-xl border border-slate-800 bg-[#111827] lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                {teams.length} Franchises — Budget &amp; Quota Tracker
              </h2>
              <p className="text-xs text-slate-400">
                Select any franchise to add, edit, upload, or bulk-remove players.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter team or zone..."
                  className="w-44 rounded-lg border border-slate-700 bg-[#0B1120] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Sort teams"
                className="rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
              >
                <option value="budget-desc">Sort: Highest Purse</option>
                <option value="drafted-desc">Sort: Most Drafted</option>
                <option value="name-asc">Sort: Team Name</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-4 py-3 font-medium">Franchise</th>
                  <th className="px-3 py-3 text-right font-medium">Remaining Purse</th>
                  <th className="px-3 py-3 text-right font-medium">Quota Progress</th>
                  <th className="px-3 py-3 text-right font-medium">Max Bid</th>
                  <th className="px-4 py-3 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredTeams.map((team) => {
                  const snap = state.teamBudgets[team.id];
                  const count = snap?.playerIds.length ?? 0;
                  const remaining = snap?.remainingBudget ?? team.totalBudget;
                  const maxSafe = getMaxSafeBid(snap);
                  const isSelected = team.id === activeTeam.id;
                  const quotaMet = count >= MIN_SQUAD_QUOTA;
                  const isFull = count >= MAX_SQUAD_QUOTA;

                  return (
                    <tr
                      key={team.id}
                      onClick={() => onSelectTeam(team.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-amber-500/10' : 'hover:bg-slate-900/60'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {team.logoUrl ? (
                            <img
                              src={team.logoUrl}
                              alt={team.shortCode}
                              referrerPolicy="no-referrer"
                              className="h-7 w-7 shrink-0 rounded object-cover border border-slate-700"
                            />
                          ) : (
                            <span
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[11px] font-bold text-white"
                              style={{ backgroundColor: team.primaryColor }}
                            >
                              {team.shortCode}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-100">{team.name}</div>
                            <div className="text-xs text-slate-500">{team.zone}</div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="font-mono font-semibold text-amber-400">
                          {remaining} PTS
                        </div>
                        <div className="ml-auto mt-1 h-1 w-20 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full bg-amber-500"
                            style={{
                              width: `${Math.min(100, (remaining / (team.totalBudget || TEAM_TOTAL_BUDGET)) * 100)}%`,
                            }}
                          />
                        </div>
                      </td>

                      <td className="px-3 py-3 text-right font-mono text-xs text-slate-200 tabular-nums">
                        {count} / {MIN_SQUAD_QUOTA} min
                        <span className="block text-[11px] text-slate-500">
                          max {MAX_SQUAD_QUOTA}
                        </span>
                      </td>

                      <td className="px-3 py-3 text-right font-mono text-xs font-medium text-slate-200 tabular-nums">
                        {maxSafe} PTS
                      </td>

                      <td className="px-4 py-3 text-right text-xs whitespace-nowrap">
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

        {/* Right 5 Cols */}
        <section className="rounded-xl border border-slate-800 bg-[#111827] lg:col-span-5">
          <div className="border-b border-slate-800 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {activeTeam.logoUrl ? (
                  <img
                    src={activeTeam.logoUrl}
                    alt={activeTeam.shortCode}
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 shrink-0 rounded-lg border border-slate-700 object-cover"
                  />
                ) : (
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white"
                    style={{ backgroundColor: activeTeam.primaryColor }}
                  >
                    {activeTeam.shortCode}
                  </span>
                )}
                <div>
                  <h2 className="font-display text-xl font-bold text-white">{activeTeam.name}</h2>
                  <p className="text-xs text-slate-400">
                    Zone: {activeTeam.zone} · Owner: {activeTeam.ownerName} · {clubPlayerCount}{' '}
                    club players
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => onEditTeam(activeTeam)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 whitespace-nowrap shrink-0"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Team / Logo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSwitchToTeamDesk(activeTeam.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Bid as Team
                </button>
              </div>
            </div>

            {isAdmin && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onAddPlayerToTeam(activeTeam.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Player
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExcelImport(activeTeam.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500 hover:text-emerald-300"
                >
                  Upload Excel Roster
                </button>
                <button
                  type="button"
                  onClick={() => onOpenGoogleSheets(activeTeam.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500 hover:text-sky-300"
                >
                  <FolderSync className="h-3.5 w-3.5" />
                  Google Sheets Sync
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignError(null);
                    setAssignOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300"
                >
                  Assign to Squad
                </button>
                {clubPlayerCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearClub((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear Club List ({clubPlayerCount})
                  </button>
                )}
              </div>
            )}

            {confirmClearClub && isAdmin && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
                <span>
                  Remove all {clubPlayerCount} registered players from {activeTeam.name}?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClearClub(false)}
                    className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleClearTeamClubPlayers}
                    className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    {bulkBusy ? 'Clearing...' : 'Confirm Clear'}
                  </button>
                </div>
              </div>
            )}

            {assignOpen && isAdmin && (
              <form
                onSubmit={handleAssignSubmit}
                className="mt-4 space-y-3 rounded-lg border border-amber-500/30 bg-[#0B1120] p-3.5"
              >
                <div className="text-xs font-semibold text-amber-300">
                  Direct Admin Squad Assignment ({activeTeam.shortCode})
                </div>
                {assignError && <div className="text-xs text-red-400">{assignError}</div>}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    required
                    value={assignPlayerId}
                    onChange={(e) => setAssignPlayerId(e.target.value)}
                    className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-white sm:col-span-2"
                  >
                    <option value="">Choose undrafted player...</option>
                    {undraftedAvailable.slice(0, 150).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.role} · {teamMap[p.homeTeamId]?.shortCode})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={PLAYER_BASE_POINTS}
                    step={BID_INCREMENT_POINTS}
                    value={assignPrice}
                    onChange={(e) => setAssignPrice(Number(e.target.value))}
                    className="rounded-md border border-slate-700 bg-[#111827] px-2.5 py-1.5 font-mono text-xs text-white"
                    placeholder="PTS"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignOpen(false)}
                    className="rounded px-2.5 py-1 text-xs text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Confirm Draft
                  </button>
                </div>
              </form>
            )}

            {/* Purse & Quota Bars */}
            <div className="mt-5 grid grid-cols-2 gap-4 rounded-lg border border-slate-800 bg-[#0B1120] p-4">
              <div>
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-slate-400">Remaining Budget</span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {budgetRemainingPct}%
                  </span>
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-amber-400 tabular-nums">
                  {activeSnap?.remainingBudget ?? teamBudgetCap} / {teamBudgetCap} PTS
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-amber-500 transition-all"
                    style={{ width: `${Math.min(100, budgetRemainingPct)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-slate-400">Draft Quota Progress</span>
                  <span className="font-mono text-slate-400 tabular-nums">{quotaPct}%</span>
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-emerald-400 tabular-nums">
                  {draftedCount} / {MIN_SQUAD_QUOTA} min
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 text-xs tabular-nums">
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/40 px-3 py-2">
                <div className="text-slate-400">Spent Purse</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-100">
                  {activeSnap?.spentBudget ?? 0} PTS
                </div>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/40 px-3 py-2">
                <div className="text-slate-400">Quota Reserve</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-100">
                  {getReservedPoints(activeSnap)} PTS
                </div>
              </div>
              <div className="rounded-lg border border-slate-800/80 bg-slate-900/40 px-3 py-2">
                <div className="text-slate-400">Avg / Player</div>
                <div className="mt-0.5 font-mono font-semibold text-slate-100">
                  {avgSpend > 0 ? `${avgSpend} PTS` : '—'}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs text-slate-400 tabular-nums">
              <span>
                Batsmen: <strong className="text-slate-200">{roleCounts.Batsman}</strong>
              </span>
              <span>
                Bowlers: <strong className="text-slate-200">{roleCounts.Bowler}</strong>
              </span>
              <span>
                All-Rounders: <strong className="text-slate-200">{roleCounts['All-Rounder']}</strong>
              </span>
              <span>
                Keepers: <strong className="text-slate-200">{roleCounts['Wicket-Keeper']}</strong>
              </span>
            </div>
          </div>

          {/* Drafted Squad Roster Table */}
          <div className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-200">
                Drafted Players ({activeRoster.length})
              </h3>
              {isAdmin && activeRoster.length > 0 ? (
                <div className="flex items-center gap-2">
                  {selectedRosterIds.size > 0 && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkRelease(false)}
                      className="rounded border border-red-500/40 bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/25"
                    >
                      Release Selected ({selectedRosterIds.size})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => handleBulkRelease(true)}
                    className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-red-500 hover:text-red-300"
                  >
                    Release All
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-500 tabular-nums">
                  Max {MAX_SQUAD_QUOTA} auction slots
                </span>
              )}
            </div>

            {activeRoster.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-[#0B1120] p-8 text-center">
                <p className="text-sm font-medium text-slate-300">No players drafted yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  {activeTeam.name} holds all {teamBudgetCap} PTS and needs at least{' '}
                  {MIN_SQUAD_QUOTA} players from the auction pool.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {activeRoster.map(({ player, price }) => {
                  const checked = selectedRosterIds.has(player.id);
                  return (
                    <div
                      key={player.id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {isAdmin && (
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedRosterIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(player.id)) next.delete(player.id);
                                else next.add(player.id);
                                return next;
                              })
                            }
                            aria-label={`Select ${player.name}`}
                            className="h-4 w-4 shrink-0 rounded border-slate-600 bg-slate-900 accent-amber-500"
                          />
                        )}
                        <img
                          src={getPlayerPortrait(player)}
                          alt={player.name}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded-md border border-slate-800 object-cover object-top"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-100">
                            {player.name}
                          </div>
                          <div className="text-xs text-slate-400">
                            {player.role} · {player.battingStyle} · {player.tier}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right tabular-nums">
                          <div className="font-mono text-sm font-bold text-amber-400">
                            {price} PTS
                          </div>
                          <div className="text-[11px] text-slate-500">Age {player.age}</div>
                        </div>

                        {isAdmin && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditPlayer(player)}
                              className="rounded border border-slate-700 p-1.5 text-slate-300 hover:border-amber-500 hover:text-amber-300"
                              title="Edit player & photo"
                              aria-label={`Edit ${player.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busyPlayerId === player.id}
                              onClick={() => handleReleasePlayer(player.id)}
                              className="rounded border border-slate-700 p-1.5 text-slate-300 hover:border-red-500 hover:text-red-400 disabled:opacity-40"
                              title="Release from squad (refunds PTS)"
                              aria-label={`Release ${player.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
