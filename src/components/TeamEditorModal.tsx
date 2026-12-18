import { useEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import type { VplTeam } from '../shared/types.ts';
import { authFetch } from '../lib/authSession.ts';
import { resizeAndUploadPhoto } from '../lib/photoUpload.ts';

interface TeamEditorModalProps {
  open: boolean;
  team: VplTeam | null;
  onClose: () => void;
  onSaved: () => void;
}

export function TeamEditorModal({ open, team, onClose, onSaved }: TeamEditorModalProps) {
  const [name, setName] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [zone, setZone] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1E3A8A');
  const [accentColor, setAccentColor] = useState('#F59E0B');
  const [totalBudget, setTotalBudget] = useState(1000);
  const [logoUrl, setLogoUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [logoStatus, setLogoStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initializedTeamIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !team) {
      initializedTeamIdRef.current = null;
      return;
    }
    if (initializedTeamIdRef.current === team.id) {
      return;
    }
    initializedTeamIdRef.current = team.id;
    setError(null);
    setLogoStatus(null);
    setName(team.name);
    setShortCode(team.shortCode);
    setZone(team.zone);
    setOwnerName(team.ownerName);
    setPrimaryColor(team.primaryColor);
    setAccentColor(team.accentColor);
    setTotalBudget(team.totalBudget);
    setLogoUrl(team.logoUrl ?? '');
  }, [open, team]);

  if (!open || !team) return null;

  async function syncTeamLogoLive(teamId: string, nextLogoUrl: string) {
    const resp = await authFetch(`/api/admin/teams/${encodeURIComponent(teamId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ logoUrl: nextLogoUrl }),
    });
    const result = (await resp.json()) as { error?: string };
    if (!resp.ok) {
      throw new Error(result.error || 'Failed to sync team logo live.');
    }
    onSaved();
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !team) return;
    setError(null);
    setLogoStatus(null);
    setUploading(true);
    try {
      const url = await resizeAndUploadPhoto(file);
      setLogoUrl(url);
      await syncTeamLogoLive(team.id, url);
      setLogoStatus('Team logo uploaded and synced live across all screens.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleClearLogo() {
    if (!team) return;
    setError(null);
    setLogoStatus(null);
    setLogoUrl('');
    setUploading(true);
    try {
      await syncTeamLogoLive(team.id, '');
      setLogoStatus('Team logo cleared and synced live.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear team logo.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!team) return;
    setError(null);
    setSaving(true);
    try {
      const resp = await authFetch(`/api/admin/teams/${encodeURIComponent(team.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          shortCode,
          zone,
          ownerName,
          primaryColor,
          accentColor,
          totalBudget,
          logoUrl,
        }),
      });
      const result = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        throw new Error(result.error || 'Failed to update franchise.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-editor-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 id="team-editor-title" className="text-lg font-semibold text-white">
            Edit Franchise — {team.name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close team editor"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* Team Logo Upload */}
          <div className="flex items-center gap-4">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={name}
                referrerPolicy="no-referrer"
                className="h-16 w-16 rounded-xl border border-slate-700 object-cover"
              />
            ) : (
              <div
                className="flex h-16 w-16 items-center justify-center rounded-xl text-base font-bold text-white"
                style={{ backgroundColor: primaryColor }}
              >
                {shortCode || team.shortCode}
              </div>
            )}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploading ? 'Uploading...' : 'Upload Team Photo / Logo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploading}
                    onChange={handleLogoUpload}
                    className="sr-only"
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleClearLogo}
                    className="rounded-lg border border-slate-800 px-2.5 py-2 text-xs text-slate-400 hover:text-red-300 disabled:opacity-50"
                  >
                    Clear
                  </button>
                )}
              </div>
              {logoStatus && (
                <div className="text-[11px] font-medium text-emerald-400">{logoStatus}</div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-300">Team Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Short Code</label>
              <input
                type="text"
                maxLength={4}
                required
                value={shortCode}
                onChange={(e) => setShortCode(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 font-mono text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Budget (PTS)
              </label>
              <input
                type="number"
                min={100}
                max={10000}
                value={totalBudget}
                onChange={(e) => setTotalBudget(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 font-mono text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Zone / Area</label>
              <input
                type="text"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Owner Name</label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Primary Color
              </label>
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-9 w-full cursor-pointer rounded border border-slate-700 bg-[#0B1120] p-1"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Accent Color
              </label>
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="h-9 w-full cursor-pointer rounded border border-slate-700 bg-[#0B1120] p-1"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="rounded-lg bg-amber-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Franchise'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
