import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Gavel,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Undo2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type { AuctionState, ClientWsMessage } from '../shared/types.ts';
import {
  AUCTION_POOL_TARGET,
  PLAYER_BASE_POINTS,
  TEAM_TOTAL_BUDGET,
  VPL_PLAYER_MAP,
  VPL_TEAM_MAP,
  VPL_TEAMS,
} from '../shared/vplData.ts';
import {
  MAX_SQUAD_QUOTA,
  MIN_SQUAD_QUOTA,
  getMaxSafeBid,
  getNextMinimumBid,
  getPlayerPortrait,
  validateBidClient,
} from '../lib/auctionMath.ts';
import type { ConnectionStatus } from '../hooks/useAuctionSocket.ts';
import type { DeskMode } from './DeskModal.tsx';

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
}: AuctionFloorProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [selectedStep, setSelectedStep] = useState<number>(5);
  const [activePaddleTeamId, setActivePaddleTeamId] = useState<string>(VPL_TEAMS[0].id);
  const [customBidInput, setCustomBidInput] = useState<string>('');
  const [imgFailed, setImgFailed] = useState<boolean>(false);

  const effectiveTeamId = deskMode.kind === 'team' ? deskMode.teamId : activePaddleTeamId;

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setImgFailed(false);
    setCustomBidInput('');
  }, [state.currentPlayerId]);

  const currentPlayer = state.currentPlayerId ? VPL_PLAYER_MAP[state.currentPlayerId] : null;
  const homeTeam = currentPlayer ? VPL_TEAM_MAP[currentPlayer.homeTeamId] : null;
  const leadingTeam = state.highestBidderTeamId ? VPL_TEAM_MAP[state.highestBidderTeamId] : null;
  const activeTeam = VPL_TEAM_MAP[effectiveTeamId];
  const activeTeamSnapshot = state.teamBudgets[effectiveTeamId];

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

  const clockProgressPct = useMemo(() => {
    if (state.lotStatus === 'paused') {
      return Math.min(100, ((state.remainingSecondsOnPause ?? 0) / 25) * 100);
    }
    if (state.lotStatus !== 'live' || state.lotEndsAt === null) return 0;
    const serverNow = nowMs + clockOffsetMs;
    const ms = Math.max(0, state.lotEndsAt - serverNow);
    return Math.min(100, (ms / 25000) * 100);
  }, [state.lotStatus, state.lotEndsAt, state.remainingSecondsOnPause, nowMs, clockOffsetMs]);

  const nextMinBid = getNextMinimumBid(state.currentBid);
  const customBidNumber = Number(customBidInput);
  const customValidation = useMemo(() => {
    if (!customBidInput.trim()) return null;
    return validateBidClient(effectiveTeamId, customBidNumber, state);
  }, [customBidInput, customBidNumber, effectiveTeamId, state]);

  const soldCount = Object.keys(state.soldRecords).length;
  const unsoldCount = state.unsoldIds.length;
  const pendingCount = Math.max(0, state.auctionPoolIds.length - soldCount - unsoldCount);

  const upcomingLots = useMemo(() => {
    const list: { index: number; playerId: string }[] = [];
    for (let i = state.currentLotIndex + 1; i < state.auctionPoolIds.length; i++) {
      const pid = state.auctionPoolIds[i];
      if (!state.soldRecords[pid] && !state.unsoldIds.includes(pid)) {
        list.push({ index: i, playerId: pid });
      }
      if (list.length >= 6) break;
    }
    return list;
  }, [state.auctionPoolIds, state.currentLotIndex, state.soldRecords, state.unsoldIds]);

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
          { label: `Open · ${PLAYER_BASE_POINTS} PTS`, amount: PLAYER_BASE_POINTS },
          { label: 'Jump · 30 PTS', amount: 30 },
          { label: 'Jump · 50 PTS', amount: 50 },
          { label: 'Jump · 100 PTS', amount: 100 },
        ]
      : [
          { label: `+5 (${state.currentBid + 5})`, amount: state.currentBid + 5 },
          { label: `+10 (${state.currentBid + 10})`, amount: state.currentBid + 10 },
          { label: `+20 (${state.currentBid + 20})`, amount: state.currentBid + 20 },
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
            Sold {soldCount} / {AUCTION_POOL_TARGET}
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
                ? 'Auctioneer Master'
                : VPL_TEAM_MAP[deskMode.teamId]?.name}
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
        {/* Left/Center 8 cols: Player Block + Timer + Bidding Console */}
        <div className="space-y-6 lg:col-span-8">
          {currentPlayer ? (
            <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#111827]">
              {/* Lot Header & Countdown Bar */}
              <div className="border-b border-slate-800 bg-slate-900/70 px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                    <span className="font-semibold text-amber-400">
                      Lot #{state.currentLotIndex + 1} of {state.auctionPoolIds.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{currentPlayer.tier}</span>
                    <span aria-hidden="true">·</span>
                    <span>Base {PLAYER_BASE_POINTS} PTS</span>
                    <span aria-hidden="true">·</span>
                    <span>Home Club: {homeTeam?.name}</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`text-xs font-semibold ${
                        state.lotStatus === 'sold'
                          ? 'text-emerald-400'
                          : state.lotStatus === 'unsold'
                            ? 'text-slate-400'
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
                          ? `${String(remainingSeconds).padStart(2, '0')}s`
                          : '--'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Real-time countdown progress bar */}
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

              {/* Player Identity & Career Stats */}
              <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
                <div className="md:col-span-4">
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
                    {!imgFailed ? (
                      <img
                        src={getPlayerPortrait(currentPlayer.role)}
                        alt={`${currentPlayer.name} — ${currentPlayer.role}`}
                        referrerPolicy="no-referrer"
                        onError={() => setImgFailed(true)}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 p-4 text-center">
                        <span className="font-display text-3xl font-bold text-amber-400">
                          {currentPlayer.name
                            .split(' ')
                            .map((w) => w[0])
                            .join('')}
                        </span>
                        <span className="mt-2 text-xs text-slate-400">{currentPlayer.role}</span>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3">
                      <div className="text-xs font-medium text-slate-300">
                        Scouting Index{' '}
                        <span className="font-mono font-bold text-amber-400 tabular-nums">
                          {currentPlayer.stats.scoutingIndex}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col justify-between space-y-5 md:col-span-8">
                  <div>
                    <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                      {currentPlayer.name}
                    </h1>
                    <p className="mt-1.5 text-sm text-slate-400">
                      {currentPlayer.role} · {currentPlayer.battingStyle} ·{' '}
                      {currentPlayer.bowlingStyle} · Age {currentPlayer.age}
                    </p>
                  </div>

                  {/* Clean Tabular Career Stats Grid */}
                  <div className="grid grid-cols-3 gap-x-4 gap-y-3 border-y border-slate-800 py-4 sm:grid-cols-6">
                    <div>
                      <div className="text-xs text-slate-400">Matches</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {currentPlayer.stats.matches}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Runs</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {currentPlayer.stats.runs}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Strike Rate</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {currentPlayer.stats.strikeRate}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Bat Avg</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {currentPlayer.stats.battingAvg}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Wickets</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {currentPlayer.stats.wickets}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Economy</div>
                      <div className="mt-0.5 font-mono text-base font-semibold text-slate-100 tabular-nums">
                        {currentPlayer.stats.economy > 0 ? currentPlayer.stats.economy : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400 tabular-nums">
                    <span>
                      High Score: <strong className="text-slate-200">{currentPlayer.stats.highScore}</strong>
                    </span>
                    <span>
                      50s / 100s:{' '}
                      <strong className="text-slate-200">
                        {currentPlayer.stats.fifties} / {currentPlayer.stats.hundreds}
                      </strong>
                    </span>
                    <span>
                      Best Bowling:{' '}
                      <strong className="text-slate-200">{currentPlayer.stats.bestBowling}</strong>
                    </span>
                    <span>
                      Catches: <strong className="text-slate-200">{currentPlayer.stats.catches}</strong>
                    </span>
                  </div>

                  {/* Current Bid / Hammer Outcome Banner */}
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
                        {state.currentBid === 0 ? `${PLAYER_BASE_POINTS} PTS` : `${state.currentBid} PTS`}
                      </div>
                    </div>

                    {leadingTeam ? (
                      <button
                        type="button"
                        onClick={() => onInspectTeam(leadingTeam.id)}
                        className="flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-left transition-colors hover:border-slate-600"
                      >
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-md text-xs font-bold text-white"
                          style={{ backgroundColor: leadingTeam.primaryColor }}
                        >
                          {leadingTeam.shortCode}
                        </span>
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
                          : 'Awaiting opening 20 PTS bid'}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Bidding Action Area */}
              <div className="border-t border-slate-800 bg-slate-900/40 p-6">
                {state.lotStatus === 'sold' || state.lotStatus === 'unsold' ? (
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
                    <button
                      type="button"
                      onClick={() => onSend({ type: 'lot:next' })}
                      className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
                    >
                      Next Player Lot
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Selected Team Purse & Instant Quota Validation Summary */}
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B1120] px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-md text-xs font-bold text-white"
                          style={{ backgroundColor: activeTeam?.primaryColor ?? '#1E3A8A' }}
                        >
                          {activeTeam?.shortCode}
                        </span>
                        <div>
                          <div className="text-sm font-semibold text-slate-100">
                            Bidding As: {activeTeam?.name}
                          </div>
                          <div className="text-xs text-slate-400 tabular-nums">
                            Purse {activeTeamSnapshot?.remainingBudget ?? 0} / {TEAM_TOTAL_BUDGET} PTS ·
                            Squad {activeTeamSnapshot?.playerIds.length ?? 0} / {MIN_SQUAD_QUOTA} min (max{' '}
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

                    {/* Quick Increment Buttons + Custom Bid */}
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
                        className="flex flex-1 items-center gap-2 min-w-[220px]"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (customValidation?.valid) {
                            onSend({
                              type: 'bid:place',
                              teamId: effectiveTeamId,
                              amount: Math.floor(customBidNumber),
                            });
                            setCustomBidInput('');
                          }
                        }}
                      >
                        <input
                          type="number"
                          min={nextMinBid}
                          step={5}
                          placeholder={`Custom (min ${nextMinBid})`}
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

                    {/* Instant Inline Validation Feedback */}
                    {customValidation && !customValidation.valid && (
                      <div className="text-xs font-medium text-red-400">
                        {customValidation.reason}
                      </div>
                    )}

                    {/* Auctioneer Hammer & Clock Controls */}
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
                            Undo Bid
                          </button>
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
                All 115 Auction Lots Processed
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                {soldCount} players drafted across 20 teams. {unsoldCount} players remain in the
                unsold pool.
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

          {/* 20-Team Quick Bid Paddle Matrix (Available in Auctioneer Mode) */}
          {deskMode.kind === 'auctioneer' && (
            <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    20-Franchise Live Bidding Paddles
                  </h2>
                  <p className="text-xs text-slate-400">
                    Click any franchise paddle to place an instant{' '}
                    {state.currentBid === 0
                      ? `${PLAYER_BASE_POINTS} PTS opening`
                      : `+${selectedStep} PTS (${state.currentBid + selectedStep} PTS)`}{' '}
                    bid, or select them above.
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-[#0B1120] p-1">
                  {[5, 10, 20, 50].map((step) => (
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

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                {VPL_TEAMS.map((team) => {
                  const snap = state.teamBudgets[team.id];
                  const targetBid =
                    state.currentBid === 0 ? PLAYER_BASE_POINTS : state.currentBid + selectedStep;
                  const validation = validateBidClient(team.id, targetBid, state);
                  const isLeading = state.highestBidderTeamId === team.id;
                  const isSelected = activePaddleTeamId === team.id;

                  return (
                    <button
                      key={team.id}
                      type="button"
                      title={
                        validation.valid
                          ? `Bid ${targetBid} PTS for ${team.name}`
                          : validation.reason
                      }
                      onClick={() => {
                        setActivePaddleTeamId(team.id);
                        if (validation.valid && (state.lotStatus === 'idle' || state.lotStatus === 'live')) {
                          onSend({
                            type: 'bid:place',
                            teamId: team.id,
                            amount: targetBid,
                          });
                        }
                      }}
                      className={`flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors ${
                        isLeading
                          ? 'border-amber-500 bg-amber-500/15'
                          : isSelected
                            ? 'border-slate-500 bg-slate-800/80'
                            : validation.valid
                              ? 'border-slate-800 bg-[#0B1120] hover:border-slate-600 hover:bg-slate-900'
                              : 'border-slate-800/60 bg-[#0B1120]/50 opacity-55'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: team.primaryColor }}
                        >
                          {team.shortCode}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {snap?.playerIds.length ?? 0}/{MIN_SQUAD_QUOTA}
                        </span>
                      </div>
                      <div className="mt-2 truncate text-xs font-medium text-slate-200">
                        {team.name}
                      </div>
                      <div className="mt-0.5 font-mono text-xs font-semibold text-amber-400 tabular-nums">
                        {snap?.remainingBudget ?? 0} PTS
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Right 4 cols: Live Bid Log + Upcoming Shortlisted Lots */}
        <aside className="space-y-6 lg:col-span-4">
          {/* Current Lot Bid Trail */}
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-100">Current Lot Bid Trail</h2>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {state.bidHistory.length} bids
              </span>
            </div>
            {state.bidHistory.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No bids placed yet on this lot. Opening bid starts at {PLAYER_BASE_POINTS} PTS.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80 max-h-60 overflow-y-auto">
                {state.bidHistory
                  .slice()
                  .reverse()
                  .map((b, idx) => {
                    const t = VPL_TEAM_MAP[b.teamId];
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

          {/* Up Next in 115-Player Auction Queue */}
          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-100">Up Next in Auction Pool</h2>
              <span className="text-xs text-slate-400 tabular-nums">
                {pendingCount} pending
              </span>
            </div>
            {upcomingLots.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-500">
                End of auction shortlist reached.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {upcomingLots.map(({ index, playerId }) => {
                  const p = VPL_PLAYER_MAP[playerId];
                  if (!p) return null;
                  return (
                    <li
                      key={playerId}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-200">
                          <span className="mr-1.5 font-mono text-xs text-slate-500">
                            #{index + 1}
                          </span>
                          {p.name}
                        </div>
                        <div className="text-xs text-slate-400">
                          {p.role} · {p.tier} · Base {p.basePoints} PTS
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

          {/* Live Room Activity Feed */}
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
