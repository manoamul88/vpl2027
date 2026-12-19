import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Hand,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  Pause,
  X,
} from 'lucide-react';
import type { AuctionState } from '../shared/types.ts';
import { PLAYER_BASE_POINTS, TEAM_TOTAL_BUDGET } from '../shared/vplData.ts';
import { buildTeamMap, getPlayersMap, getTeamsList } from '../shared/stateHelpers.ts';
import {
  INITIAL_LOT_CLOCK_SECONDS,
  MIN_SQUAD_QUOTA,
  VPL_CREST_IMAGE,
  formatAuctionClock,
  getPlayerPortrait,
} from '../lib/auctionMath.ts';
import type { ConnectionStatus } from '../hooks/useAuctionSocket.ts';
import { LiveRaisedHandsStrip, TeamCrestObject } from './LiveRaisedHandsStrip.tsx';
import { LotStatusStamp } from './LotStatusStamp.tsx';

interface BroadcastStageProps {
  state: AuctionState;
  connectionStatus: ConnectionStatus;
  clockOffsetMs: number;
  isStandaloneScreen: boolean;
  onExitBroadcast: () => void;
}

type SlideView = 'lot' | 'standings' | 'signings';

export function BroadcastStage({
  state,
  connectionStatus,
  clockOffsetMs,
  isStandaloneScreen,
  onExitBroadcast,
}: BroadcastStageProps) {
  const [activeSlide, setActiveSlide] = useState<SlideView>('lot');
  const [autoCycle, setAutoCycle] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showHdmiHelp, setShowHdmiHelp] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const teams = useMemo(() => getTeamsList(state), [state]);
  const teamMap = useMemo(() => buildTeamMap(state), [state]);
  const playersMap = useMemo(() => getPlayersMap(state), [state]);

  const currentPlayer = state.currentPlayerId ? playersMap[state.currentPlayerId] : null;
  const homeTeam = currentPlayer ? teamMap[currentPlayer.homeTeamId] : null;
  const leadingTeam = state.highestBidderTeamId ? teamMap[state.highestBidderTeamId] : null;
  const minBasePoints = Math.max(
    PLAYER_BASE_POINTS,
    currentPlayer?.basePoints ?? PLAYER_BASE_POINTS
  );

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setImgFailed(false);
  }, [state.currentPlayerId, currentPlayer?.photoUrl]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Automatically lock back onto Live Lot slide whenever bidding or hammer happens
  useEffect(() => {
    if (state.lotStatus === 'live' || state.lotStatus === 'sold') {
      setActiveSlide('lot');
    }
  }, [state.lotStatus, state.currentPlayerId, state.currentBid]);

  // Optional auto-slide rotation when idle/between lots
  useEffect(() => {
    if (!autoCycle) return;
    if (state.lotStatus === 'live') return;
    const order: SlideView[] = ['lot', 'standings', 'signings'];
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }, 8000);
    return () => clearInterval(timer);
  }, [autoCycle, state.lotStatus]);

  const remainingSeconds = useMemo(() => {
    if (state.lotStatus === 'paused') return state.remainingSecondsOnPause ?? 0;
    if (state.lotStatus !== 'live' || state.lotEndsAt === null) return 0;
    return Math.max(0, Math.ceil((state.lotEndsAt - (nowMs + clockOffsetMs)) / 1000));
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
    const ms = Math.max(0, state.lotEndsAt - (nowMs + clockOffsetMs));
    return Math.min(100, (ms / (totalClockSeconds * 1000)) * 100);
  }, [state.lotStatus, state.lotEndsAt, state.remainingSecondsOnPause, totalClockSeconds, nowMs, clockOffsetMs]);

  const soldCount = Object.keys(state.soldRecords).length;

  const topSignings = useMemo(() => {
    return Object.values(state.soldRecords)
      .slice()
      .sort((a, b) => b.price - a.price || b.timestamp - a.timestamp)
      .slice(0, 10)
      .map((rec) => ({
        rec,
        player: playersMap[rec.playerId],
        team: teamMap[rec.teamId],
      }))
      .filter((x) => Boolean(x.player && x.team));
  }, [state.soldRecords, playersMap, teamMap]);

  const screenUrl = useMemo(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('screen', '1');
    return url.toString();
  }, []);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if browser blocks fullscreen outside gesture
    }
  }

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(screenUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[radial-gradient(ellipse_at_top,_rgba(245,158,11,0.12),_#070B14_60%)] text-slate-100">
      {/* Broadcast Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 bg-[#070B14]/85 px-6 py-4 backdrop-blur-sm">
        <div className="flex items-center gap-4">
          <img
            src={VPL_CREST_IMAGE}
            alt="Vaniyambadi Premier League"
            referrerPolicy="no-referrer"
            className="h-11 w-11 rounded-lg border border-amber-500/40 bg-black object-contain"
          />
          <div>
            <div className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
              Vaniyambadi Premier League
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <span
                  className={`h-2 w-2 rounded-full ${
                    connectionStatus === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                Live Broadcast
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Lot #{state.currentLotIndex + 1} of {state.auctionPoolIds.length}
              </span>
              <span aria-hidden="true">·</span>
              <span>Drafted {soldCount} Players</span>
            </div>
          </div>
        </div>

        {/* Slide Switcher & Projector Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 p-1">
            {(
              [
                { id: 'lot', label: 'Live Lot' },
                { id: 'standings', label: `${teams.length} Teams Board` },
                { id: 'signings', label: 'Top Signings' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSlide(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeSlide === tab.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAutoCycle((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              autoCycle
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
            }`}
          >
            {autoCycle ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            Auto-Slides
          </button>

          <button
            type="button"
            onClick={() => setShowHdmiHelp(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300 whitespace-nowrap"
          >
            <Monitor className="h-3.5 w-3.5" />
            HDMI / Projector Guide
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                Exit Fullscreen
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                Fullscreen
              </>
            )}
          </button>

          {!isStandaloneScreen && (
            <button
              type="button"
              onClick={onExitBroadcast}
              className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white whitespace-nowrap"
            >
              Back to Console
            </button>
          )}
        </div>
      </header>

      {/* Main Broadcast Stage Canvas */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center px-8 py-6">
        {activeSlide === 'lot' && (
          <div className="relative">
            {currentPlayer ? (
              <div
                key={currentPlayer.id}
                className={`relative grid grid-cols-1 items-center gap-8 rounded-2xl border bg-[#0F172A]/90 p-8 shadow-2xl transition-all duration-300 lg:grid-cols-12 ${
                  state.lotStatus === 'sold'
                    ? 'border-emerald-500/75 shadow-[0_0_48px_rgba(16,185,129,0.24)]'
                    : state.lotStatus === 'unsold'
                      ? 'animate-vpl-unsold-shake border-rose-500/65 shadow-[0_0_32px_rgba(244,63,94,0.16)]'
                      : 'border-slate-800/90'
                }`}
              >
                {/* Giant Player Portrait */}
                <div className="lg:col-span-4">
                  <div
                    className={`relative aspect-square w-full overflow-hidden rounded-2xl border bg-slate-900 shadow-xl transition-colors duration-300 ${
                      state.lotStatus === 'sold'
                        ? 'border-emerald-500/80'
                        : state.lotStatus === 'unsold'
                          ? 'border-rose-500/70'
                          : 'border-slate-700/80'
                    }`}
                  >
                    {!imgFailed ? (
                      <img
                        src={getPlayerPortrait(currentPlayer)}
                        alt={currentPlayer.name}
                        referrerPolicy="no-referrer"
                        onError={() => setImgFailed(true)}
                        className={`h-full w-full object-cover object-top transition-all duration-300 ${
                          state.lotStatus === 'unsold' ? 'grayscale opacity-75' : ''
                        }`}
                      />
                    ) : (
                      <div
                        className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 transition-all duration-300 ${
                          state.lotStatus === 'unsold' ? 'grayscale opacity-75' : ''
                        }`}
                      >
                        <span className="font-display text-5xl font-bold text-amber-400">
                          {currentPlayer.name
                            .split(' ')
                            .map((w) => w[0])
                            .join('')}
                        </span>
                      </div>
                    )}

                    {(state.lotStatus === 'sold' || state.lotStatus === 'unsold') && (
                      <LotStatusStamp
                        key={`${currentPlayer.id}-${state.lotStatus}`}
                        status={state.lotStatus}
                        teamShortCode={leadingTeam?.shortCode}
                        price={state.currentBid}
                        size="lg"
                      />
                    )}
                  </div>
                </div>

                {/* Big-Screen Identity, Basic Profile & Bid Stage */}
                <div className="flex flex-col justify-between space-y-6 lg:col-span-8">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-amber-400 tabular-nums">
                        Lot #{state.currentLotIndex + 1} · Serial No.{' '}
                        {currentPlayer.serialNumber || `#${state.currentLotIndex + 1}`}
                      </div>
                      <h1 className="mt-2 font-display text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
                        {currentPlayer.name}
                      </h1>
                      <p className="mt-2 text-lg text-slate-300">
                        {homeTeam?.name ?? currentPlayer.homeTeamId} · {currentPlayer.role}
                      </p>
                    </div>

                    {/* Broadcast Clock */}
                    <div className="text-right">
                      <div className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#070B14] px-5 py-3 font-mono text-4xl font-bold tabular-nums text-white">
                        <Clock
                          className={`h-7 w-7 ${
                            remainingSeconds <= 4 && state.lotStatus === 'live'
                              ? 'text-red-400'
                              : 'text-amber-400'
                          }`}
                        />
                        <span>
                          {state.lotStatus === 'live' || state.lotStatus === 'paused'
                            ? formatAuctionClock(remainingSeconds)
                            : state.lotStatus === 'sold'
                              ? 'SOLD'
                              : state.lotStatus === 'unsold'
                                ? 'PASS'
                                : 'READY'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Player Auction Details */}
                  <div className="grid grid-cols-2 gap-6 border-y border-slate-800 py-5 sm:grid-cols-4">
                    <div>
                      <div className="text-xs text-slate-400">Serial Number</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                        {currentPlayer.serialNumber || `#${state.currentLotIndex + 1}`}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Home Team Name</div>
                      <div className="mt-1 text-lg font-semibold text-white">
                        {homeTeam?.name ?? currentPlayer.homeTeamId}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Playing Role</div>
                      <div className="mt-1 text-lg font-semibold text-white">
                        {currentPlayer.role}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Base Points</div>
                      <div className="mt-1 font-mono text-lg font-semibold text-amber-400 tabular-nums">
                        {minBasePoints} PTS
                      </div>
                    </div>
                  </div>

                  {/* Clock Progress Bar */}
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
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

                  {/* Giant Current Bid + Leading Franchise Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-6 rounded-xl border border-slate-800 bg-[#070B14] px-6 py-5">
                    <div>
                      <div className="text-sm text-slate-400">
                        {state.lotStatus === 'sold'
                          ? 'Final Hammer Price'
                          : state.currentBid === 0
                            ? 'Opening Bid'
                            : 'Current Bid'}
                      </div>
                      <div className="mt-1 font-display text-5xl font-extrabold text-amber-400 tabular-nums sm:text-6xl">
                        {state.currentBid === 0 ? `${minBasePoints} PTS` : `${state.currentBid} PTS`}
                      </div>
                    </div>

                    {leadingTeam ? (
                      <div className="flex items-center gap-4 rounded-xl border border-slate-700 bg-slate-900/90 px-5 py-3.5">
                        {leadingTeam.logoUrl ? (
                          <img
                            src={leadingTeam.logoUrl}
                            alt={leadingTeam.shortCode}
                            referrerPolicy="no-referrer"
                            className="h-14 w-14 rounded-lg border border-slate-700 object-cover"
                          />
                        ) : (
                          <span
                            className="flex h-14 w-14 items-center justify-center rounded-lg text-lg font-bold text-white"
                            style={{ backgroundColor: leadingTeam.primaryColor }}
                          >
                            {leadingTeam.shortCode}
                          </span>
                        )}
                        <div>
                          <div className="text-xs text-slate-400">
                            {state.lotStatus === 'sold' ? 'Winning Franchise' : 'Highest Bidder'}
                          </div>
                          <div className="font-display text-2xl font-bold text-white">
                            {leadingTeam.name}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-lg text-slate-400">
                        {state.lotStatus === 'unsold'
                          ? 'No bids placed — Unsold'
                          : `Waiting for opening ${minBasePoints} PTS bid`}
                      </div>
                    )}
                  </div>

                  <LiveRaisedHandsStrip
                    teams={teams}
                    raisedHandTeamIds={state.raisedHandTeamIds}
                    highestBidderTeamId={state.highestBidderTeamId}
                    currentBid={state.currentBid}
                    lotStatus={state.lotStatus}
                    size="lg"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-800 bg-[#0F172A]/90 p-12 text-center">
                <h1 className="font-display text-4xl font-bold text-white">
                  Vaniyambadi Premier League Auction Complete
                </h1>
                <p className="mt-3 text-lg text-slate-400">
                  {soldCount} players drafted across {teams.length} franchises.
                </p>
              </div>
            )}
          </div>
        )}

        {activeSlide === 'standings' && (
          <section className="space-y-4">
            <div className="flex items-baseline justify-between">
              <h1 className="font-display text-3xl font-bold text-white">
                20 Franchises — Live Purse &amp; Squad Board
              </h1>
              <span className="text-sm text-slate-400 tabular-nums">
                {soldCount} / {state.auctionPoolIds.length} Drafted
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 lg:grid-cols-5">
              {teams.map((team) => {
                const snap = state.teamBudgets[team.id];
                const remaining = snap?.remainingBudget ?? team.totalBudget;
                const count = snap?.playerIds.length ?? 0;
                const budgetPct = Math.min(
                  100,
                  Math.round((remaining / (team.totalBudget || TEAM_TOTAL_BUDGET)) * 100)
                );

                return (
                  <div
                    key={team.id}
                    className="rounded-xl border border-slate-800 bg-[#0F172A]/90 p-4"
                  >
                    <div className="flex items-center gap-2.5">
                      {team.logoUrl ? (
                        <img
                          src={team.logoUrl}
                          alt={team.shortCode}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded-md border border-slate-700 object-cover"
                        />
                      ) : (
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white"
                          style={{ backgroundColor: team.primaryColor }}
                        >
                          {team.shortCode}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-white">{team.name}</div>
                        <div className="text-xs text-slate-400 tabular-nums">
                          Squad: {count} / {MIN_SQUAD_QUOTA} min
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex items-baseline justify-between">
                      <span className="font-mono text-lg font-bold text-amber-400 tabular-nums">
                        {remaining} PTS
                      </span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        {budgetPct}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-amber-500"
                        style={{ width: `${budgetPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {activeSlide === 'signings' && (
          <section className="space-y-5">
            <div className="flex items-baseline justify-between">
              <h1 className="font-display text-3xl font-bold text-white">
                Top Auction Signings
              </h1>
              <span className="text-sm text-slate-400 tabular-nums">
                {soldCount} total players drafted
              </span>
            </div>

            {topSignings.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#0F172A]/90 p-12 text-center text-slate-400">
                Signings will appear here live as players are hammered sold on the auction stage.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {topSignings.map(({ rec, player, team }, idx) => (
                  <div
                    key={rec.playerId}
                    className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0F172A]/90 p-4"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span className="font-mono text-xl font-bold text-slate-500 tabular-nums">
                        #{idx + 1}
                      </span>
                      <img
                        src={getPlayerPortrait(player)}
                        alt={player.name}
                        referrerPolicy="no-referrer"
                        className="h-14 w-14 shrink-0 rounded-lg border border-slate-700 object-cover object-top"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-display text-lg font-bold text-white">
                          {player.name}
                        </div>
                        <div className="text-xs text-slate-400">
                          {player.role} · Drafted by {team.name} ({team.shortCode})
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-2xl font-bold text-amber-400 tabular-nums">
                        {rec.price} PTS
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Bottom Live 20-Team Ticker */}
      <footer className="border-t border-slate-800/80 bg-[#070B14]/90 px-6 py-3">
        <div className="mx-auto flex max-w-[1440px] items-center gap-4 overflow-x-auto text-xs tabular-nums">
          {teams.map((team) => {
            const snap = state.teamBudgets[team.id];
            const isLeading = state.highestBidderTeamId === team.id;
            const isHandRaised = (state.raisedHandTeamIds ?? []).includes(team.id);
            return (
              <div
                key={team.id}
                className={`flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-1.5 transition-colors ${
                  isLeading
                    ? 'border-amber-500 bg-amber-500/15 text-white'
                    : isHandRaised
                      ? 'border-sky-400/75 bg-sky-500/15 text-white'
                      : 'border-slate-800 bg-slate-900/60 text-slate-300'
                }`}
              >
                <TeamCrestObject team={team} size="xs" />
                <span className="text-[11px] font-bold text-white">{team.shortCode}</span>
                {isHandRaised && (
                  <Hand className="h-3.5 w-3.5 animate-vpl-hand-wave text-amber-400" />
                )}
                <span className="font-mono font-semibold text-amber-400">
                  {snap?.remainingBudget ?? team.totalBudget}
                </span>
                <span className="text-slate-500">({snap?.playerIds.length ?? 0})</span>
              </div>
            );
          })}
        </div>
      </footer>

      {/* HDMI / Projector Setup Guide Modal */}
      {showHdmiHelp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hdmi-guide-title"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-800 bg-[#111827] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <Monitor className="h-5 w-5 text-amber-400" />
                <h2 id="hdmi-guide-title" className="text-lg font-semibold text-white">
                  How to Present on a Big Screen (HDMI / Projector)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowHdmiHelp(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Close guide"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-6 text-sm text-slate-300">
              <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-4">
                <div className="font-semibold text-white">
                  1. Extended Display Setup (Recommended for Live Venue)
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Connect your laptop to the TV or Projector via HDMI, then set your display mode to{' '}
                  <strong className="text-slate-200">Extend these displays</strong> (Windows:
                  Win + P → Extend · Mac: System Settings → Displays → Use as Extended Display).
                  Open the Projector Screen link below in a new tab, drag that window onto the
                  projector screen, and click <strong className="text-slate-200">Fullscreen</strong>{' '}
                  (or press F11). Keep your main laptop screen on the{' '}
                  <strong className="text-slate-200">Auction Floor</strong> to place bids and hammer
                  players — both screens stay synced automatically in real time.
                </p>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-4">
                <div className="font-semibold text-white">
                  2. Separate Projector Screen Link
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="flex-1 truncate rounded border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-amber-300">
                    {screenUrl}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Link
                      </>
                    )}
                  </button>
                  <a
                    href={screenUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Window
                  </a>
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-4">
                <div className="font-semibold text-white">
                  3. Duplicate / Mirror Display Setup
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  If mirroring your laptop directly onto a single projector, click{' '}
                  <strong className="text-slate-200">Fullscreen</strong> in this Big Screen view, or
                  run the Auctioneer console on your phone/tablet using the same URL while the
                  laptop drives the HDMI projector.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
