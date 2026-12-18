import React from 'react';
import { Ban, CheckCircle2, Gavel } from 'lucide-react';

interface LotStatusStampProps {
  status: 'sold' | 'unsold';
  teamShortCode?: string;
  price?: number;
  size?: 'md' | 'lg';
}

export const LotStatusStamp: React.FC<LotStatusStampProps> = ({
  status,
  teamShortCode,
  price,
  size = 'md',
}) => {
  const isLg = size === 'lg';

  if (status === 'sold') {
    return (
      <div
        className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden bg-emerald-950/35 backdrop-blur-[1px]"
        aria-live="polite"
      >
        {/* Brief emerald impact flash */}
        <div className="animate-vpl-sold-flash absolute inset-0 bg-emerald-400/25" />

        {/* Expanding emerald shockwave ring */}
        <div
          className={`animate-vpl-shockwave absolute rounded-full border-2 border-emerald-400/80 ${
            isLg ? 'h-48 w-48' : 'h-36 w-36'
          }`}
        />

        {/* Corner celebration sparkles */}
        <span className="animate-vpl-spark absolute left-6 top-6 h-2.5 w-2.5 rounded-full bg-emerald-300 shadow-[0_0_10px_#34d399]" />
        <span className="animate-vpl-spark absolute right-6 top-8 h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_10px_#fcd34d]" />
        <span className="animate-vpl-spark absolute bottom-7 left-8 h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_10px_#fcd34d]" />
        <span className="animate-vpl-spark absolute bottom-6 right-6 h-2.5 w-2.5 rounded-full bg-emerald-300 shadow-[0_0_10px_#34d399]" />

        {/* Animated Green SOLD OUT Rubber Stamp */}
        <div
          className={`animate-vpl-stamp-sold relative rounded-xl border-[3px] border-emerald-400 bg-emerald-950/92 text-center select-none ${
            isLg ? 'px-6 py-3.5' : 'px-4 py-2.5'
          }`}
        >
          <div
            className={`rounded-lg border border-dashed border-emerald-300/75 ${
              isLg ? 'px-4 py-2' : 'px-3 py-1.5'
            }`}
          >
            <div className="flex items-center justify-center gap-1.5 text-emerald-300">
              <Gavel className={isLg ? 'h-5 w-5 text-emerald-400' : 'h-4 w-4 text-emerald-400'} />
              <span
                className={`font-display font-black uppercase tracking-[0.16em] text-emerald-300 drop-shadow-[0_2px_8px_rgba(16,185,129,0.65)] ${
                  isLg ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'
                }`}
              >
                SOLD OUT
              </span>
              <CheckCircle2
                className={isLg ? 'h-5 w-5 text-emerald-400' : 'h-4 w-4 text-emerald-400'}
              />
            </div>

            {(teamShortCode || typeof price === 'number') && (
              <div
                className={`mt-1 flex items-center justify-center gap-2 font-mono font-bold uppercase tracking-wider text-emerald-100/95 tabular-nums ${
                  isLg ? 'text-sm' : 'text-xs'
                }`}
              >
                {teamShortCode && <span>{teamShortCode}</span>}
                {teamShortCode && typeof price === 'number' && price > 0 && (
                  <span aria-hidden="true" className="text-emerald-400">
                    ·
                  </span>
                )}
                {typeof price === 'number' && price > 0 && <span>{price} PTS</span>}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden bg-slate-950/50 backdrop-blur-[1px]"
      aria-live="polite"
    >
      {/* Expanding rose-red shockwave ring */}
      <div
        className={`animate-vpl-shockwave absolute rounded-full border-2 border-rose-500/75 ${
          isLg ? 'h-44 w-44' : 'h-32 w-32'
        }`}
      />

      {/* Animated UNSOLD Rubber Stamp */}
      <div
        className={`animate-vpl-stamp-unsold relative rounded-xl border-[3px] border-rose-500 bg-rose-950/92 text-center shadow-[0_0_26px_rgba(244,63,94,0.45)] select-none ${
          isLg ? 'px-6 py-3.5' : 'px-4 py-2.5'
        }`}
      >
        <div
          className={`rounded-lg border border-dashed border-rose-400/70 ${
            isLg ? 'px-4 py-2' : 'px-3 py-1.5'
          }`}
        >
          <div className="flex items-center justify-center gap-2 text-rose-300">
            <Ban className={isLg ? 'h-6 w-6 text-rose-400' : 'h-4 w-4 text-rose-400'} />
            <span
              className={`font-display font-black uppercase tracking-[0.2em] text-rose-300 drop-shadow-[0_2px_8px_rgba(244,63,94,0.55)] ${
                isLg ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'
              }`}
            >
              UNSOLD
            </span>
          </div>
          <div
            className={`mt-1 font-mono font-semibold uppercase tracking-widest text-rose-200/85 ${
              isLg ? 'text-xs' : 'text-[10px]'
            }`}
          >
            Passed to Queue
          </div>
        </div>
      </div>
    </div>
  );
};
