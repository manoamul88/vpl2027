import { useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  Phone,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { VPL_CREST_IMAGE } from '../lib/auctionMath.ts';
import {
  PLAYER_BASE_POINTS,
  TEAM_TOTAL_BUDGET,
  VPL_PLAYERS,
  VPL_TEAMS,
} from '../shared/vplData.ts';
import type { UserSessionRole } from '../shared/types.ts';

interface AdminLoginPageProps {
  mode: 'login' | 'setup';
  onAuthenticated: (token: string, username: string, role: UserSessionRole) => void;
}

type PortalOption = 'viewer' | 'admin';
type ViewerAuthTab = 'signin' | 'register';

export function AdminLoginPage({ mode, onAuthenticated }: AdminLoginPageProps) {
  const [portalOption, setPortalOption] = useState<PortalOption>('viewer');
  const [viewerTab, setViewerTab] = useState<ViewerAuthTab>('signin');

  // General user fields
  const [viewerIdentifier, setViewerIdentifier] = useState('');
  const [viewerRegUsername, setViewerRegUsername] = useState('');
  const [viewerMobile, setViewerMobile] = useState('');
  const [viewerPassword, setViewerPassword] = useState('');
  const [viewerConfirmPassword, setViewerConfirmPassword] = useState('');

  // Admin fields
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [crestFailed, setCrestFailed] = useState(false);

  const isAdminSetup = mode === 'setup';
  const franchiseTeamsCount = VPL_TEAMS.filter(
    (team) => team.name.trim().toUpperCase() !== 'GENERAL'
  ).length;

  function switchPortal(next: PortalOption) {
    setPortalOption(next);
    setError(null);
    setShowPassword(false);
  }

  function switchViewerTab(next: ViewerAuthTab) {
    setViewerTab(next);
    setError(null);
    setShowPassword(false);
  }

  async function handleViewerSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (viewerTab === 'signin') {
      const idVal = viewerIdentifier.trim();
      if (!idVal) {
        setError('Please enter your username or mobile number.');
        return;
      }
      if (!viewerPassword) {
        setError('Please enter your password.');
        return;
      }

      setSubmitting(true);
      try {
        const resp = await fetch('/api/viewer/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: idVal, password: viewerPassword }),
        });
        const payload = (await resp.json()) as {
          token?: string;
          username?: string;
          role?: UserSessionRole;
          error?: string;
        };
        if (!resp.ok || !payload.token || !payload.username) {
          throw new Error(payload.error || 'Sign in failed. Please check your details.');
        }
        onAuthenticated(payload.token, payload.username, payload.role ?? 'viewer');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Create General User Account
    const uname = viewerRegUsername.trim();
    const mobile = viewerMobile.trim();
    if (!uname) {
      setError('Please enter a username or email address.');
      return;
    }
    const digits = mobile.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      setError('Please enter a valid 10 to 15 digit mobile number.');
      return;
    }
    if (viewerPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (viewerPassword !== viewerConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const resp = await fetch('/api/viewer/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: uname,
          mobileNumber: mobile,
          password: viewerPassword,
        }),
      });
      const payload = (await resp.json()) as {
        token?: string;
        username?: string;
        role?: UserSessionRole;
        error?: string;
      };
      if (!resp.ok || !payload.token || !payload.username) {
        throw new Error(payload.error || 'Could not create your account.');
      }
      onAuthenticated(payload.token, payload.username, payload.role ?? 'viewer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedUser = adminUsername.trim();
    if (!trimmedUser) {
      setError('Please enter the administrator username.');
      return;
    }
    if (!adminPassword) {
      setError('Please enter the administrator password.');
      return;
    }
    if (isAdminSetup && adminPassword !== adminConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isAdminSetup ? '/api/auth/setup' : '/api/auth/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: trimmedUser,
          password: adminPassword,
        }),
      });
      const payload = (await resp.json()) as {
        token?: string;
        username?: string;
        role?: UserSessionRole;
        error?: string;
      };
      if (!resp.ok || !payload.token || !payload.username) {
        throw new Error(payload.error || 'Authentication failed. Check your username and password.');
      }
      onAuthenticated(payload.token, payload.username, payload.role ?? 'admin');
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
                <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                  VPL Season 5 · Official Auction Portal
                </div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                  Vaniyambadi Premier League
                </h1>
              </div>
            </div>

            <p className="mt-5 border-l-2 border-amber-500 pl-3.5 text-sm font-medium italic text-amber-200/90">
              Vaniyambadi&apos;s Premier Cricket Carnival — Local Pride, Fierce Rivalries &amp; Live Auction Drama.
            </p>

            <h2 className="mt-6 font-display text-3xl font-bold tracking-tight text-white text-balance sm:text-4xl">
              {portalOption === 'viewer'
                ? 'Watch the Live VPL Auction Table'
                : 'Administrator Auction Control'}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              {portalOption === 'viewer'
                ? 'Follow real-time player bidding, check every updated player in the live auction table, and view team purses and drafted squads as they happen.'
                : 'Sign in with your administrator credentials to manage the live auction floor, update player rosters, sync Google Sheets, and launch the Big Screen stage.'}
            </p>
          </div>

          <div className="mt-8 divide-y divide-slate-800 border-t border-slate-800 text-sm">
            <div className="flex items-center justify-between py-3.5">
              <span className="text-slate-400">Franchise Teams</span>
              <span className="font-mono font-semibold text-white tabular-nums">
                {franchiseTeamsCount} Teams · {TEAM_TOTAL_BUDGET} PTS Purse
              </span>
            </div>
            <div className="flex items-center justify-between py-3.5">
              <span className="text-slate-400">Live Auction Pool</span>
              <span className="font-mono font-semibold text-white tabular-nums">
                {VPL_PLAYERS.length} Players · {PLAYER_BASE_POINTS} PTS Base
              </span>
            </div>
            <div className="flex items-center justify-between py-3.5">
              <span className="text-slate-400">Access Options</span>
              <span className="font-medium text-slate-200">
                General Live Viewer · Admin Console
              </span>
            </div>
          </div>
        </div>

        {/* Right Dual-Portal Login / Signup Form Column */}
        <div className="flex flex-col justify-center p-8 lg:col-span-6 lg:p-10">
          {/* Two-Option Account Role Switcher */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-[#0B1120] p-1.5">
            <button
              type="button"
              onClick={() => switchPortal('viewer')}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                portalOption === 'viewer'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Users className="h-4 w-4" />
              General User
            </button>
            <button
              type="button"
              onClick={() => switchPortal('admin')}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                portalOption === 'admin'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Lock className="h-4 w-4" />
              Admin Console
            </button>
          </div>

          {portalOption === 'viewer' ? (
            <div className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-2xl font-bold text-white">
                    {viewerTab === 'signin' ? 'General User Sign In' : 'Create Viewer Account'}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    {viewerTab === 'signin'
                      ? 'Sign in with your username, email address, or mobile number to view live bidding.'
                      : 'Register with your username or email, mobile number, and password for live auction access.'}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex border-b border-slate-800 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => switchViewerTab('signin')}
                  className={`border-b-2 px-4 py-2 transition-colors whitespace-nowrap ${
                    viewerTab === 'signin'
                      ? 'border-amber-500 text-amber-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchViewerTab('register')}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2 transition-colors whitespace-nowrap ${
                    viewerTab === 'register'
                      ? 'border-amber-500 text-amber-400'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Create Account
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleViewerSubmit} className="mt-5 space-y-4">
                {viewerTab === 'signin' ? (
                  <div>
                    <label
                      htmlFor="viewer-identifier"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Username, Email, or Mobile Number
                    </label>
                    <input
                      id="viewer-identifier"
                      type="text"
                      autoComplete="username"
                      required
                      value={viewerIdentifier}
                      onChange={(e) => setViewerIdentifier(e.target.value)}
                      placeholder="Enter username, email, or mobile number"
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label
                        htmlFor="viewer-reg-username"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Username or Email Address
                      </label>
                      <input
                        id="viewer-reg-username"
                        type="text"
                        autoComplete="username"
                        required
                        value={viewerRegUsername}
                        onChange={(e) => setViewerRegUsername(e.target.value)}
                        placeholder="Enter any username or email (e.g. name@example.com)"
                        className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="viewer-mobile"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Mobile Number
                      </label>
                      <div className="relative mt-1.5">
                        <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        <input
                          id="viewer-mobile"
                          type="tel"
                          autoComplete="tel"
                          required
                          value={viewerMobile}
                          onChange={(e) => setViewerMobile(e.target.value)}
                          placeholder="Enter 10-digit mobile number"
                          className="w-full rounded-lg border border-slate-700 bg-[#0B1120] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label
                    htmlFor="viewer-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="viewer-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={viewerTab === 'register' ? 'new-password' : 'current-password'}
                      required
                      value={viewerPassword}
                      onChange={(e) => setViewerPassword(e.target.value)}
                      placeholder={
                        viewerTab === 'register' ? 'Minimum 6 characters' : 'Enter password'
                      }
                      className="w-full rounded-lg border border-slate-700 bg-[#0B1120] py-2.5 pl-4 pr-11 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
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

                {viewerTab === 'register' && (
                  <div>
                    <label
                      htmlFor="viewer-confirm-password"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="viewer-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={viewerConfirmPassword}
                      onChange={(e) => setViewerConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 w-full rounded-lg bg-amber-500 px-4 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                >
                  {submitting
                    ? viewerTab === 'register'
                      ? 'Creating Account...'
                      : 'Signing In...'
                    : viewerTab === 'register'
                      ? 'Create Account & View Live Auction'
                      : 'Sign In to Live Auction Table'}
                </button>
              </form>
            </div>
          ) : (
            /* Admin Sign In / Setup Option */
            <div className="mt-6">
              <div className="flex items-center gap-2 text-amber-400">
                {isAdminSetup ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <Lock className="h-5 w-5" />
                )}
                <span className="text-xs font-semibold tracking-wide">
                  {isAdminSetup ? 'Initial Admin Setup' : 'Admin Sign In'}
                </span>
              </div>

              <h3 className="mt-2 font-display text-2xl font-bold text-white">
                {isAdminSetup ? 'Set League Admin Credentials' : 'Sign in to VPL Console'}
              </h3>
              <p className="mt-1.5 text-xs text-slate-400">
                {isAdminSetup
                  ? 'Create the administrator username and password to secure the auction room.'
                  : 'Enter your administrator username and password to access the full auction controls.'}
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleAdminSubmit} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="admin-username"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Administrator Username or Email
                  </label>
                  <input
                    id="admin-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    required
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    placeholder="Enter admin username or email"
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="admin-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={isAdminSetup ? 'new-password' : 'current-password'}
                      required
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Enter admin password"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B1120] py-2.5 pl-4 pr-11 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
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

                {isAdminSetup && (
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
                      value={adminConfirmPassword}
                      onChange={(e) => setAdminConfirmPassword(e.target.value)}
                      placeholder="Re-enter admin password"
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0B1120] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 w-full rounded-lg bg-amber-500 px-4 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
                >
                  {submitting
                    ? isAdminSetup
                      ? 'Saving Admin Access...'
                      : 'Signing in...'
                    : isAdminSetup
                      ? 'Save & Enter Admin Console'
                      : 'Sign In to Admin Console'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      <footer className="mx-auto mt-6 w-full max-w-5xl text-center text-xs text-slate-400">
        VPL Season 5 · Vaniyambadi Premier League — Created by{' '}
        <span className="font-semibold text-amber-400">Mano</span>
      </footer>
    </div>
  );
}
