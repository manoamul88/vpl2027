import { useMemo, useState } from 'react';
import { ArrowLeftRight, Search } from 'lucide-react';
import type { AuctionState, ClientWsMessage, PlayerRole } from '../shared/types.ts';
import {
  PLAYERS_PER_TEAM_REGISTRY,
  VPL_PLAYER_MAP,
  VPL_PLAYERS,
  VPL_TEAM_MAP,
  VPL_TEAMS,
} from '../shared/vplData.ts';

interface RegistryViewProps {
  state: AuctionState;
  onSend: (msg: ClientWsMessage) => void;
}

export function RegistryView({ state, onSend }: RegistryViewProps) {
  const [selectedTeamId, setSelectedTeamId] = useState<string>(VPL_TEAMS[0].id);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | PlayerRole>('All');
  const [swapCandidateId, setSwapCandidateId] = useState<string | null>(null);

  const poolSet = useMemo(() => new Set(state.auctionPoolIds), [state.auctionPoolIds]);

  const swappablePoolPlayers = useMemo(() => {
    return state.auctionPoolIds
      .filter((pid) => !state.soldRecords[pid] && state.currentPlayerId !== pid)
      .map((pid) => VPL_PLAYER_MAP[pid])
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [state.auctionPoolIds, state.soldRecords, state.currentPlayerId]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return VPL_PLAYERS.filter((p) => {
      if (selectedTeamId !== 'all' && p.homeTeamId !== selectedTeamId) return false;
      if (roleFilter !== 'All' && p.role !== roleFilter) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q) ||
          p.tier.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [selectedTeamId, roleFilter, search]);

  const selectedTeam = selectedTeamId === 'all' ? null : VPL_TEAM_MAP[selectedTeamId];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              League Player Registry ({VPL_PLAYERS.length} Players Across 20 Teams)
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Every VPL team registers {PLAYERS_PER_TEAM_REGISTRY} players (&gt;30 per team).
              Exactly {state.auctionPoolIds.length} players are shortlisted for the live auction.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search any of 640 players..."
                className="w-56 rounded-lg border border-slate-700 bg-[#0B1120] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'All' | PlayerRole)}
              aria-label="Filter registry by role"
              className="rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-slate-200 focus:border-amber-500 focus:outline-none"
            >
              <option value="All">All Roles</option>
              <option value="Batsman">Batsman</option>
              <option value="Bowler">Bowler</option>
              <option value="All-Rounder">All-Rounder</option>
              <option value="Wicket-Keeper">Wicket-Keeper</option>
            </select>
          </div>
        </div>

        {/* 20-Team Feeder Selector */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTeamId('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedTeamId === 'all'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-900'
            }`}
          >
            All 20 Teams (640)
          </button>
          {VPL_TEAMS.map((team) => {
            const shortlistedFromTeam = VPL_PLAYERS.filter(
              (p) => p.homeTeamId === team.id && poolSet.has(p.id)
            ).length;
            return (
              <button
                key={team.id}
                type="button"
                onClick={() => setSelectedTeamId(team.id)}
                className={`rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                  selectedTeamId === team.id
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-900'
                }`}
                title={`${team.name} — 32 registered players (${shortlistedFromTeam} in 115-player auction)`}
              >
                {team.shortCode} ({shortlistedFromTeam}/32)
              </button>
            );
          })}
        </div>

        {selectedTeam && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0B1120] px-4 py-2.5 text-xs text-slate-300">
            <span>
              Viewing <strong className="text-white">{selectedTeam.name}</strong> ·{' '}
              {PLAYERS_PER_TEAM_REGISTRY} registered players in club squad
            </span>
            <span className="tabular-nums text-amber-400">
              {
                VPL_PLAYERS.filter((p) => p.homeTeamId === selectedTeam.id && poolSet.has(p.id))
                  .length
              }{' '}
              selected in 115-player Auction Shortlist
            </span>
          </div>
        )}

        {/* Swap Picker Banner when user clicks "Add to 115 Pool" */}
        {swapCandidateId && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
            <div className="text-sm text-amber-100">
              Select a pending player from the 115-player shortlist to replace with{' '}
              <strong>{VPL_PLAYER_MAP[swapCandidateId]?.name}</strong> (keeps shortlist at exactly
              115 players):
            </div>
            <div className="flex items-center gap-2">
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    onSend({
                      type: 'pool:swapPlayer',
                      addPlayerId: swapCandidateId,
                      removePlayerId: e.target.value,
                    });
                    setSwapCandidateId(null);
                  }
                }}
                aria-label="Select shortlisted player to replace"
                className="rounded-lg border border-amber-500/50 bg-[#0B1120] px-3 py-1.5 text-xs text-slate-100 focus:outline-none"
              >
                <option value="" disabled>
                  Choose pending shortlisted player...
                </option>
                {swappablePoolPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role} · {VPL_TEAM_MAP[p.homeTeamId]?.shortCode})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setSwapCandidateId(null)}
                className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Registry Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="px-3 py-3 font-medium">Player</th>
                <th className="px-3 py-3 font-medium">Club Team</th>
                <th className="px-3 py-3 font-medium">Role &amp; Style</th>
                <th className="px-3 py-3 text-right font-medium">Matches</th>
                <th className="px-3 py-3 text-right font-medium">Runs</th>
                <th className="px-3 py-3 text-right font-medium">Wickets</th>
                <th className="px-3 py-3 text-right font-medium">Index</th>
                <th className="px-3 py-3 text-right font-medium">Auction Eligibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredPlayers.slice(0, 120).map((player) => {
                const homeTeam = VPL_TEAM_MAP[player.homeTeamId];
                const inShortlist = poolSet.has(player.id);
                const sale = state.soldRecords[player.id];
                return (
                  <tr key={player.id} className="hover:bg-slate-900/50">
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-100">{player.name}</div>
                      <div className="text-xs text-slate-500">
                        {player.tier} · Age {player.age}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-300">
                      {homeTeam?.shortCode} · {homeTeam?.name}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-400">
                      {player.role} · {player.battingStyle}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-300 tabular-nums">
                      {player.stats.matches}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-200 tabular-nums">
                      {player.stats.runs}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-200 tabular-nums">
                      {player.stats.wickets}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold text-amber-400 tabular-nums">
                      {player.stats.scoutingIndex}
                    </td>
                    <td className="px-3 py-2.5 text-right text-xs">
                      {sale ? (
                        <span className="font-medium text-emerald-400">
                          Drafted ({VPL_TEAM_MAP[sale.teamId]?.shortCode} · {sale.price} PTS)
                        </span>
                      ) : inShortlist ? (
                        <span className="font-medium text-amber-400">In 115 Auction Pool</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSwapCandidateId(player.id)}
                          disabled={swappablePoolPlayers.length === 0}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-500 hover:text-amber-300 disabled:opacity-40 whitespace-nowrap"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          Swap Into 115 Pool
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filteredPlayers.length > 120 && (
            <div className="border-t border-slate-800 py-3 text-center text-xs text-slate-500">
              Showing first 120 of {filteredPlayers.length} matching players. Select a specific team
              above to inspect its full 32-player roster.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
