import { useCallback, useEffect, useState } from 'react';
import { AdminLoginPage } from './components/AdminLoginPage.tsx';
import { AuctionFloor } from './components/AuctionFloor.tsx';
import { AuctionPoolView } from './components/AuctionPoolView.tsx';
import { BroadcastStage } from './components/BroadcastStage.tsx';
import { DeskModal, type DeskMode } from './components/DeskModal.tsx';
import { ExcelImportModal } from './components/ExcelImportModal.tsx';
import { GoogleSheetsModal } from './components/GoogleSheetsModal.tsx';
import { PlayerEditorModal } from './components/PlayerEditorModal.tsx';
import { RegistryView } from './components/RegistryView.tsx';
import { SquadsDashboard } from './components/SquadsDashboard.tsx';
import { TeamEditorModal } from './components/TeamEditorModal.tsx';
import { ViewerDashboard } from './components/ViewerDashboard.tsx';
import { useAuctionSocket } from './hooks/useAuctionSocket.ts';
import { VPL_CREST_IMAGE } from './lib/auctionMath.ts';
import {
  authFetch,
  setAuthToken,
  setOnUnauthorizedHandler,
} from './lib/authSession.ts';
import { buildTeamMap, getPlayersList, getTeamsList } from './shared/stateHelpers.ts';
import type { UserSessionRole, VplPlayer, VplTeam } from './shared/types.ts';

type ActiveTab = 'auction' | 'squads' | 'pool' | 'registry' | 'broadcast';

export default function App() {
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authMode, setAuthMode] = useState<'login' | 'setup'>('login');
  const [authToken, setAuthTokenState] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string>('admin');
  const [sessionRole, setSessionRole] = useState<UserSessionRole>('viewer');

  const refreshAuthStatus = useCallback(async (retryAttempt = 0) => {
    try {
      const resp = await fetch('/api/auth/status');
      if (resp.ok) {
        const data = (await resp.json()) as { mode?: 'login' | 'setup' };
        if (data.mode === 'setup' || data.mode === 'login') {
          setAuthMode(data.mode);
        }
        setCheckingAuth(false);
        return;
      }
    } catch {
      // Transient cold-start error handled below
    }
    if (retryAttempt < 2) {
      window.setTimeout(() => {
        void refreshAuthStatus(retryAttempt + 1);
      }, 2500);
    } else {
      setCheckingAuth(false);
    }
  }, []);

  const clearSession = useCallback(() => {
    setAuthToken(null);
    setAuthTokenState(null);
    setSessionRole('viewer');
    setDeskModalOpen(false);
    setGoogleSheetsModalOpen(false);
    setAuthMode('login');
  }, []);

  useEffect(() => {
    setOnUnauthorizedHandler(clearSession);
    refreshAuthStatus();
    return () => setOnUnauthorizedHandler(null);
  }, [clearSession, refreshAuthStatus]);

  function handleAuthenticated(token: string, username: string, role: UserSessionRole) {
    setAuthToken(token);
    setAuthTokenState(token);
    setAdminUsername(username);
    setSessionRole(role);
    setAuthMode('login');
  }

  async function handleLogout() {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    clearSession();
    refreshAuthStatus();
  }

  const {
    state,
    connectionStatus,
    clockOffsetMs,
    errorMessage,
    clearError,
    sendMessage,
    refreshState,
  } = useAuctionSocket(authToken, clearSession);

  const isStandaloneScreen =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('screen') === '1';

  const [activeTab, setActiveTab] = useState<ActiveTab>(
    isStandaloneScreen ? 'broadcast' : 'auction'
  );
  const [deskMode, setDeskMode] = useState<DeskMode>({ kind: 'auctioneer' });
  const [deskModalOpen, setDeskModalOpen] = useState(false);
  const [inspectedTeamId, setInspectedTeamId] = useState<string>('t01');
  const [crestFailed, setCrestFailed] = useState(false);

  // Admin Modals State
  const [playerModalOpen, setPlayerModalOpen] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<VplPlayer | null>(null);
  const [playerDefaultTeamId, setPlayerDefaultTeamId] = useState<string>('t01');

  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<VplTeam | null>(null);

  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [excelDefaultTeamId, setExcelDefaultTeamId] = useState<string>('t01');

  const [googleSheetsModalOpen, setGoogleSheetsModalOpen] = useState(false);
  const [googleSheetsDefaultTeamId, setGoogleSheetsDefaultTeamId] = useState<string>('t01');

  const teams = getTeamsList(state);
  const teamMap = buildTeamMap(state);
  const totalPlayersCount = state ? getPlayersList(state).length : 257;
  const poolCount = state ? state.auctionPoolIds.length : 257;

  useEffect(() => {
    if (!state || state.teams.length === 0) return;
    if (!teamMap[inspectedTeamId]) {
      setInspectedTeamId(state.teams[0].id);
    }
    if (deskMode.kind === 'team' && !teamMap[deskMode.teamId]) {
      setDeskMode({ kind: 'auctioneer' });
    }
  }, [state, teamMap, inspectedTeamId, deskMode]);

  const primaryActionLabel =
    deskMode.kind === 'auctioneer'
      ? 'Admin & Auctioneer'
      : `Desk: ${teamMap[deskMode.teamId]?.shortCode ?? 'Team'}`;

  function openAddPlayer(teamId: string) {
    setEditingPlayer(null);
    setPlayerDefaultTeamId(teamId);
    setPlayerModalOpen(true);
  }

  function openEditPlayer(player: VplPlayer) {
    setEditingPlayer(player);
    setPlayerDefaultTeamId(player.homeTeamId);
    setPlayerModalOpen(true);
  }

  function openEditTeam(team: VplTeam) {
    setEditingTeam(team);
    setTeamModalOpen(true);
  }

  function openExcelImport(teamId: string) {
    setExcelDefaultTeamId(teamId);
    setExcelModalOpen(true);
  }

  function openGoogleSheets(teamId: string) {
    setGoogleSheetsDefaultTeamId(teamId);
    setGoogleSheetsModalOpen(true);
  }

  if (checkingAuth) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-[#0B1120] px-6"
        aria-busy="true"
      >
        <div className="h-[460px] w-full max-w-5xl animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
      </div>
    );
  }

  if (!authToken) {
    return <AdminLoginPage mode={authMode} onAuthenticated={handleAuthenticated} />;
  }

  if (sessionRole === 'viewer') {
    return (
      <ViewerDashboard
        state={state}
        viewerUsername={adminUsername}
        connectionStatus={connectionStatus}
        clockOffsetMs={clockOffsetMs}
        onLogout={handleLogout}
      />
    );
  }

  if (activeTab === 'broadcast' || isStandaloneScreen) {
    if (!state) {
      return (
        <div
          className="flex min-h-screen items-center justify-center bg-[#070B14] px-6 text-slate-300"
          aria-busy="true"
        >
          <div className="h-[460px] w-full max-w-[1280px] animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60" />
        </div>
      );
    }

    return (
      <BroadcastStage
        state={state}
        connectionStatus={connectionStatus}
        clockOffsetMs={clockOffsetMs}
        isStandaloneScreen={isStandaloneScreen}
        onExitBroadcast={() => setActiveTab('auction')}
      />
    );
  }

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

          {/* Zone 2: Five single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: 'auction', label: 'Auction Floor' },
                { id: 'squads', label: `Squads (${teams.length})` },
                { id: 'pool', label: `Auction Pool (${poolCount})` },
                { id: 'registry', label: `League Registry (${totalPlayersCount})` },
                { id: 'broadcast', label: 'Big Screen' },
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
              { id: 'squads', label: `Squads (${teams.length})` },
              { id: 'pool', label: `Pool (${poolCount})` },
              { id: 'registry', label: `Registry (${totalPlayersCount})` },
              { id: 'broadcast', label: 'Big Screen' },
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
                onEditPlayer={openEditPlayer}
              />
            )}

            {activeTab === 'squads' && (
              <SquadsDashboard
                state={state}
                deskMode={deskMode}
                selectedTeamId={inspectedTeamId}
                onSelectTeam={setInspectedTeamId}
                onSwitchToTeamDesk={(teamId) => {
                  setDeskMode({ kind: 'team', teamId });
                  setActiveTab('auction');
                }}
                onEditTeam={openEditTeam}
                onEditPlayer={openEditPlayer}
                onAddPlayerToTeam={openAddPlayer}
                onOpenExcelImport={openExcelImport}
                onOpenGoogleSheets={openGoogleSheets}
              />
            )}

            {activeTab === 'pool' && (
              <AuctionPoolView
                state={state}
                deskMode={deskMode}
                onSend={sendMessage}
                onJumpToFloor={() => setActiveTab('auction')}
                onEditPlayer={openEditPlayer}
              />
            )}

            {activeTab === 'registry' && (
              <RegistryView
                state={state}
                deskMode={deskMode}
                onSend={sendMessage}
                onAddPlayer={openAddPlayer}
                onEditPlayer={openEditPlayer}
                onEditTeam={openEditTeam}
                onOpenExcelImport={openExcelImport}
                onOpenGoogleSheets={openGoogleSheets}
              />
            )}
          </>
        )}
      </main>

      {state && (
        <>
          <DeskModal
            open={deskModalOpen}
            deskMode={deskMode}
            adminUsername={adminUsername}
            state={state}
            onSelectDesk={setDeskMode}
            onResetAuction={() => sendMessage({ type: 'auction:reset' })}
            onLogout={handleLogout}
            onClose={() => setDeskModalOpen(false)}
          />

          <PlayerEditorModal
            open={playerModalOpen}
            player={editingPlayer}
            defaultTeamId={playerDefaultTeamId}
            teams={teams}
            onClose={() => setPlayerModalOpen(false)}
            onSaved={() => {
              void refreshState();
            }}
          />

          <TeamEditorModal
            open={teamModalOpen}
            team={editingTeam}
            onClose={() => setTeamModalOpen(false)}
            onSaved={() => {
              void refreshState();
            }}
          />

          <ExcelImportModal
            open={excelModalOpen}
            teams={teams}
            defaultTeamId={excelDefaultTeamId}
            onClose={() => setExcelModalOpen(false)}
            onImported={() => {
              void refreshState();
            }}
          />

          <GoogleSheetsModal
            open={googleSheetsModalOpen}
            state={state}
            teams={teams}
            defaultTeamId={googleSheetsDefaultTeamId}
            onClose={() => setGoogleSheetsModalOpen(false)}
          />
        </>
      )}
    </div>
  );
}
