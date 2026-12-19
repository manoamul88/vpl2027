import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Gavel,
  Hand,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipForward,
  Undo2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { AuctionState, ClientWsMessage, VplPlayer } from '../shared/types.ts';
import {
  BID_INCREMENT_POINTS,
  PLAYER_BASE_POINTS,
  TEAM_TOTAL_BUDGET,
} from '../shared/vplData.ts';
import { buildTeamMap, getPlayersMap, getTeamsList } from '../shared/stateHelpers.ts';
import {
  INITIAL_LOT_CLOCK_SECONDS,
  MAX_LOT_CLOCK_SECONDS,
  MAX_SQUAD_QUOTA,
  MIN_SQUAD_QUOTA,
  formatAuctionClock,
  getMaxSafeBid,
  getPlayerPortrait,
  validateBidClient,
  validateCustomBidClient,
} from '../lib/auctionMath.ts';
import type { ConnectionStatus } from '../hooks/useAuctionSocket.ts';
import type { DeskMode } from './DeskModal.tsx';
import { LiveRaisedHandsStrip, TeamCrestObject } from './LiveRaisedHandsStrip.tsx';
import { LotStatusStamp } from './LotStatusStamp.tsx';

interface AuctionFloorProps {
  state: AuctionState;
  connectionStatus: ConnectionStatus;
  clockOffsetMs: number;
  errorMessage: string | null;
  deskMode: DeskMode;
  onClearError: () => void;
  onSend: (msg: ClientWsMessage) => void;
  onOpenDeskModal: () => void;
  onInspectTeam: (teamId: string) => void;
  onEditPlayer: (player: VplPlayer) => void;
}

export function AuctionFloor({
  state,
  connectionStatus,
  clockOffsetMs,
  errorMessage,
  deskMode,
  onClearError,
  onSend,
  onOpenDeskModal,
  onInspectTeam,
  onEditPlayer,
}: AuctionFloorProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [selectedStep, setSelectedStep] = useState<number>(BID_INCREMENT_POINTS);
  const [activePaddleTeamId, setActivePaddleTeamId] = useState<string>('t01');
  const [customBidInput, setCustomBidInput] = useState<string>('');
  const [imgFailed, setImgFailed] = useState<boolean>(false);
  const [editingBannerBid, setEditingBannerBid] = useState<boolean>(false);
  const [bannerBidPrice, setBannerBidPrice] = useState<string>('');
  const [bannerBidTeamId, setBannerBidTeamId] = useState<string>('');
  const [editingCompletedId, setEditingCompletedId] = useState<string | null>(null);
  const [completedBidPrice, setCompletedBidPrice] = useState<string>('');
  const [completedBidTeamId, setCompletedBidTeamId] = useState<string>('');

  const teams = useMemo(() => getTeamsList(state), [state]);
  const teamMap = useMemo(() => buildTeamMap(state), [state]);
  const playersMap = useMemo(() => getPlayersMap(state), [state]);

  const effectiveTeamId = deskMode.kind === 'team' ? deskMode.teamId : activePaddleTeamId;

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  const currentPlayer = state.currentPlayerId ? playersMap[state.currentPlayerId] : null;

  useEffect(() => {
    setImgFailed(false);
  }, [state.currentPlayerId, currentPlayer?.photoUrl]);

  useEffect(() => {
    setCustomBidInput('');
    setEditingBannerBid(false);
  }, [state.currentPlayerId]);

  const homeTeam = currentPlayer ? teamMap[currentPlayer.homeTeamId] : null;
  const leadingTeam = state.highestBidderTeamId ? teamMap[state.highestBidderTeamId] : null;
  const activeTeam = teamMap[effectiveTeamId] ?? teams[0];
  const activeTeamSnapshot = state.teamBudgets[activeTeam?.id ?? effectiveTeamId];

  const remainingSeconds = useMemo(() => {
    if (state.lotStatus === 'paused') {
      return state.remainingSecondsOnPause ?? 0;
    }
    if (state.lotStatus !== 'live' || state.lotEndsAt === null) {
      return 0;
    }
    const serverNow = nowMs + clockOffsetMs;
    return Math.max(0, Math.ceil((state.lotEndsAt - serverNow) / 1000));
  }, [state.lotStatus, state.lotEndsAt, state.remainingSecondsOnPause, nowMs, clockOffsetMs]);

  const totalClockSeconds = Math.max(
    INITIAL_LOT_CLOCK_SECONDS,
    state.lotDurationSeconds ?? INITIAL_LOT_CLOCK_SECONDS
  );

  const clockProgressPct = useMemo(() => {
    if (state.lotStatus === 'paused') {
      return Math.min(100, ((state.remainingSecondsOnPause ?? 0) / totalClockSeconds) * 100);
    }
    if (state.lotStatus !== 'live' || state.lotEndsAt === null) return 0;
    const serverNow = nowMs + clockOffsetMs;
    const ms = Math.max(0, state.lotEndsAt - serverNow);
    return Math.min(100, (ms / (totalClockSeconds * 1000)) * 100);
  }, [state.lotStatus, state.lotEndsAt, state.remainingSecondsOnPause, totalClockSeconds, nowMs, clockOffsetMs]);

  const minBasePoints = Math.max(
    PLAYER_BASE_POINTS,
    currentPlayer?.basePoints ?? PLAYER_BASE_POINTS
  );
  const customBidNumber = Number(customBidInput);
  const customValidation = useMemo(() => {
    if (!customBidInput.trim()) return null;
    return validateCustomBidClient(effectiveTeamId, customBidNumber, state);
  }, [customBidInput, customBidNumber, effectiveTeamId, state]);

  const soldCount = Object.keys(state.soldRecords).length;
  const unsoldCount = state.unsoldIds.length;
  const pendingCount = Math.max(0, state.auctionPoolIds.length - soldCount - unsoldCount);

  const recentCompleted = useMemo(() => {
    return Object.values(state.completedRecords ?? {})
      .filter((rec) => Boolean(playersMap[rec.playerId]))
      .sort((a, b) => b.completedAt - a.completedAt)
      .slice(0, 8);
  }, [state.completedRecords, playersMap]);

  const upcomingLots = useMemo(() => {
    const list: { index: number; playerId: string }[] = [];
    for (let i = state.currentLotIndex + 1; i < state.auctionPoolIds.length; i++) {
      const pid = state.auctionPoolIds[i];
      if (playersMap[pid] && !state.soldRecords[pid] && !state.unsoldIds.includes(pid)) {
        list.push({ index: i, playerId: pid });
      }
      if (list.length >= 6) break;
    }
    return list;
  }, [state.auctionPoolIds, state.currentLotIndex, state.soldRecords, state.unsoldIds, playersMap]);

  const timerStageLabel =
    state.lotStatus === 'live'
      ? remainingSeconds <= 4
        ? 'Final Call'
        : remainingSeconds <= 9
          ? 'Going Twice'
          : 'Live Bidding'
      : state.lotStatus === 'paused'
        ? 'Clock Paused'
        : state.lotStatus === 'sold'
          ? 'Hammer Sold'
          : state.lotStatus === 'unsold'
            ? 'Lot Unsold'
            : state.lotStatus === 'completed'
              ? 'Auction Complete'
              : 'Ready on Block';

  const quickAmounts =
    state.currentBid === 0
      ? [
          { label: `Open · ${minBasePoints} PTS`, amount: minBasePoints },
          { label: `Jump · ${minBasePoints + 10} PTS`, amount: minBasePoints + 10 },
          { label: `Jump · ${minBasePoints + 20} PTS`, amount: minBasePoints + 20 },
          { label: `Jump · ${minBasePoints + 50} PTS`, amount: minBasePoints + 50 },
        ]
      : [
          { label: `+10 (${state.currentBid + 10})`, amount: state.currentBid + 10 },
          { label: `+20 (${state.currentBid + 20})`, amount: state.currentBid + 20 },
          { label: `+30 (${state.currentBid + 30})`, amount: state.currentBid + 30 },
          { label: `+50 (${state.currentBid + 50})`, amount: state.currentBid + 50 },
        ];

  return (
    <div className="space-y-6">
      {/* Live Auction Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-2 font-medium text-slate-200">
            <span
              className={`h-2 w-2 rounded-full ${
                connectionStatus === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            {connectionStatus === 'connected' ? 'Real-Time Sync Active' : 'Reconnecting'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {state.connectedClients} {state.connectedClients === 1 ? 'desk' : 'desks'} connected
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Sold {soldCount} / {state.auctionPoolIds.length}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">Unsold {unsoldCount}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">Remaining {pendingCount}</span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-400">
            Active Desk:{' '}
            <strong className="text-slate-100">
              {deskMode.kind === 'auctioneer'
                ? 'Admin & Auctioneer'
                : teamMap[deskMode.teamId]?.name}
            </strong>
          </span>
          <button
            type="button"
            onClick={onOpenDeskModal}
            className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Change Desk
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={onClearError}
            className="text-xs font-medium text-red-300 underline hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 12-Column Auction Stage */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {currentPlayer ? (
            <section
              className={`overflow-hidden rounded-xl border bg-[#111827] transition-all duration-300 ${
                state.lotStatus === 'sold'
                  ? 'border-emerald-500/70 shadow-[0_0_32px_rgba(16,185,129,0.18)]'
                  : state.lotStatus === 'unsold'
                    ? 'animate-vpl-unsold-shake border-rose-500/60 shadow-[0_0_24px_rgba(244,63,94,0.12)]'
                    : 'border-slate-800'
              }`}
            >
              {/* Lot Header & Countdown Bar */}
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
                    {deskMode.kind === 'auctioneer' && (
                      <button
                        type="button"
                        onClick={() => onEditPlayer(currentPlayer)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 whitespace-nowrap"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit Player / Photo
                      </button>
                    )}

                    <span
                      className={`text-xs font-semibold ${
                        state.lotStatus === 'sold'
                          ? 'text-emerald-400'
                          : state.lotStatus === 'unsold'
                            ? 'text-rose-400'
                            : remainingSeconds <= 4 && state.lotStatus === 'live'
                              ? 'text-red-400'
                              : remainingSeconds <= 9 && state.lotStatus === 'live'
                                ? 'text-amber-400'
                                : 'text-slate-200'
                      }`}
                    >
                      {timerStageLabel}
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

              {/* Player Photo & Basic Profile */}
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
                        alt={`${currentPlayer.name} — ${currentPlayer.role}`}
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
                        <span className="mt-2 text-xs text-slate-400">{currentPlayer.role}</span>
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

                  {/* Player Auction Details: Serial Number, Home Team Name, Playing Role */}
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
                        {state.currentBid === 0 ? `${minBasePoints} PTS` : `${state.currentBid} PTS`}
                      </div>
                    </div>

                    {leadingTeam ? (
                      <button
                        type="button"
                        onClick={() => onInspectTeam(leadingTeam.id)}
                        className="flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-left transition-colors hover:border-slate-600"
                      >
                        {leadingTeam.logoUrl ? (
                          <img
                            src={leadingTeam.logoUrl}
                            alt={leadingTeam.shortCode}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-md object-cover border border-slate-700"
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
                          <div className="text-sm font-semibold text-white">{leadingTeam.name}</div>
                        </div>
                      </button>
                    ) : (
                      <div className="text-sm text-slate-400">
                        {state.lotStatus === 'unsold'
                          ? 'No bids placed on this lot'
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
                    editable={
                      deskMode.kind === 'auctioneer' &&
                      (state.lotStatus === 'idle' ||
                        state.lotStatus === 'live' ||
                        state.lotStatus === 'paused')
                    }
                    onToggleTeam={(teamId) => onSend({ type: 'lot:toggleRaisedHand', teamId })}
                    onClearAll={() => onSend({ type: 'lot:clearRaisedHands' })}
                    onInspectTeam={onInspectTeam}
                  />
                </div>
              </div>

              {/* Bidding Action Area */}
              <div className="border-t border-slate-800 bg-slate-900/40 p-6">
                {state.lotStatus === 'sold' || state.lotStatus === 'unsold' ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="text-sm text-slate-300">
                        {state.lotStatus === 'sold' && leadingTeam ? (
                          <span>
                            <strong>{currentPlayer.name}</strong> drafted by{' '}
                            <strong>{leadingTeam.name}</strong> for{' '}
                            <strong className="font-mono text-amber-400">{state.currentBid} PTS</strong>.
                          </span>
                        ) : (
                          <span>
                            <strong>{currentPlayer.name}</strong> passed unsold and added to accelerated queue.
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {deskMode.kind === 'auctioneer' && (
                          <>
                            {state.lotStatus === 'sold' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBannerBidPrice(String(state.currentBid));
                                    setBannerBidTeamId(state.highestBidderTeamId ?? teams[0]?.id ?? 't01');
                                    setEditingBannerBid((prev) => !prev);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  Edit Bid
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSend({
                                      type: 'lot:undoCompleted',
                                      playerId: currentPlayer.id,
                                      mode: 'previousBid',
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/20 whitespace-nowrap shrink-0"
                                >
                                  <Undo2 className="h-3.5 w-3.5" />
                                  Undo Winning Bid
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onSend({
                                  type: 'lot:undoCompleted',
                                  playerId: currentPlayer.id,
                                  mode: 'reopenLot',
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800 whitespace-nowrap shrink-0"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {state.lotStatus === 'sold' ? 'Reopen Lot' : 'Undo Unsold'}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onSend({ type: 'lot:next' })}
                          className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
                        >
                          Next Player Lot
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {deskMode.kind === 'auctioneer' && state.lotStatus === 'sold' && editingBannerBid && (
                      <form
                        noValidate
                        onSubmit={(e) => {
                          e.preventDefault();
                          const parsed = Math.floor(Number(bannerBidPrice));
                          if (!Number.isFinite(parsed) || parsed < 1) return;
                          onSend({
                            type: 'lot:updateCompletedBid',
                            playerId: currentPlayer.id,
                            price: parsed,
                            teamId: bannerBidTeamId || undefined,
                          });
                          setEditingBannerBid(false);
                        }}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/40 bg-[#0B1120] p-3"
                      >
                        <span className="text-xs font-semibold text-emerald-300">
                          Update Completed Bid:
                        </span>
                        <select
                          value={bannerBidTeamId}
                          onChange={(e) => setBannerBidTeamId(e.target.value)}
                          aria-label="Winning franchise"
                          className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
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
                          value={bannerBidPrice}
                          onChange={(e) => setBannerBidPrice(e.target.value)}
                          placeholder="Bid PTS"
                          aria-label="Updated completed bid points"
                          className="w-28 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingBannerBid(false)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 whitespace-nowrap"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      </form>
                    )}
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1120] px-4 py-3">
                      <div className="flex items-center gap-3">
                        {activeTeam?.logoUrl ? (
                          <img
                            src={activeTeam.logoUrl}
                            alt={activeTeam.shortCode}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 rounded-md object-cover border border-slate-700"
                          />
                        ) : (
                          <span
                            className="flex h-8 w-8 items-center justify-center rounded-md text-xs font-bold text-white"
                            style={{ backgroundColor: activeTeam?.primaryColor ?? '#1E3A8A' }}
                          >
                            {activeTeam?.shortCode}
                          </span>
                        )}
                        <div>
                          <div className="text-sm font-semibold text-slate-100">
                            Bidding As: {activeTeam?.name}
                          </div>
                          <div className="text-xs text-slate-400 tabular-nums">
                            Purse {activeTeamSnapshot?.remainingBudget ?? 0} /{' '}
                            {activeTeam?.totalBudget ?? TEAM_TOTAL_BUDGET} PTS · Squad{' '}
                            {activeTeamSnapshot?.playerIds.length ?? 0} / {MIN_SQUAD_QUOTA} min (max{' '}
                            {MAX_SQUAD_QUOTA})
                          </div>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-xs text-slate-400">Max Valid Bid (After Reserve)</div>
                        <div className="font-mono text-sm font-bold text-emerald-400">
                          {getMaxSafeBid(activeTeamSnapshot)} PTS
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {quickAmounts.map((q) => {
                        const check = validateBidClient(effectiveTeamId, q.amount, state);
                        return (
                          <button
                            key={q.amount}
                            type="button"
                            disabled={!check.valid}
                            title={check.reason ?? `Bid ${q.amount} PTS`}
                            onClick={() =>
                              onSend({
                                type: 'bid:place',
                                teamId: effectiveTeamId,
                                amount: q.amount,
                              })
                            }
                            className={`rounded-lg px-4 py-2.5 font-mono text-sm font-semibold tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                              check.valid
                                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                : 'cursor-not-allowed border border-slate-800 bg-slate-900 text-slate-500'
                            }`}
                          >
                            {q.label}
                          </button>
                        );
                      })}

                      <form
                        noValidate
                        className="flex flex-1 items-center gap-2 min-w-[220px]"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (customValidation?.valid) {
                            onSend({
                              type: 'bid:place',
                              teamId: effectiveTeamId,
                              amount: Math.floor(customBidNumber),
                              isCustom: true,
                            });
                            setCustomBidInput('');
                          }
                        }}
                      >
                        <input
                          type="number"
                          inputMode="numeric"
                          step="any"
                          placeholder="Custom bid (any PTS, no limit)"
                          value={customBidInput}
                          onChange={(e) => setCustomBidInput(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none tabular-nums"
                        />
                        <button
                          type="submit"
                          disabled={!customValidation?.valid}
                          className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            customValidation?.valid
                              ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                              : 'cursor-not-allowed border border-slate-800 bg-slate-900 text-slate-500'
                          }`}
                        >
                          Place Bid
                        </button>
                      </form>
                    </div>

                    {customValidation && !customValidation.valid && (
                      <div className="text-xs font-medium text-red-400">
                        {customValidation.reason}
                      </div>
                    )}
                    {customValidation?.valid && customValidation.note && (
                      <div className="text-xs font-medium text-amber-300">
                        {customValidation.note}
                      </div>
                    )}

                    {deskMode.kind === 'auctioneer' && (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
                        <div className="flex flex-wrap items-center gap-2">
                          {state.lotStatus === 'idle' && (
                            <button
                              type="button"
                              onClick={() => onSend({ type: 'lot:start' })}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
                            >
                              <Play className="h-3.5 w-3.5" />
                              Start Clock
                            </button>
                          )}
                          {state.lotStatus === 'live' && (
                            <button
                              type="button"
                              onClick={() => onSend({ type: 'lot:pause' })}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0"
                            >
                              <Pause className="h-3.5 w-3.5" />
                              Pause Clock
                            </button>
                          )}
                          {state.lotStatus === 'paused' && (
                            <button
                              type="button"
                              onClick={() => onSend({ type: 'lot:resume' })}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
                            >
                              <Play className="h-3.5 w-3.5" />
                              Resume Clock
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={state.bidHistory.length === 0}
                            onClick={() => onSend({ type: 'bid:undo' })}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <Undo2 className="h-3.5 w-3.5" />
                            Undo Current Bid
                          </button>
                          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B1120] p-1">
                            <span className="px-1.5 text-[11px] font-medium text-slate-400">
                              Clock:
                            </span>
                            <button
                              type="button"
                              disabled={remainingSeconds >= MAX_LOT_CLOCK_SECONDS}
                              onClick={() => onSend({ type: 'lot:extendClock', addSeconds: 30 })}
                              title="Increase clock by 30 seconds"
                              className="rounded px-2 py-1 font-mono text-[11px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                            >
                              +30s
                            </button>
                            <button
                              type="button"
                              disabled={remainingSeconds >= MAX_LOT_CLOCK_SECONDS}
                              onClick={() => onSend({ type: 'lot:extendClock', addSeconds: 60 })}
                              title="Increase clock by 1 minute (up to 5:00)"
                              className="rounded px-2 py-1 font-mono text-[11px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                            >
                              +1m
                            </button>
                            <button
                              type="button"
                              disabled={remainingSeconds >= MAX_LOT_CLOCK_SECONDS}
                              onClick={() =>
                                onSend({
                                  type: 'lot:extendClock',
                                  setSeconds: MAX_LOT_CLOCK_SECONDS,
                                })
                              }
                              title="Increase clock to maximum 5 minutes (5:00)"
                              className="rounded bg-amber-500/15 px-2 py-1 font-mono text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                            >
                              5m Max
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!state.highestBidderTeamId}
                            onClick={() => onSend({ type: 'lot:hammerSold' })}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            <Gavel className="h-3.5 w-3.5" />
                            Hammer Sold
                          </button>
                          <button
                            type="button"
                            onClick={() => onSend({ type: 'lot:markUnsold' })}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Mark Unsold
                          </button>
                          <button
                            type="button"
                            onClick={() => onSend({ type: 'lot:next' })}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            <SkipForward className="h-3.5 w-3.5" />
                            Skip Lot
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
          ) : (
            <section className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
              <UserCheck className="mx-auto h-10 w-10 text-emerald-400" />
              <h2 className="mt-3 font-display text-2xl font-bold text-white">
                All {state.auctionPoolIds.length} Auction Lots Processed
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                {soldCount} players drafted across {teams.length} teams. {unsoldCount} players
                remain in the unsold pool.
              </p>
              {unsoldCount > 0 && (
                <button
                  type="button"
                  onClick={() => onSend({ type: 'lot:reauctionUnsold' })}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <RotateCcw className="h-4 w-4" />
                  Re-Auction Unsold Players ({unsoldCount})
                </button>
              )}
            </section>
          )}

          {/* 20-Team Quick Bid Paddle Matrix */}
          {deskMode.kind === 'auctioneer' && (
            <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    {teams.length}-Franchise Live Bidding Paddles
                  </h2>
                  <p className="text-xs text-slate-400">
                    Toggle <strong className="text-slate-200">Raise Hand</strong> to show live team
                    logos bidding, or click a franchise paddle to place a{' '}
                    {state.currentBid === 0
                      ? `${minBasePoints} PTS opening`
                      : `+${selectedStep} PTS (${state.currentBid + selectedStep} PTS)`}{' '}
                    bid.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(state.raisedHandTeamIds?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => onSend({ type: 'lot:clearRaisedHands' })}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500 hover:text-amber-300 whitespace-nowrap"
                    >
                      <Hand className="h-3.5 w-3.5 text-amber-400" />
                      Lower All Hands ({state.raisedHandTeamIds?.length ?? 0})
                    </button>
                  )}
                  <div className="flex items-center gap-1 rounded-lg bg-[#0B1120] p-1">
                    {[10, 20, 30, 50].map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => setSelectedStep(step)}
                        className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                          selectedStep === step
                            ? 'bg-slate-800 text-amber-400'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        +{step}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                {teams.map((team) => {
                  const snap = state.teamBudgets[team.id];
                  const targetBid =
                    state.currentBid === 0 ? minBasePoints : state.currentBid + selectedStep;
                  const validation = validateBidClient(team.id, targetBid, state);
                  const isLeading = state.highestBidderTeamId === team.id;
                  const isSelected = activePaddleTeamId === team.id;
                  const isHandRaised = (state.raisedHandTeamIds ?? []).includes(team.id);
                  const canToggleHand =
                    Boolean(currentPlayer) &&
                    (state.lotStatus === 'idle' ||
                      state.lotStatus === 'live' ||
                      state.lotStatus === 'paused');

                  return (
                    <div
                      key={team.id}
                      className={`flex flex-col justify-between rounded-lg border p-2.5 transition-colors ${
                        isLeading
                          ? 'border-amber-500 bg-amber-500/15'
                          : isHandRaised
                            ? 'border-sky-400/70 bg-sky-500/10'
                            : isSelected
                              ? 'border-slate-500 bg-slate-800/80'
                              : validation.valid
                                ? 'border-slate-800 bg-[#0B1120] hover:border-slate-600'
                                : 'border-slate-800/60 bg-[#0B1120]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <TeamCrestObject team={team} size="xs" />
                          <span className="font-mono text-[11px] font-bold text-slate-200">
                            {team.shortCode}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={!canToggleHand}
                          title={
                            isHandRaised
                              ? `Lower bidding hand for ${team.name}`
                              : `Raise bidding hand for ${team.name}`
                          }
                          onClick={() => onSend({ type: 'lot:toggleRaisedHand', teamId: team.id })}
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                            isHandRaised
                              ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                              : 'border border-slate-700 bg-slate-900 text-slate-300 hover:border-amber-500 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-40'
                          }`}
                        >
                          <Hand
                            className={`h-3 w-3 ${isHandRaised ? 'animate-vpl-hand-wave' : ''}`}
                          />
                          {isHandRaised ? 'Raised' : 'Hand'}
                        </button>
                      </div>

                      <button
                        type="button"
                        title={
                          validation.valid
                            ? `Click to bid ${targetBid} PTS for ${team.name}`
                            : validation.reason
                        }
                        onClick={() => {
                          setActivePaddleTeamId(team.id);
                          if (
                            validation.valid &&
                            (state.lotStatus === 'idle' ||
                              state.lotStatus === 'live' ||
                              state.lotStatus === 'paused')
                          ) {
                            onSend({
                              type: 'bid:place',
                              teamId: team.id,
                              amount: targetBid,
                            });
                          }
                        }}
                        className={`mt-2 w-full text-left ${
                          !validation.valid ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="truncate text-xs font-medium text-slate-100 hover:text-amber-300">
                          {team.name}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-xs tabular-nums">
                          <span className="font-semibold text-amber-400">
                            {snap?.remainingBudget ?? 0} PTS
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {snap?.playerIds.length ?? 0}/{MIN_SQUAD_QUOTA}
                          </span>
                        </div>
                        <div
                          className={`mt-1.5 rounded px-1.5 py-0.5 text-center font-mono text-[10px] font-semibold tabular-nums ${
                            isLeading
                              ? 'bg-amber-500 text-slate-950'
                              : validation.valid
                                ? 'bg-slate-800 text-emerald-300'
                                : 'bg-slate-900/80 text-slate-500'
                          }`}
                        >
                          {isLeading
                            ? `Leading · ${state.currentBid} PTS`
                            : validation.valid
                              ? state.currentBid === 0
                                ? `Open ${targetBid} PTS`
                                : `+${selectedStep} → ${targetBid} PTS`
                              : 'Unavailable'}
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Right 4 cols */}
        <aside className="space-y-6 lg:col-span-4">
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-100">Current Lot Bid Trail</h2>
              <div className="flex items-center gap-2">
                {deskMode.kind === 'auctioneer' &&
                  state.bidHistory.length > 0 &&
                  (state.lotStatus === 'live' ||
                    state.lotStatus === 'paused' ||
                    state.lotStatus === 'sold') && (
                    <button
                      type="button"
                      onClick={() => onSend({ type: 'bid:undo' })}
                      className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20"
                    >
                      <Undo2 className="h-3 w-3" />
                      Undo
                    </button>
                  )}
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {state.bidHistory.length} bids
                </span>
              </div>
            </div>
            {state.bidHistory.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No bids placed yet on this lot. Opening bid starts at {minBasePoints} PTS.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80 max-h-60 overflow-y-auto">
                {state.bidHistory
                  .slice()
                  .reverse()
                  .map((b, idx) => {
                    const t = teamMap[b.teamId];
                    return (
                      <li key={b.id} className="flex items-center justify-between py-2.5 text-sm">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold text-white"
                            style={{ backgroundColor: t?.primaryColor ?? '#334155' }}
                          >
                            {t?.shortCode ?? b.teamId}
                          </span>
                          <span className={idx === 0 ? 'font-semibold text-white' : 'text-slate-300'}>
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
          </section>

          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-100">Up Next in Auction Pool</h2>
              <span className="text-xs text-slate-400 tabular-nums">{pendingCount} pending</span>
            </div>
            {upcomingLots.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-500">
                End of auction shortlist reached.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {upcomingLots.map(({ index, playerId }) => {
                  const p = playersMap[playerId];
                  if (!p) return null;
                  return (
                    <li key={playerId} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-200">
                          <span className="mr-1.5 font-mono text-xs text-slate-500">
                            {p.serialNumber || `#${index + 1}`}
                          </span>
                          {p.name}
                        </div>
                        <div className="text-xs text-slate-400">
                          {teamMap[p.homeTeamId]?.name ?? p.homeTeamId} · {p.role}
                        </div>
                      </div>
                      {deskMode.kind === 'auctioneer' && (
                        <button
                          type="button"
                          onClick={() => onSend({ type: 'lot:start', lotIndex: index })}
                          className="rounded border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-amber-500 hover:text-amber-300 whitespace-nowrap shrink-0"
                        >
                          Call Lot
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-100">Completed Players Bidding</h2>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {Object.keys(state.completedRecords ?? {}).length} logged
              </span>
            </div>
            {recentCompleted.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-500">
                Completed lot results and full bid details will appear here as players finish.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80 max-h-72 overflow-y-auto">
                {recentCompleted.map((rec) => {
                  const p = playersMap[rec.playerId];
                  if (!p) return null;
                  const winTeam = rec.winningTeamId ? teamMap[rec.winningTeamId] : null;
                  return (
                    <li key={rec.playerId} className="py-2.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-100">
                            <span className="mr-1 font-mono text-slate-500">#{rec.lotNumber}</span>
                            {p.name}
                          </div>
                          <div className="mt-0.5 text-[11px] tabular-nums">
                            {rec.outcome === 'sold' && winTeam ? (
                              <span className="font-medium text-emerald-400">
                                Sold · {winTeam.shortCode} · {rec.finalPrice} PTS
                              </span>
                            ) : (
                              <span className="font-medium text-rose-400">Unsold</span>
                            )}
                            <span className="text-slate-500">
                              {' '}
                              · {rec.bidCount} {rec.bidCount === 1 ? 'bid' : 'bids'}
                              {rec.openingBid > 0 ? ` (Open ${rec.openingBid})` : ''}
                            </span>
                          </div>
                        </div>
                        {deskMode.kind === 'auctioneer' && (
                          <div className="flex items-center gap-1 shrink-0">
                            {rec.outcome === 'sold' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingCompletedId === rec.playerId) {
                                      setEditingCompletedId(null);
                                    } else {
                                      setEditingCompletedId(rec.playerId);
                                      setCompletedBidPrice(String(rec.finalPrice));
                                      setCompletedBidTeamId(rec.winningTeamId ?? teams[0]?.id ?? 't01');
                                    }
                                  }}
                                  title="Edit completed bid value or winning team"
                                  className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSend({
                                      type: 'lot:undoCompleted',
                                      playerId: rec.playerId,
                                      mode: 'previousBid',
                                    })
                                  }
                                  title="Undo winning bid and restore previous bid"
                                  className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20"
                                >
                                  <Undo2 className="h-3 w-3" />
                                  Undo
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onSend({
                                  type: 'lot:undoCompleted',
                                  playerId: rec.playerId,
                                  mode: 'reopenLot',
                                })
                              }
                              title={
                                rec.outcome === 'sold'
                                  ? 'Reopen player lot with bids intact'
                                  : 'Undo unsold and bring back to block'
                              }
                              className="rounded border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-500 hover:text-white"
                            >
                              {rec.outcome === 'sold' ? 'Reopen' : 'Undo'}
                            </button>
                          </div>
                        )}
                      </div>
                      {deskMode.kind === 'auctioneer' &&
                        rec.outcome === 'sold' &&
                        editingCompletedId === rec.playerId && (
                          <form
                            noValidate
                            onSubmit={(e) => {
                              e.preventDefault();
                              const parsed = Math.floor(Number(completedBidPrice));
                              if (!Number.isFinite(parsed) || parsed < 1) return;
                              onSend({
                                type: 'lot:updateCompletedBid',
                                playerId: rec.playerId,
                                price: parsed,
                                teamId: completedBidTeamId || undefined,
                              });
                              setEditingCompletedId(null);
                            }}
                            className="flex flex-wrap items-center gap-1.5 rounded-md border border-emerald-500/35 bg-[#0B1120] p-2"
                          >
                            <select
                              value={completedBidTeamId}
                              onChange={(e) => setCompletedBidTeamId(e.target.value)}
                              aria-label="Updated winning team"
                              className="max-w-[140px] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 focus:border-emerald-500 focus:outline-none"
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
                              value={completedBidPrice}
                              onChange={(e) => setCompletedBidPrice(e.target.value)}
                              placeholder="PTS"
                              aria-label="Updated bid value"
                              className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                            />
                            <button
                              type="submit"
                              className="rounded bg-emerald-500 px-2 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCompletedId(null)}
                              className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                            >
                              Cancel
                            </button>
                          </form>
                        )}
                      {rec.bidHistory.length > 0 && (
                        <div className="flex flex-wrap gap-1 text-[10px] text-slate-400">
                          {rec.bidHistory.slice(-4).map((b) => (
                            <span
                              key={b.id}
                              className="rounded bg-[#0B1120] px-1.5 py-0.5 font-mono tabular-nums text-slate-300"
                            >
                              {teamMap[b.teamId]?.shortCode ?? b.teamId} {b.amount}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-100">Auction Room Activity</h2>
              {unsoldCount > 0 && deskMode.kind === 'auctioneer' && (
                <button
                  type="button"
                  onClick={() => onSend({ type: 'lot:reauctionUnsold' })}
                  className="text-xs font-medium text-amber-400 hover:text-amber-300"
                >
                  Re-auction Unsold ({unsoldCount})
                </button>
              )}
            </div>
            <ul className="divide-y divide-slate-800/70 max-h-64 overflow-y-auto">
              {state.activityFeed.slice(0, 15).map((item) => (
                <li key={item.id} className="py-2.5 text-xs leading-relaxed text-slate-300">
                  <span
                    className={
                      item.type === 'sold'
                        ? 'font-medium text-emerald-400'
                        : item.type === 'unsold'
                          ? 'text-slate-400'
                          : item.type === 'bid'
                            ? 'text-slate-200'
                            : 'text-amber-300'
                    }
                  >
                    {item.message}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
