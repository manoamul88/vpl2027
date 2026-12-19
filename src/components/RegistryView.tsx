import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  FileSpreadsheet,
  FolderSync,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AuctionState,
  ClientWsMessage,
  PlayerRole,
  VplPlayer,
  VplTeam,
} from '../shared/types.ts';
import { buildTeamMap, getPlayersList, getPlayersMap, getTeamsList } from '../shared/stateHelpers.ts';
import { PLAYER_BASE_POINTS } from '../shared/vplData.ts';
import { getPlayerPortrait } from '../lib/auctionMath.ts';
import { authFetch } from '../lib/authSession.ts';
import type { DeskMode } from './DeskModal.tsx';

interface RegistryViewProps {
  state: AuctionState;
  deskMode: DeskMode;
  onSend: (msg: ClientWsMessage) => void;
  onAddPlayer: (teamId: string) => void;
  onEditPlayer: (player: VplPlayer) => void;
  onEditTeam: (team: VplTeam) => void;
  onOpenExcelImport: (teamId: string) => void;
  onOpenGoogleSheets: (teamId: string) => void;
}

export function RegistryView({
  state,
  deskMode,
  onSend,
  onAddPlayer,
  onEditPlayer,
  onEditTeam,
  onOpenExcelImport,
  onOpenGoogleSheets,
}: RegistryViewProps) {
  const [selectedTeamId, setSelectedTeamId] = useState<string>('t01');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | PlayerRole>('All');
  const [swapCandidateId, setSwapCandidateId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  // Bulk selection & bulk clear state
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<Set<string>>(new Set());
  const [confirmBulkAction, setConfirmBulkAction] = useState<'selected' | 'team' | 'all' | null>(
    null
  );
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const isAdmin = deskMode.kind === 'auctioneer';
  const teams = useMemo(() => getTeamsList(state), [state]);
  const teamMap = useMemo(() => buildTeamMap(state), [state]);
  const playersMap = useMemo(() => getPlayersMap(state), [state]);
  const allPlayers = useMemo(() => getPlayersList(state), [state]);
  const poolSet = useMemo(() => new Set(state.auctionPoolIds), [state.auctionPoolIds]);

  const swappablePoolPlayers = useMemo(() => {
    return state.auctionPoolIds
      .filter((pid) => !state.soldRecords[pid] && state.currentPlayerId !== pid)
      .map((pid) => playersMap[pid])
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [state.auctionPoolIds, state.soldRecords, state.currentPlayerId, playersMap]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPlayers.filter((p) => {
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
  }, [allPlayers, selectedTeamId, roleFilter, search]);

  // Clear stale selections and invalid team filter when players/teams update in real time
  useEffect(() => {
    setSelectedPlayerIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const id of prev) {
        if (playersMap[id]) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [playersMap]);

  useEffect(() => {
    if (selectedTeamId !== 'all' && !teamMap[selectedTeamId]) {
      setSelectedTeamId('all');
    }
  }, [selectedTeamId, teamMap]);

  const visiblePlayers = filteredPlayers.slice(0, 200);
  const allFilteredSelected =
    filteredPlayers.length > 0 && filteredPlayers.every((p) => selectedPlayerIds.has(p.id));

  const selectedTeam = selectedTeamId === 'all' ? null : teamMap[selectedTeamId] ?? null;

  function togglePlayerSelection(playerId: string) {
    setSelectedPlayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  }

  function toggleSelectAllFiltered() {
    if (allFilteredSelected) {
      setSelectedPlayerIds((prev) => {
        const next = new Set(prev);
        for (const p of filteredPlayers) next.delete(p.id);
        return next;
      });
    } else {
      setSelectedPlayerIds((prev) => {
        const next = new Set(prev);
        for (const p of filteredPlayers) next.add(p.id);
        return next;
      });
    }
  }

  async function handleDeletePlayer(playerId: string) {
    setRemovingId(playerId);
    setBulkError(null);
    try {
      const resp = await authFetch(`/api/admin/players/${encodeURIComponent(playerId)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        const d = (await resp.json()) as { error?: string };
        setBulkError(d.error || 'Could not remove player.');
      }
      setConfirmRemoveId(null);
    } finally {
      setRemovingId(null);
    }
  }

  async function handleExecuteBulkDelete(action: 'selected' | 'team' | 'all') {
    setBulkBusy(true);
    setBulkError(null);
    try {
      const body =
        action === 'selected'
          ? { mode: 'ids', playerIds: Array.from(selectedPlayerIds) }
          : action === 'team'
            ? { mode: 'team', teamId: selectedTeamId }
            : { mode: 'all' };

      const resp = await authFetch('/api/admin/players/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const res = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        throw new Error(res.error || 'Bulk delete failed.');
      }
      setSelectedPlayerIds(new Set());
      setConfirmBulkAction(null);
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Bulk delete failed.');
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              League Player Registry ({allPlayers.length} Players Across {teams.length} Teams)
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Add, edit, upload Excel lists or photos, and remove single or bulk players across any
              of the {teams.length} teams.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onAddPlayer(selectedTeamId === 'all' ? teams[0]?.id ?? 't01' : selectedTeamId)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Player
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenExcelImport(
                      selectedTeamId === 'all' ? teams[0]?.id ?? 't01' : selectedTeamId
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Upload Excel / CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenGoogleSheets(
                      selectedTeamId === 'all' ? teams[0]?.id ?? 't01' : selectedTeamId
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 whitespace-nowrap shrink-0"
                >
                  <FolderSync className="h-3.5 w-3.5" />
                  Google Sheets Sync
                </button>
              </>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search players..."
                className="w-44 rounded-lg border border-slate-700 bg-[#0B1120] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'All' | PlayerRole)}
              aria-label="Filter registry by role"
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

        {bulkError && (
          <div className="mt-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
            {bulkError}
          </div>
        )}

        {/* 20-Team Feeder Selector */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedTeamId('all');
              setConfirmBulkAction(null);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedTeamId === 'all'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-900'
            }`}
          >
            All {teams.length} Teams ({allPlayers.length})
          </button>
          {teams.map((team) => {
            const teamPlayers = allPlayers.filter((p) => p.homeTeamId === team.id);
            const shortlistedFromTeam = teamPlayers.filter((p) => poolSet.has(p.id)).length;
            return (
              <button
                key={team.id}
                type="button"
                onClick={() => {
                  setSelectedTeamId(team.id);
                  setConfirmBulkAction(null);
                }}
                className={`rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                  selectedTeamId === team.id
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-900'
                }`}
                title={`${team.name} — ${teamPlayers.length} registered players (${shortlistedFromTeam} in auction)`}
              >
                {team.shortCode} ({shortlistedFromTeam}/{teamPlayers.length})
              </button>
            );
          })}
        </div>

        {/* Team Info + Bulk Management Toolbar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0B1120] px-4 py-3 text-xs text-slate-300">
          {selectedTeam ? (
            <div className="flex items-center gap-3">
              {selectedTeam.logoUrl ? (
                <img
                  src={selectedTeam.logoUrl}
                  alt={selectedTeam.shortCode}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded object-cover border border-slate-700"
                />
              ) : (
                <span
                  className="flex h-7 w-7 items-center justify-center rounded text-[11px] font-bold text-white"
                  style={{ backgroundColor: selectedTeam.primaryColor }}
                >
                  {selectedTeam.shortCode}
                </span>
              )}
              <span>
                <strong className="text-white">{selectedTeam.name}</strong> ·{' '}
                {allPlayers.filter((p) => p.homeTeamId === selectedTeam.id).length} registered
                players · Owner: {selectedTeam.ownerName}
              </span>
            </div>
          ) : (
            <span>
              Viewing <strong className="text-white">All {teams.length} Teams</strong> ·{' '}
              {filteredPlayers.length} matching player(s)
            </span>
          )}

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              {selectedPlayerIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmBulkAction('selected')}
                  className="inline-flex items-center gap-1.5 rounded border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Selected ({selectedPlayerIds.size})
                </button>
              )}

              {selectedTeam ? (
                <>
                  <button
                    type="button"
                    onClick={() => onEditTeam(selectedTeam)}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 hover:border-amber-500 hover:text-amber-300"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit Team / Photo
                  </button>
                  {allPlayers.some((p) => p.homeTeamId === selectedTeam.id) && (
                    <button
                      type="button"
                      onClick={() => setConfirmBulkAction('team')}
                      className="inline-flex items-center gap-1.5 rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear {selectedTeam.shortCode} Players
                    </button>
                  )}
                </>
              ) : (
                allPlayers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmBulkAction('all')}
                    className="inline-flex items-center gap-1.5 rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear All Registry Players
                  </button>
                )
              )}
            </div>
          )}
        </div>

        {/* Inline Bulk Removal Confirmation Banner */}
        {confirmBulkAction && isAdmin && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3">
            <div className="text-xs text-red-200">
              {confirmBulkAction === 'selected' && (
                <>
                  Remove <strong>{selectedPlayerIds.size} selected player(s)</strong> from their
                  teams, auction shortlist, and any drafted squads?
                </>
              )}
              {confirmBulkAction === 'team' && selectedTeam && (
                <>
                  Remove{' '}
                  <strong>
                    all {allPlayers.filter((p) => p.homeTeamId === selectedTeam.id).length} player(s)
                  </strong>{' '}
                  registered under <strong>{selectedTeam.name}</strong>?
                </>
              )}
              {confirmBulkAction === 'all' && (
                <>
                  Remove <strong>all {allPlayers.length} player(s)</strong> across all {teams.length}{' '}
                  teams so you can upload a fresh player list?
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmBulkAction(null)}
                disabled={bulkBusy}
                className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => handleExecuteBulkDelete(confirmBulkAction)}
                className="rounded-md bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {bulkBusy ? 'Removing...' : 'Confirm Bulk Remove'}
              </button>
            </div>
          </div>
        )}

        {/* Swap Picker Banner */}
        {swapCandidateId && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
            <div className="text-sm text-amber-100">
              Select a pending player from the shortlist to replace with{' '}
              <strong>{playersMap[swapCandidateId]?.name}</strong>:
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
                    {p.name} ({p.role} · {teamMap[p.homeTeamId]?.shortCode})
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
                {isAdmin && (
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label="Select all filtered players"
                      className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-amber-500"
                    />
                  </th>
                )}
                <th className="px-3 py-3 font-medium">Serial No.</th>
                <th className="px-3 py-3 font-medium">Player Name</th>
                <th className="px-3 py-3 font-medium">Home Team Name</th>
                <th className="px-3 py-3 font-medium">Playing Role</th>
                <th className="px-3 py-3 text-right font-medium">Base</th>
                <th className="px-3 py-3 text-right font-medium">Auction Eligibility</th>
                {isAdmin && <th className="px-3 py-3 text-right font-medium">Admin</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visiblePlayers.map((player, rowIdx) => {
                const homeTeam = teamMap[player.homeTeamId];
                const inShortlist = poolSet.has(player.id);
                const sale = state.soldRecords[player.id];
                const confirming = confirmRemoveId === player.id;
                const isChecked = selectedPlayerIds.has(player.id);

                return (
                  <tr
                    key={player.id}
                    className={isChecked ? 'bg-amber-500/10' : 'hover:bg-slate-900/50'}
                  >
                    {isAdmin && (
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => togglePlayerSelection(player.id)}
                          aria-label={`Select ${player.name}`}
                          className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-amber-500"
                        />
                      </td>
                    )}
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold text-amber-400 tabular-nums">
                      {player.serialNumber || `#${rowIdx + 1}`}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={getPlayerPortrait(player)}
                          alt={player.name}
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 rounded-md border border-slate-800 object-cover object-top"
                        />
                        <div className="font-medium text-slate-100">{player.name}</div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-300">
                      {homeTeam?.shortCode} · {homeTeam?.name}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-300">
                      {player.role}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold text-amber-400 tabular-nums">
                      {Math.max(PLAYER_BASE_POINTS, player.basePoints)} PTS
                    </td>
                    <td className="px-3 py-2.5 text-right text-xs">
                      {sale ? (
                        <span className="font-medium text-emerald-400">
                          Drafted ({teamMap[sale.teamId]?.shortCode} · {sale.price} PTS)
                        </span>
                      ) : inShortlist ? (
                        <span className="font-medium text-amber-400">In Auction Pool</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSwapCandidateId(player.id)}
                          disabled={swappablePoolPlayers.length === 0}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-amber-500 hover:text-amber-300 disabled:opacity-40 whitespace-nowrap"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          Swap Into Pool
                        </button>
                      )}
                    </td>

                    {isAdmin && (
                      <td className="px-3 py-2.5 text-right">
                        {confirming ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={removingId === player.id}
                              onClick={() => handleDeletePlayer(player.id)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
                            >
                              {removingId === player.id ? '...' : 'Remove'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(null)}
                              className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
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
                              onClick={() => setConfirmRemoveId(player.id)}
                              className="rounded border border-slate-700 p-1.5 text-slate-300 hover:border-red-500 hover:text-red-400"
                              title="Remove player from team"
                              aria-label={`Remove ${player.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {visiblePlayers.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-400">
              No players registered here yet. Use <strong>Add Player</strong> or{' '}
              <strong>Upload Excel / CSV</strong> above to populate this roster.
            </div>
          )}

          {filteredPlayers.length > 200 && (
            <div className="border-t border-slate-800 py-3 text-center text-xs text-slate-500">
              Showing first 200 of {filteredPlayers.length} matching players. Select a specific team
              above to view its full roster.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
