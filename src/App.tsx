import { useState } from 'react';
import { AuctionFloor } from './components/AuctionFloor.tsx';
import { AuctionPoolView } from './components/AuctionPoolView.tsx';
import { DeskModal, type DeskMode } from './components/DeskModal.tsx';
import { RegistryView } from './components/RegistryView.tsx';
import { SquadsDashboard } from './components/SquadsDashboard.tsx';
import { useAuctionSocket } from './hooks/useAuctionSocket.ts';
import { VPL_CREST_IMAGE } from './lib/auctionMath.ts';
import { VPL_TEAM_MAP, VPL_TEAMS } from './shared/vplData.ts';

type ActiveTab = 'auction' | 'squads' | 'pool' | 'registry';

export default function App() {
  const {
    state,
    connectionStatus,
    clockOffsetMs,
    errorMessage,
    clearError,
    sendMessage,
  } = useAuctionSocket();

  const [activeTab, setActiveTab] = useState<ActiveTab>('auction');
  const [deskMode, setDeskMode] = useState<DeskMode>({ kind: 'auctioneer' });
  const [deskModalOpen, setDeskModalOpen] = useState(false);
  const [inspectedTeamId, setInspectedTeamId] = useState<string>(VPL_TEAMS[0].id);
  const [crestFailed, setCrestFailed] = useState(false);

  const primaryActionLabel =
    deskMode.kind === 'auctioneer'
      ? 'Auctioneer Desk'
      : `Desk: ${VPL_TEAM_MAP[deskMode.teamId]?.shortCode ?? 'Team'}`;

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      {/* Three-Zone Single-Row Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0B1120]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single-line brand mark */}
          <button
            type="button"
            onClick={() => setActiveTab('auction')}
            className="flex items-center gap-3 text-left whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-md"
          >
            {!crestFailed ? (
              <img
                src={VPL_CREST_IMAGE}
                alt="VPL Crest"
                referrerPolicy="no-referrer"
                onError={() => setCrestFailed(true)}
                className="h-8 w-8 rounded-md object-cover border border-slate-700"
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

          {/* Zone 2: Four single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: 'auction', label: 'Auction Floor' },
                { id: 'squads', label: 'Squads (20)' },
                { id: 'pool', label: 'Auction Pool (115)' },
                { id: 'registry', label: 'League Registry (640)' },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === nav.id
                    ? 'border-amber-500 text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setDeskModalOpen(true)}
              className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              {primaryActionLabel}
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Mobile navigation"
          className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-slate-800/80 px-6 py-2 text-xs font-medium"
        >
          {(
            [
              { id: 'auction', label: 'Auction Floor' },
              { id: 'squads', label: 'Squads (20)' },
              { id: 'pool', label: 'Pool (115)' },
              { id: 'registry', label: 'Registry (640)' },
            ] as const
          ).map((nav) => (
            <button
              key={nav.id}
              type="button"
              onClick={() => setActiveTab(nav.id)}
              className={`py-1 whitespace-nowrap shrink-0 ${
                activeTab === nav.id ? 'text-amber-400 font-semibold' : 'text-slate-400'
              }`}
            >
              {nav.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1440px] px-6 py-6">
        {!state ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12" aria-busy="true">
            <div className="h-[520px] animate-pulse rounded-xl border border-slate-800 bg-slate-900/60 lg:col-span-8" />
            <div className="h-[520px] animate-pulse rounded-xl border border-slate-800 bg-slate-900/60 lg:col-span-4" />
          </div>
        ) : (
          <>
            {activeTab === 'auction' && (
              <AuctionFloor
                state={state}
                connectionStatus={connectionStatus}
                clockOffsetMs={clockOffsetMs}
                errorMessage={errorMessage}
                deskMode={deskMode}
                onClearError={clearError}
                onSend={sendMessage}
                onOpenDeskModal={() => setDeskModalOpen(true)}
                onInspectTeam={(teamId) => {
                  setInspectedTeamId(teamId);
                  setActiveTab('squads');
                }}
              />
            )}

            {activeTab === 'squads' && (
              <SquadsDashboard
                state={state}
                selectedTeamId={inspectedTeamId}
                onSelectTeam={setInspectedTeamId}
                onSwitchToTeamDesk={(teamId) => {
                  setDeskMode({ kind: 'team', teamId });
                  setActiveTab('auction');
                }}
              />
            )}

            {activeTab === 'pool' && (
              <AuctionPoolView
                state={state}
                deskMode={deskMode}
                onSend={sendMessage}
                onJumpToFloor={() => setActiveTab('auction')}
              />
            )}

            {activeTab === 'registry' && (
              <RegistryView state={state} onSend={sendMessage} />
            )}
          </>
        )}
      </main>

      {state && (
        <DeskModal
          open={deskModalOpen}
          deskMode={deskMode}
          state={state}
          onSelectDesk={setDeskMode}
          onResetAuction={() => sendMessage({ type: 'auction:reset' })}
          onClose={() => setDeskModalOpen(false)}
        />
      )}
    </div>
  );
}
