import { useMemo, useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import type { AuctionState, PlayerRole } from '../shared/types.ts';
import {
  AUCTION_POOL_TARGET,
  TEAM_TOTAL_BUDGET,
  VPL_PLAYER_MAP,
  VPL_TEAM_MAP,
  VPL_TEAMS,
} from '../shared/vplData.ts';
import {
  MAX_SQUAD_QUOTA,
  MIN_SQUAD_QUOTA,
  getMaxSafeBid,
  getReservedPoints,
} from '../lib/auctionMath.ts';

interface SquadsDashboardProps {
  state: AuctionState;
  selectedTeamId: string;
  onSelectTeam: (teamId: string) => void;
  onSwitchToTeamDesk: (teamId: string) => void;
}

type SortKey = 'budget-desc' | 'drafted-desc' | 'name-asc';

export function SquadsDashboard({
  state,
  selectedTeamId,
  onSelectTeam,
  onSwitchToTeamDesk,
}: SquadsDashboardProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('budget-desc');

  const leagueSummary = useMemo(() => {
    let totalRemaining = 0;
    let teamsMeetingMin = 0;
    let totalDrafted = 0;

    for (const team of VPL_TEAMS) {
      const snap = state.teamBudgets[team.id];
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
      totalBudget: VPL_TEAMS.length * TEAM_TOTAL_BUDGET,
      totalDrafted,
      teamsMeetingMin,
      topSale,
    };
  }, [state]);

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = VPL_TEAMS.filter(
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
  }, [search, sortBy, state.teamBudgets]);

  const activeTeam = VPL_TEAM_MAP[selectedTeamId] ?? VPL_TEAMS[0];
  const activeSnap = state.teamBudgets[activeTeam.id];

  const activeRoster = useMemo(() => {
    const ids = activeSnap?.playerIds ?? [];
    return ids
      .map((pid) => {
        const player = VPL_PLAYER_MAP[pid];
        const sale = state.soldRecords[pid];
        if (!player) return null;
        return {
          player,
          price: sale?.price ?? player.basePoints,
          lotNumber: sale?.lotNumber ?? null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [activeSnap?.playerIds, state.soldRecords]);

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

  const draftedCount = activeSnap?.playerIds.length ?? 0;
  const quotaPct = Math.min(100, Math.round((draftedCount / MIN_SQUAD_QUOTA) * 100));
  const budgetRemainingPct = Math.round(
    ((activeSnap?.remainingBudget ?? TEAM_TOTAL_BUDGET) / TEAM_TOTAL_BUDGET) * 100
  );
  const avgSpend =
    draftedCount > 0 ? Math.round((activeSnap?.spentBudget ?? 0) / draftedCount) : 0;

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
            of {leagueSummary.totalBudget.toLocaleString()} PTS across 20 teams
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Auction Draft Progress</div>
          <div className="mt-1 font-display text-2xl font-bold text-amber-400 tabular-nums">
            {leagueSummary.totalDrafted} / {AUCTION_POOL_TARGET}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Players drafted from 115-player pool
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Minimum Quota Completed</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-400 tabular-nums">
            {leagueSummary.teamsMeetingMin} / 20 Teams
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Target {MIN_SQUAD_QUOTA} min · {MAX_SQUAD_QUOTA} max auction slots
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Highest Signing</div>
          {leagueSummary.topSale ? (
            <>
              <div className="mt-1 truncate font-display text-xl font-bold text-white">
                {VPL_PLAYER_MAP[leagueSummary.topSale.playerId]?.name}
              </div>
              <div className="mt-1 text-xs text-slate-400 tabular-nums">
                <span className="font-mono font-semibold text-amber-400">
                  {leagueSummary.topSale.price} PTS
                </span>{' '}
                · {VPL_TEAM_MAP[leagueSummary.topSale.teamId]?.shortCode}
              </div>
            </>
          ) : (
            <>
              <div className="mt-1 font-display text-xl font-bold text-slate-500">No sales yet</div>
              <div className="mt-1 text-xs text-slate-500">Base point starts at 20 PTS</div>
            </>
          )}
        </div>
      </section>

      {/* Master-Detail 20-Team Squad Management Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 Cols: 20 Franchises Standings & Purse Table */}
        <section className="rounded-xl border border-slate-800 bg-[#111827] lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                20 Franchises — Budget &amp; Quota Tracker
              </h2>
              <p className="text-xs text-slate-400">
                Select any franchise to inspect their drafted squad and role balance.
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
                  const remaining = snap?.remainingBudget ?? TEAM_TOTAL_BUDGET;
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
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[11px] font-bold text-white"
                            style={{ backgroundColor: team.primaryColor }}
                          >
                            {team.shortCode}
                          </span>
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
                            style={{ width: `${(remaining / TEAM_TOTAL_BUDGET) * 100}%` }}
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

        {/* Right 5 Cols: Selected Franchise Detailed Squad Sheet */}
        <section className="rounded-xl border border-slate-800 bg-[#111827] lg:col-span-5">
          <div className="border-b border-slate-800 p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white"
                  style={{ backgroundColor: activeTeam.primaryColor }}
                >
                  {activeTeam.shortCode}
                </span>
                <div>
                  <h2 className="font-display text-xl font-bold text-white">{activeTeam.name}</h2>
                  <p className="text-xs text-slate-400">
                    Zone: {activeTeam.zone} · Owner: {activeTeam.ownerName}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSwitchToTeamDesk(activeTeam.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Bid as Team
              </button>
            </div>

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
                  {activeSnap?.remainingBudget ?? TEAM_TOTAL_BUDGET} / {TEAM_TOTAL_BUDGET} PTS
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-amber-500 transition-all"
                    style={{ width: `${budgetRemainingPct}%` }}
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

            {/* Role Composition Breakdown */}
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
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-200">
                Drafted Players ({activeRoster.length})
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                Max {MAX_SQUAD_QUOTA} auction slots
              </span>
            </div>

            {activeRoster.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-[#0B1120] p-8 text-center">
                <p className="text-sm font-medium text-slate-300">No players drafted yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  {activeTeam.name} holds all {TEAM_TOTAL_BUDGET} PTS and needs at least{' '}
                  {MIN_SQUAD_QUOTA} players from the 115-player auction pool.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {activeRoster.map(({ player, price }) => (
                  <div
                    key={player.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-100">
                        {player.name}
                      </div>
                      <div className="text-xs text-slate-400">
                        {player.role} · {player.tier} ·{' '}
                        {player.role === 'Bowler'
                          ? `${player.stats.wickets} wkts (${player.stats.economy} econ)`
                          : `${player.stats.runs} runs (${player.stats.strikeRate} SR)`}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-mono text-sm font-bold text-amber-400">
                        {price} PTS
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Index {player.stats.scoutingIndex}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
