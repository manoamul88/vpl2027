import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { VPL_CREST_IMAGE } from '../lib/auctionMath.ts';
import { PLAYER_BASE_POINTS, TEAM_TOTAL_BUDGET } from '../shared/vplData.ts';

interface AdminLoginPageProps {
  mode: 'login' | 'setup';
  onAuthenticated: (token: string, username: string) => void;
}

export function AdminLoginPage({ mode, onAuthenticated }: AdminLoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [crestFailed, setCrestFailed] = useState(false);

  const isSetup = mode === 'setup';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedUser = username.trim();
    if (!trimmedUser) {
      setError('Please enter the administrator username.');
      return;
    }
    if (!password) {
      setError('Please enter the administrator password.');
      return;
    }
    if (isSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: trimmedUser,
          password,
        }),
      });
      const payload = (await resp.json()) as {
        ok?: boolean;
        token?: string;
        username?: string;
        error?: string;
      };
      if (!resp.ok || !payload.token || !payload.username) {
        throw new Error(payload.error || 'Authentication failed. Check your username and password.');
      }
      onAuthenticated(payload.token, payload.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[radial-gradient(ellipse_at_top,_rgba(245,158,11,0.10),_#0B1120_65%)] px-6 py-10 text-slate-100">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-slate-800 bg-[#0F172A] shadow-2xl lg:grid-cols-12">
        {/* Left Identity & League Summary Column */}
        <div className="flex flex-col justify-between border-b border-slate-800 bg-[#0B1120]/90 p-8 lg:col-span-6 lg:border-b-0 lg:border-r lg:p-10">
          <div>
            <div className="flex items-center gap-3.5">
              {!crestFailed ? (
                <img
                  src={VPL_CREST_IMAGE}
                  alt="VPL Crest"
                  referrerPolicy="no-referrer"
                  onError={() => setCrestFailed(true)}
                  className="h-12 w-12 rounded-xl border border-slate-700 bg-black object-contain"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500 font-display text-sm font-bold text-slate-950">
                  VPL
                </span>
              )}
              <div>
                <div className="text-xs font-medium text-amber-400">Official Auction Console</div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                  Vaniyambadi Premier League
                </h1>
              </div>
            </div>

            <h2 className="mt-8 font-display text-3xl font-bold tracking-tight text-white text-balance sm:text-4xl">
              Administrator Access Required
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Sign in to manage the live auction floor, track the 20 franchise squads, upload player
              rosters or photos, and launch the HDMI Big Screen broadcast display.
            </p>
          </div>

          <div className="mt-8 divide-y divide-slate-800 border-t border-slate-800 text-sm">
            <div className="flex items-center justify-between py-3.5">
              <span className="text-slate-400">Franchise Teams</span>
              <span className="font-mono font-semibold text-white tabular-nums">
                20 Teams · {TEAM_TOTAL_BUDGET} PTS Purse
              </span>
            </div>
            <div className="flex items-center justify-between py-3.5">
              <span className="text-slate-400">Live Auction Pool</span>
              <span className="font-mono font-semibold text-white tabular-nums">
                115 Players · {PLAYER_BASE_POINTS} PTS Base
              </span>
            </div>
            <div className="flex items-center justify-between py-3.5">
              <span className="text-slate-400">Console Features</span>
              <span className="font-medium text-slate-200">Bidding · Squads · Excel · Stage</span>
            </div>
          </div>
        </div>

        {/* Right Login / First-Run Setup Form Column */}
        <div className="flex flex-col justify-center p-8 lg:col-span-6 lg:p-10">
          <div className="flex items-center gap-2.5 text-amber-400">
            {isSetup ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            <span className="text-xs font-semibold tracking-wide">
              {isSetup ? 'Initial Admin Setup' : 'Admin Sign In'}
            </span>
          </div>

          <h3 className="mt-2 font-display text-2xl font-bold text-white">
            {isSetup ? 'Set League Admin Credentials' : 'Sign in to VPL Console'}
          </h3>
          <p className="mt-1.5 text-sm text-slate-400">
            {isSetup
              ? 'Create the administrator username and password to secure the auction room for this server.'
              : 'Enter your administrator username and password to access the auction controls.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-username" className="block text-xs font-medium text-slate-300">
                Username
              </label>
              <input
                id="admin-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter admin username"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="admin-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] py-3 pl-4 pr-11 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="admin-confirm-password"
                  className="block text-xs font-medium text-slate-300"
                >
                  Confirm Password
                </label>
                <input
                  id="admin-confirm-password"
                  name="confirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter admin password"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 w-full rounded-lg bg-amber-500 px-4 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
            >
              {submitting
                ? isSetup
                  ? 'Saving Admin Access...'
                  : 'Signing in...'
                : isSetup
                  ? 'Save & Enter Auction Console'
                  : 'Sign In to Admin Console'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
