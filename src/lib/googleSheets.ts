import type { AuctionState, PlayerRole, VplTeam } from '../shared/types.ts';
import { buildTeamMap, getPlayersList } from '../shared/stateHelpers.ts';

export interface DriveSpreadsheetItem {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount?: number;
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  sheets: SheetTabMeta[];
}

export interface ParsedSheetPlayerRow {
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

export class GoogleWorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function googleApiFetch(url: string, accessToken: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(url, { ...init, headers });
  if (resp.status === 401 || resp.status === 403) {
    throw new GoogleWorkspaceAuthError(
      'Google authorization expired or missing permissions. Please sign in with Google again.',
      resp.status
    );
  }
  if (!resp.ok) {
    let errDetail = `Google API request failed (${resp.status})`;
    try {
      const json = (await resp.json()) as { error?: { message?: string } };
      if (json?.error?.message) errDetail = json.error.message;
    } catch {
      // Keep generic message
    }
    throw new Error(errDetail);
  }
  return resp.json();
}

export async function listGoogleSpreadsheets(
  accessToken: string
): Promise<DriveSpreadsheetItem[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=30`;
  const data = (await googleApiFetch(url, accessToken)) as { files?: DriveSpreadsheetItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const fields = encodeURIComponent(
    'spreadsheetId,properties.title,sheets.properties(sheetId,title,gridProperties.rowCount)'
  );
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=${fields}`;
  const data = (await googleApiFetch(url, accessToken)) as {
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number };
      };
    }>;
  };
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled Spreadsheet',
    sheets: (data.sheets ?? [])
      .map((s) => ({
        sheetId: s.properties?.sheetId ?? 0,
        title: s.properties?.title || 'Sheet',
        rowCount: s.properties?.gridProperties?.rowCount,
      }))
      .filter((s) => Boolean(s.title)),
  };
}

function escapeSheetTitle(sheetTitle: string): string {
  return `'${sheetTitle.replace(/'/g, "''")}'`;
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<string[][]> {
  const range = encodeURIComponent(`${escapeSheetTitle(sheetTitle)}!A1:Z5000`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${range}`;
  const data = (await googleApiFetch(url, accessToken)) as { values?: string[][] };
  return Array.isArray(data.values) ? data.values : [];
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

export function parseSheetPlayerRows(
  matrix: unknown[][],
  teams: VplTeam[],
  targetTeamMode: 'column' | string,
  sendToPool: boolean,
  allowNewTeams = false
): ParsedSheetPlayerRow[] {
  if (matrix.length < 2) return [];
  const headers = matrix[0].map((h, idx) => String(h ?? '').trim() || `Column${idx + 1}`);
  const objects: Record<string, unknown>[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r];
    if (!cells || cells.every((c) => c === null || c === undefined || String(c).trim() === '')) {
      continue;
    }
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = cells[c] ?? '';
    }
    objects.push(obj);
  }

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
      (t) => t.name.toLowerCase().includes(rawStr) || rawStr.includes(t.name.toLowerCase())
    );
    return partial ? { id: partial.id, label: partial.name } : { id: '', label: String(rawVal ?? '') };
  };

  return objects.map((row, idx) => {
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
    const name = String(pickCol(row, ['Player Name', 'Name', 'Player', 'Full Name']) ?? '').trim();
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
    const rawTeamText = String(rawTeamVal ?? '').trim();
    const matchedTeam = resolveTeam(rawTeamVal);
    const role = normalizeRole(pickCol(row, ['Playing Role', 'Role', 'Category', 'Position']));

    const hasTeamForMode = allowNewTeams
      ? Boolean(matchedTeam.label || rawTeamText)
      : Boolean(matchedTeam.id);

    const valid = Boolean(name && hasTeamForMode);
    const issue = !name
      ? 'Missing Player Name'
      : !hasTeamForMode
        ? allowNewTeams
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
      addToAuctionPool: sendToPool || allowNewTeams,
      valid,
      issue,
    };
  });
}

export function buildLiveExportValues(state: AuctionState, teamFilterId: string): string[][] {
  const teamMap = buildTeamMap(state);
  const allPlayers = getPlayersList(state).filter(
    (p) => teamFilterId === 'all' || p.homeTeamId === teamFilterId
  );
  const poolSet = new Set(state.auctionPoolIds);

  const header = [
    'Serial Number',
    'Player Name',
    'Home Team Name',
    'Playing Role',
    'Auction Status',
    'Drafted Team',
    'Points',
  ];

  const rows = allPlayers.map((player, idx) => {
    const homeTeam = teamMap[player.homeTeamId];
    const sale = state.soldRecords[player.id];
    const draftedTeam = sale ? teamMap[sale.teamId] : null;
    const status = sale
      ? 'SOLD'
      : state.currentPlayerId === player.id && state.lotStatus === 'live'
        ? 'LIVE BIDDING'
        : state.unsoldIds.includes(player.id)
          ? 'UNSOLD'
          : poolSet.has(player.id)
            ? 'IN AUCTION POOL'
            : 'REGISTERED';

    return [
      player.serialNumber || String(idx + 1),
      player.name,
      homeTeam?.name ?? player.homeTeamId,
      player.role,
      status,
      draftedTeam ? `${draftedTeam.name} (${draftedTeam.shortCode})` : '—',
      String(sale ? sale.price : player.basePoints),
    ];
  });

  return [header, ...rows];
}

export async function writeLivePlayersToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  values: string[][]
): Promise<{ updatedRows: number }> {
  const escaped = escapeSheetTitle(sheetTitle);
  const clearRange = encodeURIComponent(`${escaped}!A1:Z5000`);
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${clearRange}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  const writeRange = encodeURIComponent(`${escaped}!A1`);
  const resp = (await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${writeRange}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `${escaped}!A1`,
        majorDimension: 'ROWS',
        values,
      }),
    }
  )) as { updatedRows?: number };

  return { updatedRows: resp.updatedRows ?? values.length };
}

export async function createSpreadsheetWithLivePlayers(
  accessToken: string,
  title: string,
  sheetTitle: string,
  values: string[][]
): Promise<{ spreadsheetId: string; spreadsheetUrl?: string; updatedRows: number }> {
  const created = (await googleApiFetch(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title },
        sheets: [{ properties: { title: sheetTitle } }],
      }),
    }
  )) as { spreadsheetId: string; spreadsheetUrl?: string };

  const { updatedRows } = await writeLivePlayersToSheet(
    accessToken,
    created.spreadsheetId,
    sheetTitle,
    values
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
    updatedRows,
  };
}
