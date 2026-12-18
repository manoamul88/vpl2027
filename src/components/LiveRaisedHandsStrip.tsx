import { useEffect, useState } from 'react';
import { Hand, X } from 'lucide-react';
import type { LotStatus, VplTeam } from '../shared/types.ts';

interface TeamCrestObjectProps {
  team: VplTeam;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export function TeamCrestObject({ team, size = 'md' }: TeamCrestObjectProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [team.logoUrl]);

  const sizeClass =
    size === 'xs'
      ? 'h-5 w-5 rounded text-[9px]'
      : size === 'sm'
        ? 'h-7 w-7 rounded-md text-[10px]'
        : size === 'lg'
          ? 'h-12 w-12 rounded-lg text-sm'
          : 'h-9 w-9 rounded-md text-xs';

  if (team.logoUrl && !failed) {
    return (
      <img
        src={team.logoUrl}
        alt={team.shortCode}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} shrink-0 border border-slate-700 bg-slate-950 object-cover`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} flex shrink-0 items-center justify-center font-bold text-white border border-white/15`}
      style={{ backgroundColor: team.primaryColor }}
    >
      {team.shortCode}
    </span>
  );
}

interface LiveRaisedHandsStripProps {
  teams: VplTeam[];
  raisedHandTeamIds?: string[];
  highestBidderTeamId: string | null;
  currentBid: number;
  lotStatus: LotStatus;
  size?: 'md' | 'lg';
  editable?: boolean;
  onToggleTeam?: (teamId: string) => void;
  onClearAll?: () => void;
  onInspectTeam?: (teamId: string) => void;
}

export function LiveRaisedHandsStrip({
  teams,
  raisedHandTeamIds = [],
  highestBidderTeamId,
  currentBid,
  lotStatus,
  size = 'md',
  editable = false,
  onToggleTeam,
  onClearAll,
  onInspectTeam,
}: LiveRaisedHandsStripProps) {
  const isFinalized = lotStatus === 'sold' || lotStatus === 'unsold' || lotStatus === 'completed';

  const teamLookup = new Map(teams.map((t) => [t.id, t]));
  const orderedIds: string[] = [];
  if (highestBidderTeamId && raisedHandTeamIds.includes(highestBidderTeamId)) {
    orderedIds.push(highestBidderTeamId);
  }
  for (const tid of raisedHandTeamIds) {
    if (!orderedIds.includes(tid) && teamLookup.has(tid)) {
      orderedIds.push(tid);
    }
  }

  if (isFinalized && orderedIds.length === 0) {
    return null;
  }

  const isLarge = size === 'lg';

  return (
    <div
      className={`rounded-lg border border-slate-800 bg-[#0B1120] ${
        isLarge ? 'px-5 py-4' : 'px-4 py-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Hand
            className={`${isLarge ? 'h-4 w-4' : 'h-3.5 w-3.5'} ${
              orderedIds.length > 0 ? 'animate-vpl-hand-wave text-amber-400' : 'text-slate-500'
            }`}
          />
          <span
            className={`${
              isLarge ? 'text-sm' : 'text-xs'
            } font-semibold text-slate-200`}
          >
            Teams Raising Hands / Bidding Live
          </span>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            · {orderedIds.length} active
          </span>
        </div>

        {editable && orderedIds.length > 0 && onClearAll && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs font-medium text-slate-400 transition-colors hover:text-amber-300 whitespace-nowrap"
          >
            Lower All Hands
          </button>
        )}
      </div>

      {orderedIds.length === 0 ? (
        <p className={`mt-2 ${isLarge ? 'text-sm' : 'text-xs'} text-slate-500`}>
          {editable
            ? 'Click "Raise Hand" on any franchise paddle below (or place a bid) to display their team logo live on stage.'
            : 'No franchises currently raising hands on this lot.'}
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2.5">
          {orderedIds.map((teamId) => {
            const team = teamLookup.get(teamId);
            if (!team) return null;
            const isLeader = highestBidderTeamId === team.id;

            return (
              <div
                key={team.id}
                className={`animate-vpl-paddle-lift flex items-center gap-2.5 rounded-lg border transition-colors ${
                  isLarge ? 'px-3.5 py-2.5' : 'px-3 py-2'
                } ${
                  isLeader
                    ? 'border-amber-500/80 bg-amber-500/15'
                    : 'border-slate-700 bg-slate-900/90'
                }`}
              >
                <div className="relative flex items-center">
                  <TeamCrestObject team={team} size={isLarge ? 'lg' : 'md'} />
                  <span
                    aria-hidden="true"
                    className={`-ml-2 -mt-5 flex items-center justify-center rounded-full border shadow-sm ${
                      isLarge ? 'h-6 w-6' : 'h-5 w-5'
                    } ${
                      isLeader
                        ? 'border-amber-300 bg-amber-500 text-slate-950'
                        : 'border-slate-600 bg-slate-800 text-amber-300'
                    }`}
                  >
                    <Hand className="h-3 w-3 animate-vpl-hand-wave" />
                  </span>
                </div>

                <div className="min-w-0">
                  {onInspectTeam ? (
                    <button
                      type="button"
                      onClick={() => onInspectTeam(team.id)}
                      className={`block truncate text-left font-semibold text-white hover:text-amber-300 ${
                        isLarge ? 'text-base' : 'text-xs'
                      }`}
                    >
                      {team.name}
                    </button>
                  ) : (
                    <div
                      className={`truncate font-semibold text-white ${
                        isLarge ? 'text-base' : 'text-xs'
                      }`}
                    >
                      {team.name}
                    </div>
                  )}
                  <div
                    className={`font-mono tabular-nums ${
                      isLarge ? 'text-xs' : 'text-[11px]'
                    } ${isLeader ? 'font-semibold text-amber-300' : 'text-slate-400'}`}
                  >
                    {isLeader && currentBid > 0
                      ? `Leading Bid · ${currentBid} PTS`
                      : `${team.shortCode} · Hand Raised`}
                  </div>
                </div>

                {editable && onToggleTeam && (
                  <button
                    type="button"
                    onClick={() => onToggleTeam(team.id)}
                    title={`Lower ${team.name} hand`}
                    aria-label={`Lower ${team.name} hand`}
                    className="ml-1 rounded p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
