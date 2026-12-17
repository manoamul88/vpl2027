import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FolderSync,
  LogOut,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import type { AuctionState, VplTeam } from '../shared/types.ts';
import { PLAYER_BASE_POINTS } from '../shared/vplData.ts';
import { authFetch } from '../lib/authSession.ts';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleSignIn,
  googleWorkspaceLogout,
  initGoogleWorkspaceAuth,
} from '../lib/firebase.ts';
import {
  GoogleWorkspaceAuthError,
  buildLiveExportValues,
  createSpreadsheetWithLivePlayers,
  getSpreadsheetMetadata,
  listGoogleSpreadsheets,
  parseSheetPlayerRows,
  readSheetValues,
  writeLivePlayersToSheet,
  type DriveSpreadsheetItem,
  type SpreadsheetMeta,
} from '../lib/googleSheets.ts';

interface GoogleSheetsModalProps {
  open: boolean;
  state: AuctionState;
  teams: VplTeam[];
  defaultTeamId: string;
  onClose: () => void;
}

type SyncTab = 'import' | 'export';

type PendingConfirmAction =
  | {
      kind: 'overwriteTab';
      spreadsheetId: string;
      spreadsheetTitle: string;
      sheetTitle: string;
      rowCount: number;
    }
  | {
      kind: 'createSheet';
      spreadsheetTitle: string;
      sheetTitle: string;
      rowCount: number;
    };

export function GoogleSheetsModal({
  open,
  state,
  teams,
  defaultTeamId,
  onClose,
}: GoogleSheetsModalProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<SyncTab>('import');
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [spreadsheets, setSpreadsheets] = useState<DriveSpreadsheetItem[]>([]);
  const [selectedSpreadsheetId, setSelectedSpreadsheetId] = useState<string>('');
  const [meta, setMeta] = useState<SpreadsheetMeta | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [selectedSheetTitle, setSelectedSheetTitle] = useState<string>('');
  const [sheetMatrix, setSheetMatrix] = useState<string[][]>([]);
  const [loadingValues, setLoadingValues] = useState(false);

  // Import configuration
  const [targetTeamMode, setTargetTeamMode] = useState<'column' | string>('column');
  const [importMode, setImportMode] = useState<'append' | 'replaceTeam' | 'replaceAllTeams'>('append');
  const [sendToPool, setSendToPool] = useState(false);

  // Export configuration
  const [exportFilterTeamId, setExportFilterTeamId] = useState<string>('all');
  const [newSheetTitle, setNewSheetTitle] = useState<string>(
    `VPL Auction Live Roster (${new Date().toISOString().slice(0, 10)})`
  );
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);

  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadDriveFiles = useCallback(async (token: string) => {
    setLoadingFiles(true);
    setError(null);
    try {
      const files = await listGoogleSpreadsheets(token);
      setSpreadsheets(files);
      if (files.length > 0) {
        setSelectedSpreadsheetId((prev) =>
          prev && files.some((f) => f.id === prev) ? prev : files[0].id
        );
      } else {
        setSelectedSpreadsheetId('');
        setMeta(null);
        setSelectedSheetTitle('');
        setSheetMatrix([]);
      }
    } catch (err) {
      if (err instanceof GoogleWorkspaceAuthError) {
        clearGoogleAccessToken();
        setAccessToken(null);
        setNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to list Google Sheets from Drive.');
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initGoogleWorkspaceAuth(
      (signedUser, token) => {
        setGoogleUser(signedUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSuccessMsg(null);
    setPendingConfirm(null);
    const token = getGoogleAccessToken();
    if (token) {
      setAccessToken(token);
      setNeedsAuth(false);
      setIsCheckingAuth(false);
      loadDriveFiles(token);
    }
  }, [open, loadDriveFiles]);

  // Fetch spreadsheet metadata & tabs whenever a spreadsheet is selected (never hardcode Sheet1)
  useEffect(() => {
    if (!open || !accessToken || !selectedSpreadsheetId) return;
    let cancelled = false;
    setLoadingMeta(true);
    setError(null);
    getSpreadsheetMetadata(accessToken, selectedSpreadsheetId)
      .then((m) => {
        if (cancelled) return;
        setMeta(m);
        const firstTab = m.sheets[0]?.title ?? '';
        setSelectedSheetTitle(firstTab);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof GoogleWorkspaceAuthError) {
          clearGoogleAccessToken();
          setAccessToken(null);
          setNeedsAuth(true);
        }
        setMeta(null);
        setSelectedSheetTitle('');
        setError(err instanceof Error ? err.message : 'Could not read spreadsheet tabs.');
      })
      .finally(() => {
        if (!cancelled) setLoadingMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, accessToken, selectedSpreadsheetId]);

  // Read values whenever spreadsheet & tab change
  useEffect(() => {
    if (!open || !accessToken || !selectedSpreadsheetId || !selectedSheetTitle) {
      setSheetMatrix([]);
      return;
    }
    let cancelled = false;
    setLoadingValues(true);
    setError(null);
    readSheetValues(accessToken, selectedSpreadsheetId, selectedSheetTitle)
      .then((values) => {
        if (!cancelled) setSheetMatrix(values);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof GoogleWorkspaceAuthError) {
          clearGoogleAccessToken();
          setAccessToken(null);
          setNeedsAuth(true);
        }
        setSheetMatrix([]);
        setError(err instanceof Error ? err.message : 'Could not read sheet rows.');
      })
      .finally(() => {
        if (!cancelled) setLoadingValues(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, accessToken, selectedSpreadsheetId, selectedSheetTitle]);

  const parsedRows = useMemo(
    () =>
      parseSheetPlayerRows(
        sheetMatrix,
        teams,
        targetTeamMode,
        sendToPool,
        importMode === 'replaceAllTeams'
      ),
    [sheetMatrix, teams, targetTeamMode, sendToPool, importMode]
  );

  const validRows = useMemo(() => parsedRows.filter((r) => r.valid), [parsedRows]);

  const exportValues = useMemo(
    () => buildLiveExportValues(state, exportFilterTeamId),
    [state, exportFilterTeamId]
  );

  if (!open) return null;

  async function handleGoogleConnect() {
    setIsSigningIn(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleUser(res.user);
        setAccessToken(res.accessToken);
        setNeedsAuth(false);
        // Sync Google Workspace user record into PostgreSQL users table
        await authFetch('/api/workspace/sync-user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ firebaseIdToken: res.idToken }),
        });
        await loadDriveFiles(res.accessToken);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setIsSigningIn(false);
    }
  }

  async function handleGoogleDisconnect() {
    await googleWorkspaceLogout();
    setGoogleUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setSpreadsheets([]);
    setMeta(null);
    setSheetMatrix([]);
    setPendingConfirm(null);
    setSuccessMsg(null);
  }

  async function handleImportFromSheet() {
    if (validRows.length === 0) return;
    setBusyAction(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const resp = await authFetch('/api/admin/import-players', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'google-sheets',
          mode: importMode,
          rows: validRows.map((r) => ({
            serialNumber: r.serialNumber,
            name: r.name,
            homeTeamId: r.homeTeamId,
            teamName: r.rawTeam,
            role: r.role,
            basePoints: PLAYER_BASE_POINTS,
            addToAuctionPool: r.addToAuctionPool,
          })),
        }),
      });
      const result = (await resp.json()) as {
        importedCount?: number;
        teamsUpdated?: number;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(result.error || 'Import to live database failed.');
      }
      setSuccessMsg(
        `Imported ${result.importedCount ?? validRows.length} player(s) across ${result.teamsUpdated ?? 1} team(s) directly into the live database.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import players from Google Sheet.');
    } finally {
      setBusyAction(false);
    }
  }

  async function executeConfirmedWrite() {
    if (!pendingConfirm || !accessToken) return;
    setBusyAction(true);
    setError(null);
    setSuccessMsg(null);
    try {
      if (pendingConfirm.kind === 'overwriteTab') {
        const res = await writeLivePlayersToSheet(
          accessToken,
          pendingConfirm.spreadsheetId,
          pendingConfirm.sheetTitle,
          exportValues
        );
        setSuccessMsg(
          `Synced ${res.updatedRows} row(s) to "${pendingConfirm.spreadsheetTitle}" (${pendingConfirm.sheetTitle}).`
        );
        const refreshed = await readSheetValues(
          accessToken,
          pendingConfirm.spreadsheetId,
          pendingConfirm.sheetTitle
        );
        setSheetMatrix(refreshed);
      } else {
        const created = await createSpreadsheetWithLivePlayers(
          accessToken,
          pendingConfirm.spreadsheetTitle,
          pendingConfirm.sheetTitle,
          exportValues
        );
        setSuccessMsg(
          `Created Google Sheet "${pendingConfirm.spreadsheetTitle}" with ${created.updatedRows} row(s).`
        );
        await loadDriveFiles(accessToken);
        setSelectedSpreadsheetId(created.spreadsheetId);
      }
      setPendingConfirm(null);
    } catch (err) {
      if (err instanceof GoogleWorkspaceAuthError) {
        clearGoogleAccessToken();
        setAccessToken(null);
        setNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Could not update Google Sheet.');
    } finally {
      setBusyAction(false);
    }
  }

  const activeSpreadsheet = spreadsheets.find((f) => f.id === selectedSpreadsheetId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-sheets-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <FolderSync className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 id="google-sheets-modal-title" className="text-lg font-semibold text-white">
                Google Sheets Live Sync
              </h2>
              <p className="text-xs text-slate-400">
                Browse your Google Drive spreadsheets, import rosters into the live database, or
                sync live player &amp; squad standings to Google Sheets.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close Google Sheets sync"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div className="flex-1">{error}</div>
              {needsAuth === false && accessToken && (
                <button
                  type="button"
                  onClick={() => loadDriveFiles(accessToken)}
                  className="font-semibold text-red-200 underline hover:text-white"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>{successMsg}</span>
            </div>
          )}

          {isCheckingAuth ? (
            <div className="space-y-3 py-8" aria-busy="true">
              <div className="h-12 animate-pulse rounded-lg bg-slate-800/70" />
              <div className="h-32 animate-pulse rounded-lg bg-slate-800/50" />
            </div>
          ) : needsAuth || !accessToken ? (
            /* Signed-out Connect Screen with Official Google Sign-In Button */
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-8 text-center">
              <FileSpreadsheet className="mx-auto h-10 w-10 text-emerald-400" />
              <h3 className="mt-3 font-display text-xl font-bold text-white">
                Connect Google Sheets &amp; Google Drive
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
                Sign in with your Google account to browse spreadsheets from Drive, load player
                lists directly into the VPL auction database, and export live drafted squads back to
                Sheets.
              </p>

              <div className="mt-6 flex justify-center">
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={handleGoogleConnect}
                  className="gsi-material-button inline-flex items-center gap-3 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 shadow-sm transition-colors hover:bg-slate-100 disabled:opacity-60"
                >
                  <div className="gsi-material-button-state" />
                  <div className="gsi-material-button-content-wrapper flex items-center gap-3">
                    <div className="gsi-material-button-icon h-5 w-5">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block' }}
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Connecting Google...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          ) : (
            /* Authenticated Workspace UI */
            <>
              {/* Account Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0B1120] px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5 text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span>
                    Connected Google Account:{' '}
                    <strong className="text-white">
                      {googleUser?.email || googleUser?.displayName || 'Google User'}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingFiles}
                    onClick={() => loadDriveFiles(accessToken)}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-amber-500 hover:text-amber-300"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingFiles ? 'animate-spin' : ''}`} />
                    Refresh Drive
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleDisconnect}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-red-500 hover:text-red-300"
                  >
                    <LogOut className="h-3 w-3" />
                    Disconnect
                  </button>
                </div>
              </div>

              {/* Action Mode Switcher */}
              <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('import');
                    setPendingConfirm(null);
                  }}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    activeTab === 'import'
                      ? 'bg-amber-500 text-slate-950'
                      : 'border border-slate-700 bg-[#0B1120] text-slate-300 hover:text-white'
                  }`}
                >
                  Import From Google Sheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('export');
                    setPendingConfirm(null);
                  }}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    activeTab === 'export'
                      ? 'bg-amber-500 text-slate-950'
                      : 'border border-slate-700 bg-[#0B1120] text-slate-300 hover:text-white'
                  }`}
                >
                  Sync Live Data to Google Sheet
                </button>
              </div>

              {/* Spreadsheet & Tab Selector */}
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-[#0B1120] p-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Google Drive Spreadsheet
                  </label>
                  {loadingFiles ? (
                    <div className="h-9 animate-pulse rounded-lg bg-slate-800" />
                  ) : spreadsheets.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-700 px-3 py-2 text-xs text-slate-400">
                      No spreadsheets found in Drive. Create one under Sync Live Data below.
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedSpreadsheetId}
                        onChange={(e) => {
                          setSelectedSpreadsheetId(e.target.value);
                          setPendingConfirm(null);
                        }}
                        className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      >
                        {spreadsheets.map((file) => (
                          <option key={file.id} value={file.id}>
                            {file.name}
                          </option>
                        ))}
                      </select>
                      {activeSpreadsheet?.webViewLink && (
                        <a
                          href={activeSpreadsheet.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:border-amber-500 hover:text-amber-300"
                          title="Open in Google Sheets"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Sheet Tab Name
                  </label>
                  {loadingMeta ? (
                    <div className="h-9 animate-pulse rounded-lg bg-slate-800" />
                  ) : (
                    <select
                      value={selectedSheetTitle}
                      onChange={(e) => {
                        setSelectedSheetTitle(e.target.value);
                        setPendingConfirm(null);
                      }}
                      disabled={!meta || meta.sheets.length === 0}
                      className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
                    >
                      {meta?.sheets.length ? (
                        meta.sheets.map((tab) => (
                          <option key={tab.sheetId} value={tab.title}>
                            {tab.title}
                          </option>
                        ))
                      ) : (
                        <option value="">Select spreadsheet first</option>
                      )}
                    </select>
                  )}
                </div>
              </div>

              {activeTab === 'import' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-[#0B1120] p-4 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Home Team Mapping
                      </label>
                      <select
                        value={targetTeamMode}
                        onChange={(e) => setTargetTeamMode(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      >
                        <option value="column">Match &ldquo;Home Team Name&rdquo; column</option>
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            Assign all rows to {t.shortCode} · {t.name}
                          </option>
                        ))}
                      </select>
                      {defaultTeamId && targetTeamMode === 'column' && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          Expects columns: Serial Number, Player Name, Home Team Name, Playing Role
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Import Mode
                      </label>
                      <select
                        value={importMode}
                        onChange={(e) =>
                          setImportMode(
                            e.target.value as 'append' | 'replaceTeam' | 'replaceAllTeams'
                          )
                        }
                        className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      >
                        <option value="append">Append to existing database players</option>
                        <option value="replaceTeam">
                          Replace non-drafted players in affected team(s)
                        </option>
                        <option value="replaceAllTeams">
                          Replace ALL teams &amp; players from this sheet
                        </option>
                      </select>
                      <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={sendToPool}
                          onChange={(e) => setSendToPool(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-700 bg-[#111827] accent-amber-500"
                        />
                        <span>Add imported players to Auction Pool when slots are open</span>
                      </label>
                    </div>
                  </div>

                  {loadingValues ? (
                    <div className="h-44 animate-pulse rounded-lg border border-slate-800 bg-slate-900/60" />
                  ) : parsedRows.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-800 bg-[#0B1120] p-8 text-center text-xs text-slate-400">
                      {selectedSpreadsheetId
                        ? 'No player rows detected under the header row in this sheet tab.'
                        : 'Select a Google Spreadsheet above to preview player rows.'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-200 tabular-nums">
                          Sheet Preview: {validRows.length} valid / {parsedRows.length} row(s)
                        </span>
                        {validRows.length < parsedRows.length && (
                          <span className="text-amber-400">
                            Rows with missing names or unrecognized teams will be skipped.
                          </span>
                        )}
                      </div>
                      <div className="max-h-60 overflow-auto rounded-lg border border-slate-800">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 bg-slate-900 text-slate-400">
                            <tr>
                              <th className="px-3 py-2">Serial Number</th>
                              <th className="px-3 py-2">Player Name</th>
                              <th className="px-3 py-2">Home Team Name</th>
                              <th className="px-3 py-2">Playing Role</th>
                              <th className="px-3 py-2 text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/80 bg-[#0B1120]">
                            {parsedRows.slice(0, 100).map((r) => (
                              <tr key={r.rowNum}>
                                <td className="px-3 py-2 font-mono text-amber-400 tabular-nums">
                                  {r.serialNumber}
                                </td>
                                <td className="px-3 py-2 font-medium text-slate-100">
                                  {r.name || '—'}
                                </td>
                                <td className="px-3 py-2 text-slate-300">{r.rawTeam}</td>
                                <td className="px-3 py-2 text-slate-400">{r.role}</td>
                                <td className="px-3 py-2 text-right">
                                  {r.valid ? (
                                    <span className="text-emerald-400">Ready</span>
                                  ) : (
                                    <span className="text-red-400">{r.issue}</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={validRows.length === 0 || busyAction}
                      onClick={handleImportFromSheet}
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <UploadCloud className="h-4 w-4" />
                      {busyAction
                        ? 'Importing to Database...'
                        : `Import ${validRows.length} Player${validRows.length === 1 ? '' : 's'} to Live DB`}
                    </button>
                  </div>
                </div>
              ) : (
                /* Export / Sync Live Database to Google Sheet */
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-[#0B1120] p-4 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Roster Scope to Sync
                      </label>
                      <select
                        value={exportFilterTeamId}
                        onChange={(e) => {
                          setExportFilterTeamId(e.target.value);
                          setPendingConfirm(null);
                        }}
                        className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                      >
                        <option value="all">
                          All Teams ({Object.keys(state.players).length} players + drafted squads)
                        </option>
                        {teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.shortCode} · {t.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        New Google Sheet Title (when creating new)
                      </label>
                      <input
                        type="text"
                        value={newSheetTitle}
                        onChange={(e) => setNewSheetTitle(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
                        placeholder="VPL Auction Live Roster"
                      />
                    </div>
                  </div>

                  {/* Mandatory User Confirmation Dialog Before Mutating Google Sheet */}
                  {pendingConfirm && (
                    <div
                      role="alertdialog"
                      aria-modal="true"
                      className="rounded-xl border border-amber-500/60 bg-amber-500/10 p-4"
                    >
                      <h4 className="text-sm font-semibold text-amber-200">
                        Confirm Google Sheet Update
                      </h4>
                      <p className="mt-1 text-xs leading-relaxed text-slate-200">
                        {pendingConfirm.kind === 'overwriteTab' ? (
                          <>
                            Are you sure you want to overwrite tab{' '}
                            <strong>{pendingConfirm.sheetTitle}</strong> in spreadsheet{' '}
                            <strong>{pendingConfirm.spreadsheetTitle}</strong> with{' '}
                            <strong>{pendingConfirm.rowCount} live player record(s)</strong>? Existing
                            values in that tab will be replaced.
                          </>
                        ) : (
                          <>
                            Create a new Google Spreadsheet named{' '}
                            <strong>{pendingConfirm.spreadsheetTitle}</strong> in your Google Drive
                            and write <strong>{pendingConfirm.rowCount} live player record(s)</strong>{' '}
                            into tab <strong>{pendingConfirm.sheetTitle}</strong>?
                          </>
                        )}
                      </p>
                      <div className="mt-3 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => setPendingConfirm(null)}
                          className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={executeConfirmedWrite}
                          className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                        >
                          {busyAction ? 'Syncing...' : 'Confirm Sync to Sheet'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
                    <span className="text-xs text-slate-400 tabular-nums">
                      Ready to sync {Math.max(0, exportValues.length - 1)} player(s) with Serial No.,
                      Name, Team, Role, Status &amp; Points.
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction || !newSheetTitle.trim()}
                        onClick={() =>
                          setPendingConfirm({
                            kind: 'createSheet',
                            spreadsheetTitle: newSheetTitle.trim(),
                            sheetTitle: 'VPL_Live_Players',
                            rowCount: Math.max(0, exportValues.length - 1),
                          })
                        }
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
                      >
                        Create New Google Sheet
                      </button>

                      <button
                        type="button"
                        disabled={
                          busyAction ||
                          !selectedSpreadsheetId ||
                          !selectedSheetTitle ||
                          !meta
                        }
                        onClick={() =>
                          setPendingConfirm({
                            kind: 'overwriteTab',
                            spreadsheetId: selectedSpreadsheetId,
                            spreadsheetTitle: meta?.title || 'Selected Spreadsheet',
                            sheetTitle: selectedSheetTitle,
                            rowCount: Math.max(0, exportValues.length - 1),
                          })
                        }
                        className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
                      >
                        Update Selected Sheet Tab
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
