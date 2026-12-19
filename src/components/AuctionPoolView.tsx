import { Fragment, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Pencil, RotateCcw, Search, Undo2, X } from 'lucide-react';
import type { AuctionState, ClientWsMessage, PlayerRole, VplPlayer } from '../shared/types.ts';
import { buildTeamMap, getPlayersMap, getTeamsList } from '../shared/stateHelpers.ts';
import { PLAYER_BASE_POINTS } from '../shared/vplData.ts';
import { getPlayerPortrait } from '../lib/auctionMath.ts';
import type { DeskMode } from './DeskModal.tsx';

interface AuctionPoolViewProps {
  state: AuctionState;
  deskMode: DeskMode;
  onSend: (msg: ClientWsMessage) => void;
  onJumpToFloor: () => void;
  onEditPlayer: (player: VplPlayer) => void;
}

type StatusFilter = 'all' | 'pending' | 'completed' | 'sold' | 'unsold';

export function AuctionPoolView({
  state,
  deskMode,
  onSend,
  onJumpToFloor,
  onEditPlayer,
}: AuctionPoolViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [roleFilter, setRoleFilter] = useState<'All' | PlayerRole>('All');
  const [expandedBidsPlayerId, setExpandedBidsPlayerId] = useState<string | null>(null);
  const [editingBidPlayerId, setEditingBidPlayerId] = useState<string | null>(null);
  const [editingBidPrice, setEditingBidPrice] = useState<string>('');
  const [editingBidTeamId, setEditingBidTeamId] = useState<string>('');

  const teams = useMemo(() => getTeamsList(state), [state]);
  const teamMap = useMemo(() => buildTeamMap(state), [state]);
  const playersMap = useMemo(() => getPlayersMap(state), [state]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.auctionPoolIds
      .map((playerId, index) => {
        const player = playersMap[playerId];
        if (!player) return null;
        const sale = state.soldRecords[playerId] ?? null;
        const completed = state.completedRecords?.[playerId] ?? null;
        const isUnsold = state.unsoldIds.includes(playerId);
        const isOnBlock = state.currentPlayerId === playerId && !sale && !isUnsold;
        const status: 'pending' | 'sold' | 'unsold' = sale
          ? 'sold'
          : isUnsold
            ? 'unsold'
            : 'pending';

        const bidHistory = isOnBlock
          ? state.bidHistory
          : completed?.bidHistory ?? [];

        return {
          lotNumber: index + 1,
          index,
          player,
          sale,
          completed,
          bidHistory,
          isUnsold,
          isOnBlock,
          status,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .filter((item) => {
        if (statusFilter === 'completed') {
          if (item.status !== 'sold' && item.status !== 'unsold') return false;
        } else if (statusFilter !== 'all' && item.status !== statusFilter) {
          return false;
        }
        if (roleFilter !== 'All' && item.player.role !== roleFilter) return false;
        if (q) {
          const homeName = teamMap[item.player.homeTeamId]?.name.toLowerCase() ?? '';
          const buyerName = item.sale ? teamMap[item.sale.teamId]?.name.toLowerCase() ?? '' : '';
          return (
            item.player.name.toLowerCase().includes(q) ||
            homeName.includes(q) ||
            buyerName.includes(q) ||
            item.player.tier.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [state, playersMap, teamMap, search, statusFilter, roleFilter]);

  const soldCount = Object.keys(state.soldRecords).length;
  const unsoldCount = state.unsoldIds.length;
  const completedCount = soldCount + unsoldCount;
  const pendingCount = Math.max(0, state.auctionPoolIds.length - soldCount - unsoldCount);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">
              Official {state.auctionPoolIds.length}-Player Auction Shortlist
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Curated from all 20 feeder teams · Base Point {PLAYER_BASE_POINTS} PTS · {soldCount}{' '}
              Sold · {pendingCount} Pending · {unsoldCount} Unsold
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search player, club, or buyer..."
                className="w-60 rounded-lg border border-slate-700 bg-[#0B1120] py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'All' | PlayerRole)}
              aria-label="Filter by role"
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

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: `All (${state.auctionPoolIds.length})` },
              { id: 'pending', label: `Pending (${pendingCount})` },
              { id: 'completed', label: `Completed Bidding (${completedCount})` },
              { id: 'sold', label: `Sold (${soldCount})` },
              { id: 'unsold', label: `Unsold (${unsoldCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'border border-slate-800 bg-[#0B1120] text-slate-300 hover:bg-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="px-3 py-3 font-medium">Lot</th>
                <th className="px-3 py-3 font-medium">Player</th>
                <th className="px-3 py-3 font-medium">Role &amp; Tier</th>
                <th className="px-3 py-3 font-medium">Home Club</th>
                <th className="px-3 py-3 font-medium">Bidding Details</th>
                <th className="px-3 py-3 text-right font-medium">Auction Status</th>
                {deskMode.kind === 'auctioneer' && (
                  <th className="px-3 py-3 text-right font-medium">Admin &amp; Undo</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rows.map(
                ({
                  lotNumber,
                  index,
                  player,
                  sale,
                  completed,
                  bidHistory,
                  isUnsold,
                  isOnBlock,
                }) => {
                  const homeTeam = teamMap[player.homeTeamId];
                  const buyer = sale ? teamMap[sale.teamId] : null;
                  const isExpanded = expandedBidsPlayerId === player.id;
                  const colSpan = deskMode.kind === 'auctioneer' ? 7 : 6;

                  return (
                    <Fragment key={player.id}>
                      <tr
                        className={`transition-colors ${
                          isOnBlock ? 'bg-amber-500/10' : 'hover:bg-slate-900/50'
                        }`}
                      >
                        <td className="px-3 py-3 font-mono text-xs text-slate-400 tabular-nums">
                          #{lotNumber}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={getPlayerPortrait(player)}
                              alt={player.name}
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 rounded-md object-cover object-top border border-slate-800"
                            />
                            <div>
                              <div className="font-medium text-slate-100">{player.name}</div>
                              <div className="text-xs text-slate-500">{player.battingStyle}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-300">
                          <div>{player.role}</div>
                          <div className="text-slate-500">{player.tier}</div>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-400">
                          {homeTeam?.shortCode} · {homeTeam?.name}
                        </td>
                        <td className="px-3 py-3 text-xs tabular-nums">
                          {bidHistory.length > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedBidsPlayerId(isExpanded ? null : player.id)
                              }
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300"
                            >
                              <span>
                                {bidHistory.length} {bidHistory.length === 1 ? 'bid' : 'bids'}
                                {completed?.openingBid ? ` · Open ${completed.openingBid}` : ''}
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          ) : completed ? (
                            <span className="text-slate-500">0 bids recorded</span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right text-xs tabular-nums">
                          {sale && buyer ? (
                            <div>
                              <span className="font-medium text-emerald-400">
                                Sold · {buyer.shortCode} ({sale.price} PTS)
                              </span>
                              {completed && (
                                <div className="text-[11px] text-slate-500">
                                  {new Date(completed.completedAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </div>
                              )}
                            </div>
                          ) : isUnsold ? (
                            <span className="font-medium text-rose-400">Unsold</span>
                          ) : isOnBlock ? (
                            <span className="font-semibold text-amber-400">
                              On Block Now
                              {state.currentBid > 0 ? ` (${state.currentBid} PTS)` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              Base {Math.max(PLAYER_BASE_POINTS, player.basePoints)} PTS
                            </span>
                          )}
                        </td>
                        {deskMode.kind === 'auctioneer' && (
                          <td className="px-3 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => onEditPlayer(player)}
                                className="rounded border border-slate-700 p-1.5 text-slate-300 hover:border-amber-500 hover:text-amber-300"
                                title="Edit player"
                                aria-label={`Edit ${player.name}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>

                              {isOnBlock && state.bidHistory.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onSend({ type: 'bid:undo' })}
                                  title="Undo current highest bid"
                                  className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                                >
                                  <Undo2 className="h-3 w-3" />
                                  Undo Current Bid
                                </button>
                              )}

                              {(sale || isUnsold) && (
                                <>
                                  {sale && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (editingBidPlayerId === player.id) {
                                            setEditingBidPlayerId(null);
                                          } else {
                                            setEditingBidPlayerId(player.id);
                                            setEditingBidPrice(String(sale.price));
                                            setEditingBidTeamId(sale.teamId);
                                          }
                                        }}
                                        title="Edit completed bid value or winning team"
                                        className="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                                      >
                                        <Pencil className="h-3 w-3" />
                                        Edit Bid
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onSend({
                                            type: 'lot:undoCompleted',
                                            playerId: player.id,
                                            mode: 'previousBid',
                                          });
                                          onJumpToFloor();
                                        }}
                                        title="Undo final winning bid and restore previous bid on Auction Floor"
                                        className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                                      >
                                        <Undo2 className="h-3 w-3" />
                                        Undo Bid
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSend({
                                        type: 'lot:undoCompleted',
                                        playerId: player.id,
                                        mode: 'reopenLot',
                                      });
                                      onJumpToFloor();
                                    }}
                                    title="Reopen lot on Auction Floor"
                                    className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white whitespace-nowrap"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    {sale ? 'Reopen' : 'Undo Unsold'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSend({
                                        type: 'lot:undoCompleted',
                                        playerId: player.id,
                                        mode: 'returnToPending',
                                      })
                                    }
                                    title="Undo completion and return player to Pending pool"
                                    className="rounded border border-slate-800 px-2 py-1 text-xs font-medium text-slate-400 hover:border-slate-600 hover:text-slate-200 whitespace-nowrap"
                                  >
                                    Reset Pool
                                  </button>
                                </>
                              )}

                              {!sale && !isOnBlock && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSend({ type: 'lot:start', lotIndex: index });
                                    onJumpToFloor();
                                  }}
                                  className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 whitespace-nowrap"
                                >
                                  Bring to Block
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>

                      {deskMode.kind === 'auctioneer' && sale && editingBidPlayerId === player.id && (
                        <tr className="bg-emerald-950/20">
                          <td colSpan={colSpan} className="px-6 py-3">
                            <form
                              noValidate
                              onSubmit={(e) => {
                                e.preventDefault();
                                const parsed = Math.floor(Number(editingBidPrice));
                                if (!Number.isFinite(parsed) || parsed < 1) return;
                                onSend({
                                  type: 'lot:updateCompletedBid',
                                  playerId: player.id,
                                  price: parsed,
                                  teamId: editingBidTeamId || undefined,
                                });
                                setEditingBidPlayerId(null);
                              }}
                              className="flex flex-wrap items-center gap-2.5"
                            >
                              <span className="text-xs font-semibold text-emerald-300">
                                Edit Completed Bid for {player.name}:
                              </span>
                              <select
                                value={editingBidTeamId}
                                onChange={(e) => setEditingBidTeamId(e.target.value)}
                                aria-label={`Winning franchise for ${player.name}`}
                                className="rounded-md border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                              >
                                {teams.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.shortCode} · {t.name}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                step="any"
                                min="1"
                                value={editingBidPrice}
                                onChange={(e) => setEditingBidPrice(e.target.value)}
                                placeholder="Bid PTS"
                                aria-label={`Updated bid value for ${player.name}`}
                                className="w-28 rounded-md border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                              />
                              <button
                                type="submit"
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Save Bid
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingBidPlayerId(null)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                              >
                                <X className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                            </form>
                          </td>
                        </tr>
                      )}

                      {isExpanded && bidHistory.length > 0 && (
                        <tr className="bg-[#0B1120]/80">
                          <td colSpan={colSpan} className="px-6 py-3">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-400">
                                Full Bid Trail:
                              </span>
                              {bidHistory.map((b, bidIdx) => {
                                const t = teamMap[b.teamId];
                                const isLast = bidIdx === bidHistory.length - 1;
                                return (
                                  <span
                                    key={b.id}
                                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums ${
                                      isLast
                                        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300 font-semibold'
                                        : 'border-slate-800 bg-slate-900 text-slate-300'
                                    }`}
                                  >
                                    <span className="text-slate-500">#{bidIdx + 1}</span>
                                    <span>{t?.shortCode ?? b.teamId}</span>
                                    <span className="text-amber-400">{b.amount} PTS</span>
                                  </span>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                }
              )}
            </tbody>
          </table>

          {rows.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-400">
              No shortlisted players match your current filters.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

