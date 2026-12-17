import { useState } from 'react';
import { LogOut, RotateCcw, Shield, Users, X } from 'lucide-react';
import type { AuctionState } from '../shared/types.ts';
import { getTeamsList } from '../shared/stateHelpers.ts';

export type DeskMode =
  | { kind: 'auctioneer' }
  | { kind: 'team'; teamId: string };

interface DeskModalProps {
  open: boolean;
  deskMode: DeskMode;
  adminUsername: string;
  state: AuctionState;
  onSelectDesk: (mode: DeskMode) => void;
  onResetAuction: () => void;
  onLogout: () => void;
  onClose: () => void;
}

export function DeskModal({
  open,
  deskMode,
  adminUsername,
  state,
  onSelectDesk,
  onResetAuction,
  onLogout,
  onClose,
}: DeskModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  const teams = getTeamsList(state);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desk-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 id="desk-modal-title" className="text-lg font-semibold text-slate-100">
              Auction Desk &amp; Session Controls
            </h2>
            <p className="mt-0.5 text-sm text-slate-400">
              Operate as Admin &amp; Auctioneer or lock this terminal to one of the {teams.length} franchises.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <div>
            <div className="mb-2.5 text-xs font-medium text-slate-400">
              Admin &amp; Master Operator
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectDesk({ kind: 'auctioneer' });
                onClose();
              }}
              className={`flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left transition-colors ${
                deskMode.kind === 'auctioneer'
                  ? 'border-amber-500/70 bg-amber-500/10 text-slate-100'
                  : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-3">
                <Shield className="h-5 w-5 text-amber-400" />
                <div>
                  <div className="text-sm font-semibold">Admin &amp; Auctioneer Console</div>
                  <div className="text-xs text-slate-400">
                    Full add/edit/remove player access, photo &amp; Excel upload, and hammer controls
                  </div>
                </div>
              </div>
              <span className="text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
                {deskMode.kind === 'auctioneer' ? 'Active' : 'Select'}
              </span>
            </button>
          </div>

          <div>
            <div className="mb-2.5 flex items-center justify-between text-xs font-medium text-slate-400">
              <span>Franchise Bidder Terminal ({teams.length} Teams)</span>
              <span className="tabular-nums">1000 PTS Starting Purse</span>
            </div>
            <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {teams.map((team) => {
                const snap = state.teamBudgets[team.id];
                const isSelected = deskMode.kind === 'team' && deskMode.teamId === team.id;
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => {
                      onSelectDesk({ kind: 'team', teamId: team.id });
                      onClose();
                    }}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-amber-500/70 bg-amber-500/10 text-slate-100'
                        : 'border-slate-800 bg-slate-900/50 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {team.logoUrl ? (
                        <img
                          src={team.logoUrl}
                          alt={team.shortCode}
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 shrink-0 rounded-md object-cover border border-slate-700"
                        />
                      ) : (
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white"
                          style={{ backgroundColor: team.primaryColor }}
                        >
                          {team.shortCode}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-100">
                          {team.name}
                        </div>
                        <div className="text-xs text-slate-400 tabular-nums">
                          {snap?.remainingBudget ?? team.totalBudget} PTS ·{' '}
                          {snap?.playerIds.length ?? 0} drafted
                        </div>
                      </div>
                    </div>
                    <Users className="h-4 w-4 shrink-0 text-slate-500" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-800 pt-4">
            {!confirmReset ? (
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-200">Reset Auction Room</div>
                  <div className="text-xs text-slate-400">
                    Restore all default VPL teams, player squads, and reset all auction lots.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Auction
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-950/30 px-4 py-3">
                <div className="text-xs text-red-200">
                  Confirm full reset? All drafted squads, custom edits, and bid history will be
                  restored to default.
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetAuction();
                      setConfirmReset(false);
                      onClose();
                    }}
                    className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
                  >
                    Confirm Reset
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
            <div>
              <div className="text-sm font-medium text-slate-200">
                Administrator Session ({adminUsername})
              </div>
              <div className="text-xs text-slate-400">
                Lock this console and return to the VPL admin login page.
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-500 hover:text-amber-300 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
