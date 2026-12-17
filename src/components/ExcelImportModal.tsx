import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';
import type { PlayerRole, VplTeam } from '../shared/types.ts';
import { PLAYER_BASE_POINTS } from '../shared/vplData.ts';
import { authFetch } from '../lib/authSession.ts';

interface ExcelImportModalProps {
  open: boolean;
  teams: VplTeam[];
  defaultTeamId: string;
  onClose: () => void;
  onImported: () => void;
}

interface ParsedImportRow {
  rowNum: number;
  serialNumber: string;
  name: string;
  rawTeam: string;
  homeTeamId: string;
  role: PlayerRole;
  addToAuctionPool: boolean;
  valid: boolean;
  issue?: string;
}

function normalizeRole(val: unknown): PlayerRole {
  const s = String(val ?? '').trim().toLowerCase();
  if (s.includes('bowl')) return 'Bowler';
  if (s.includes('keep') || s === 'wk') return 'Wicket-Keeper';
  if (s.includes('bat')) return 'Batsman';
  return 'All-Rounder';
}

function pickCol(row: Record<string, unknown>, aliases: string[]): unknown {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const [k, v] of entries) {
      const normalizedKey = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normalizedKey === target) return v;
    }
  }
  return undefined;
}

function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function sheetMatrixToObjects(matrix: unknown[][]): Record<string, unknown>[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((h, idx) => String(h ?? '').trim() || `Column${idx + 1}`);
  const result: Record<string, unknown>[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r];
    if (!cells || cells.every((c) => c === null || c === undefined || String(c).trim() === '')) {
      continue;
    }
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = cells[c] ?? '';
    }
    result.push(obj);
  }
  return result;
}

export function ExcelImportModal({
  open,
  teams,
  defaultTeamId,
  onClose,
  onImported,
}: ExcelImportModalProps) {
  const [targetTeamMode, setTargetTeamMode] = useState<'column' | string>('column');
  const [importMode, setImportMode] = useState<'append' | 'replaceTeam' | 'replaceAllTeams'>('append');
  const [sendToPool, setSendToPool] = useState(false);
  const [fileName, setFileName] = useState<string>('');
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedRows = useMemo<ParsedImportRow[]>(() => {
    const resolveTeam = (rawVal: unknown): { id: string; label: string } => {
      if (targetTeamMode !== 'column') {
        const chosen = teams.find((t) => t.id === targetTeamMode);
        return chosen ? { id: chosen.id, label: chosen.name } : { id: '', label: '' };
      }
      const rawStr = String(rawVal ?? '').trim().toLowerCase();
      if (!rawStr) return { id: '', label: '' };
      const exact = teams.find(
        (t) =>
          t.id.toLowerCase() === rawStr ||
          t.shortCode.toLowerCase() === rawStr ||
          t.name.toLowerCase() === rawStr
      );
      if (exact) return { id: exact.id, label: exact.name };

      const partial = teams.find(
        (t) =>
          t.name.toLowerCase().includes(rawStr) || rawStr.includes(t.name.toLowerCase())
      );
      return partial ? { id: partial.id, label: partial.name } : { id: '', label: String(rawVal ?? '') };
    };

    return rawRows.map((row, idx) => {
      const serialRaw = pickCol(row, [
        'Serial Number',
        'Serial No',
        'S.No',
        'S No',
        'Sr No',
        'Serial',
        'Sl No',
      ]);
      const serialNumber = String(serialRaw ?? idx + 1).trim();

      const name = String(
        pickCol(row, ['Player Name', 'Name', 'Player', 'Full Name']) ?? ''
      ).trim();

      const rawTeamVal = pickCol(row, [
        'Home Team Name',
        'Home Team',
        'Team Name',
        'Team',
        'Team Code',
        'Short Code',
        'Franchise',
        'Club',
      ]);
      const matchedTeam = resolveTeam(rawTeamVal);
      const rawTeamText = String(rawTeamVal ?? '').trim();

      const role = normalizeRole(
        pickCol(row, ['Playing Role', 'Role', 'Category', 'Position'])
      );

      const hasTeamForMode =
        importMode === 'replaceAllTeams'
          ? Boolean(matchedTeam.label || rawTeamText)
          : Boolean(matchedTeam.id);

      const valid = Boolean(name && hasTeamForMode);
      const issue = !name
        ? 'Missing Player Name'
        : !hasTeamForMode
          ? importMode === 'replaceAllTeams'
            ? 'Missing Home Team Name'
            : `Unrecognized Home Team "${rawTeamText}"`
          : undefined;

      return {
        rowNum: idx + 1,
        serialNumber,
        name,
        rawTeam:
          targetTeamMode !== 'column'
            ? matchedTeam.label
            : rawTeamText || matchedTeam.label || '—',
        homeTeamId: matchedTeam.id,
        role,
        addToAuctionPool: sendToPool || importMode === 'replaceAllTeams',
        valid,
        issue,
      };
    });
  }, [rawRows, targetTeamMode, importMode, sendToPool, teams]);

  if (!open) return null;

  const validRows = parsedRows.filter((r) => r.valid);

  async function handleDownloadTemplate() {
    const headers = ['Serial Number', 'Player Name', 'Home Team Name', 'Playing Role'];

    const dataRows: Row[] = [
      headers.map((h) => ({ value: h, fontWeight: 'bold' as const })),
      [
        { value: '1', type: String },
        { value: 'Arjun Selvam', type: String },
        { value: teams[0]?.name ?? 'Vaniyambadi Royals', type: String },
        { value: 'Batsman', type: String },
      ],
      [
        { value: '2', type: String },
        { value: 'Imran Shariff', type: String },
        { value: teams[1]?.name ?? 'Ambur Strikers', type: String },
        { value: 'Bowler', type: String },
      ],
      [
        { value: '3', type: String },
        { value: 'Karthik Babu', type: String },
        { value: teams[2]?.name ?? 'Vellore Challengers', type: String },
        { value: 'All-Rounder', type: String },
      ],
    ];

    await writeXlsxFile(dataRows, {
      sheet: 'VPL_Players',
    }).toFile('VPL_Players_Template.xlsx');
  }

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    setError(null);
    setFileName(file.name);
    try {
      const lower = file.name.toLowerCase();
      let matrix: unknown[][];
      if (lower.endsWith('.csv')) {
        const text = await file.text();
        matrix = parseCsvText(text);
      } else {
        matrix = await readSheet(file);
      }
      const objects = sheetMatrixToObjects(matrix);
      if (objects.length === 0) {
        throw new Error('No player rows found under the header row.');
      }
      setRawRows(objects);
    } catch (err) {
      setRawRows([]);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not parse spreadsheet. Please upload a valid .xlsx or .csv file.'
      );
    }
  }

  async function handleConfirmImport() {
    if (validRows.length === 0) return;
    setError(null);
    setImporting(true);
    try {
      const resp = await authFetch('/api/admin/import-players', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
      const result = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        throw new Error(result.error || 'Import failed.');
      }
      setRawRows([]);
      setFileName('');
      onImported();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-title"
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 id="excel-import-title" className="text-lg font-semibold text-white">
                Bulk Import Players (Excel / CSV)
              </h2>
              <p className="text-xs text-slate-400">
                Upload your bulk sheet with 4 columns: Serial Number, Player Name, Home Team Name,
                and Playing Role.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close Excel import"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-[#0B1120] p-4 md:grid-cols-3">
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
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Import Mode</label>
              <select
                value={importMode}
                onChange={(e) =>
                  setImportMode(
                    e.target.value as 'append' | 'replaceTeam' | 'replaceAllTeams'
                  )
                }
                className="w-full rounded-lg border border-slate-700 bg-[#111827] px-3 py-2 text-xs text-white focus:border-amber-500 focus:outline-none"
              >
                <option value="append">Append to existing players</option>
                <option value="replaceTeam">Replace non-drafted players in team(s)</option>
                <option value="replaceAllTeams">
                  Replace ALL teams &amp; players from this sheet
                </option>
              </select>
            </div>

            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300"
              >
                <Download className="h-3.5 w-3.5" />
                Download Sample Template (.xlsx)
              </button>
            </div>

            <div className="md:col-span-3 border-t border-slate-800/80 pt-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={sendToPool}
                  onChange={(e) => setSendToPool(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-[#111827] accent-amber-500"
                />
                <span>
                  Also add imported players into the Live Auction Pool (when slots are open)
                </span>
              </label>
            </div>
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-[#0B1120]/70 px-6 py-8 text-center transition-colors hover:border-amber-500/70">
            <Upload className="h-7 w-7 text-amber-400" />
            <div className="mt-2 text-sm font-medium text-slate-200">
              {fileName
                ? `Loaded: ${fileName}`
                : 'Click to upload an Excel (.xlsx) or CSV (.csv) player list'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Columns: Serial Number · Player Name · Home Team Name · Playing Role
            </div>
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => handleFileSelect(e.target.files?.[0])}
              className="sr-only"
            />
          </label>

          {targetTeamMode === 'column' && defaultTeamId && (
            <div className="text-xs text-slate-400">
              Tip: You can enter either full team names (e.g. Vaniyambadi Royals) or short codes in
              Home Team Name, or pick a single team above to assign all rows at once.
            </div>
          )}

          {parsedRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200 tabular-nums">
                  Preview: {validRows.length} valid / {parsedRows.length} total row(s)
                  {parsedRows.length > 100 ? ' (showing first 100)' : ''}
                </span>
                {validRows.length < parsedRows.length && (
                  <span className="text-amber-400">
                    Rows with missing names or unrecognized teams will be skipped.
                  </span>
                )}
              </div>

              <div className="max-h-64 overflow-auto rounded-lg border border-slate-800">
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
                    {parsedRows.slice(0, 100).map((row) => (
                      <tr key={row.rowNum}>
                        <td className="px-3 py-2 font-mono text-amber-400 tabular-nums">
                          {row.serialNumber}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-100">
                          {row.name || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-300">{row.rawTeam}</td>
                        <td className="px-3 py-2 text-slate-400">{row.role}</td>
                        <td className="px-3 py-2 text-right">
                          {row.valid ? (
                            <span className="text-emerald-400">Ready</span>
                          ) : (
                            <span className="text-red-400">{row.issue}</span>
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
              Cancel
            </button>
            <button
              type="button"
              disabled={validRows.length === 0 || importing}
              onClick={handleConfirmImport}
              className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {importing
                ? 'Importing...'
                : `Import ${validRows.length} Player${validRows.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
