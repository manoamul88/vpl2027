import { useEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import type {
  BattingStyle,
  PlayerRole,
  PlayerTier,
  VplPlayer,
  VplTeam,
} from '../shared/types.ts';
import { BID_INCREMENT_POINTS, PLAYER_BASE_POINTS } from '../shared/vplData.ts';
import { getPlayerPortrait } from '../lib/auctionMath.ts';
import { authFetch } from '../lib/authSession.ts';
import { resizeAndUploadPhoto } from '../lib/photoUpload.ts';

interface PlayerEditorModalProps {
  open: boolean;
  player: VplPlayer | null;
  defaultTeamId: string;
  teams: VplTeam[];
  onClose: () => void;
  onSaved: () => void;
}

export function PlayerEditorModal({
  open,
  player,
  defaultTeamId,
  teams,
  onClose,
  onSaved,
}: PlayerEditorModalProps) {
  const isEdit = Boolean(player);

  const [serialNumber, setSerialNumber] = useState('');
  const [name, setName] = useState('');
  const [homeTeamId, setHomeTeamId] = useState(defaultTeamId);
  const [role, setRole] = useState<PlayerRole>('Batsman');
  const [battingStyle, setBattingStyle] = useState<BattingStyle>('Right-Hand Bat');
  const [bowlingStyle, setBowlingStyle] = useState('Right-Arm Medium');
  const [age, setAge] = useState(24);
  const [tier, setTier] = useState<PlayerTier>('Tier A');
  const [basePoints, setBasePoints] = useState(PLAYER_BASE_POINTS);
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [addToAuctionPool, setAddToAuctionPool] = useState(false);

  const [matches, setMatches] = useState(24);
  const [runs, setRuns] = useState(520);
  const [battingAvg, setBattingAvg] = useState(28.5);
  const [strikeRate, setStrikeRate] = useState(134.0);
  const [fifties, setFifties] = useState(3);
  const [hundreds, setHundreds] = useState(0);
  const [highScore, setHighScore] = useState('76*');
  const [wickets, setWickets] = useState(8);
  const [economy, setEconomy] = useState(7.4);
  const [bowlingAvg, setBowlingAvg] = useState(23.5);
  const [bestBowling, setBestBowling] = useState('2/18');
  const [catches, setCatches] = useState(11);
  const [scoutingIndex, setScoutingIndex] = useState(80);

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      return;
    }
    const sessionKey = `${player?.id ?? 'new'}:${defaultTeamId}`;
    if (initializedKeyRef.current === sessionKey) {
      return;
    }
    initializedKeyRef.current = sessionKey;
    setError(null);
    setPhotoStatus(null);
    if (player) {
      setSerialNumber(player.serialNumber ?? '');
      setName(player.name);
      setHomeTeamId(player.homeTeamId);
      setRole(player.role);
      setBattingStyle(player.battingStyle);
      setBowlingStyle(player.bowlingStyle);
      setAge(player.age);
      setTier(player.tier);
      setBasePoints(player.basePoints);
      setPhotoUrl(player.photoUrl ?? '');
      setAddToAuctionPool(false);
      setMatches(player.stats.matches);
      setRuns(player.stats.runs);
      setBattingAvg(player.stats.battingAvg);
      setStrikeRate(player.stats.strikeRate);
      setFifties(player.stats.fifties);
      setHundreds(player.stats.hundreds);
      setHighScore(player.stats.highScore);
      setWickets(player.stats.wickets);
      setEconomy(player.stats.economy);
      setBowlingAvg(player.stats.bowlingAvg);
      setBestBowling(player.stats.bestBowling);
      setCatches(player.stats.catches);
      setScoutingIndex(player.stats.scoutingIndex);
    } else {
      setSerialNumber('');
      setName('');
      setHomeTeamId(defaultTeamId || teams[0]?.id || 't01');
      setRole('Batsman');
      setBattingStyle('Right-Hand Bat');
      setBowlingStyle('Right-Arm Medium');
      setAge(23);
      setTier('Tier A');
      setBasePoints(PLAYER_BASE_POINTS);
      setPhotoUrl('');
      setAddToAuctionPool(false);
      setMatches(0);
      setRuns(0);
      setBattingAvg(0);
      setStrikeRate(0);
      setFifties(0);
      setHundreds(0);
      setHighScore('—');
      setWickets(0);
      setEconomy(0);
      setBowlingAvg(0);
      setBestBowling('—');
      setCatches(0);
      setScoutingIndex(70);
    }
  }, [open, player, defaultTeamId, teams]);

  if (!open) return null;

  async function syncPlayerPhotoLive(playerId: string, nextUrl: string) {
    const resp = await authFetch(`/api/admin/players/${encodeURIComponent(playerId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photoUrl: nextUrl }),
    });
    const result = (await resp.json()) as { error?: string };
    if (!resp.ok) {
      throw new Error(result.error || 'Could not sync player photo live.');
    }
    onSaved();
  }

  async function handlePhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setPhotoStatus(null);
    setUploadingPhoto(true);
    try {
      const url = await resizeAndUploadPhoto(file);
      setPhotoUrl(url);
      if (isEdit && player) {
        await syncPlayerPhotoLive(player.id, url);
        setPhotoStatus('Photo uploaded and synced live across all screens.');
      } else {
        setPhotoStatus('Photo ready. Click Add Player to save.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload photo.');
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleClearPhoto() {
    setError(null);
    setPhotoStatus(null);
    setPhotoUrl('');
    if (isEdit && player) {
      setUploadingPhoto(true);
      try {
        await syncPlayerPhotoLive(player.id, '');
        setPhotoStatus('Custom photo cleared and synced live.');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to clear photo.');
      } finally {
        setUploadingPhoto(false);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Player name is required.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const payload = {
        serialNumber: serialNumber.trim(),
        name: name.trim(),
        homeTeamId,
        role,
        battingStyle,
        bowlingStyle,
        age,
        tier,
        basePoints,
        photoUrl,
        addToAuctionPool,
        stats: {
          matches,
          runs,
          battingAvg,
          strikeRate,
          fifties,
          hundreds,
          highScore,
          wickets,
          economy,
          bowlingAvg,
          bestBowling,
          catches,
          scoutingIndex,
        },
      };

      const endpoint = isEdit
        ? `/api/admin/players/${encodeURIComponent(player!.id)}`
        : '/api/admin/players';
      const resp = await authFetch(endpoint, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        throw new Error(result.error || 'Could not save player.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save player.');
    } finally {
      setSaving(false);
    }
  }

  const previewUrl = photoUrl || getPlayerPortrait(role);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-editor-title"
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 id="player-editor-title" className="text-lg font-semibold text-white">
              {isEdit ? `Edit Player — ${player?.name}` : 'Add Player to Team'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Update profile, upload player photo, and configure career statistics.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close player editor"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-6">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* Photo Upload + Core Identity */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
            <div className="space-y-3 md:col-span-4">
              <div className="aspect-square w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
                <img
                  src={previewUrl}
                  alt={name || 'Player preview'}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-amber-300">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploadingPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingPhoto}
                    onChange={handlePhotoFile}
                    className="sr-only"
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={handleClearPhoto}
                    className="rounded-lg border border-slate-800 px-2.5 py-2 text-xs text-slate-400 hover:text-red-300 disabled:opacity-50"
                  >
                    Clear
                  </button>
                )}
              </div>
              {photoStatus && (
                <div className="text-[11px] font-medium text-emerald-400">{photoStatus}</div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:col-span-8">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Serial Number
                </label>
                <input
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  placeholder="e.g. 101 or VPL-01"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 font-mono text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Player Full Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Karthik Raja"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Home Team Name
                </label>
                <select
                  value={homeTeamId}
                  onChange={(e) => setHomeTeamId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.shortCode} · {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as PlayerRole)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                >
                  <option value="Batsman">Batsman</option>
                  <option value="Bowler">Bowler</option>
                  <option value="All-Rounder">All-Rounder</option>
                  <option value="Wicket-Keeper">Wicket-Keeper</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Batting Style
                </label>
                <select
                  value={battingStyle}
                  onChange={(e) => setBattingStyle(e.target.value as BattingStyle)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                >
                  <option value="Right-Hand Bat">Right-Hand Bat</option>
                  <option value="Left-Hand Bat">Left-Hand Bat</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Bowling Style
                </label>
                <input
                  type="text"
                  value={bowlingStyle}
                  onChange={(e) => setBowlingStyle(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Tier</label>
                <select
                  value={tier}
                  onChange={(e) => setTier(e.target.value as PlayerTier)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
                >
                  <option value="Marquee">Marquee</option>
                  <option value="Tier A">Tier A</option>
                  <option value="Tier B">Tier B</option>
                  <option value="Emerging">Emerging</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Age</label>
                  <input
                    type="number"
                    min={15}
                    max={50}
                    value={age}
                    onChange={(e) => setAge(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 font-mono text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">
                    Base (PTS)
                  </label>
                  <input
                    type="number"
                    min={PLAYER_BASE_POINTS}
                    step={BID_INCREMENT_POINTS}
                    value={basePoints}
                    onChange={(e) => setBasePoints(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2 font-mono text-sm text-white focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Career Statistics */}
          <div className="border-t border-slate-800 pt-5">
            <h3 className="mb-3 text-xs font-semibold text-slate-300">Career Statistics</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Matches</label>
                <input
                  type="number"
                  min={0}
                  value={matches}
                  onChange={(e) => setMatches(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Runs</label>
                <input
                  type="number"
                  min={0}
                  value={runs}
                  onChange={(e) => setRuns(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Bat Avg</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={battingAvg}
                  onChange={(e) => setBattingAvg(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Strike Rate</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={strikeRate}
                  onChange={(e) => setStrikeRate(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">50s</label>
                <input
                  type="number"
                  min={0}
                  value={fifties}
                  onChange={(e) => setFifties(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">100s</label>
                <input
                  type="number"
                  min={0}
                  value={hundreds}
                  onChange={(e) => setHundreds(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">High Score</label>
                <input
                  type="text"
                  value={highScore}
                  onChange={(e) => setHighScore(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Wickets</label>
                <input
                  type="number"
                  min={0}
                  value={wickets}
                  onChange={(e) => setWickets(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Economy</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={economy}
                  onChange={(e) => setEconomy(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Best Bowl</label>
                <input
                  type="text"
                  value={bestBowling}
                  onChange={(e) => setBestBowling(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Catches</label>
                <input
                  type="number"
                  min={0}
                  value={catches}
                  onChange={(e) => setCatches(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">Scouting Index</label>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={scoutingIndex}
                  onChange={(e) => setScoutingIndex(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-white"
                />
              </div>
            </div>
          </div>

          {!isEdit && (
            <label className="flex items-center gap-2.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={addToAuctionPool}
                onChange={(e) => setAddToAuctionPool(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-amber-500"
              />
              <span>
                Include in the live Auction Shortlist (replaces last pending lot if full)
              </span>
            </label>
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
              type="submit"
              disabled={saving || uploadingPhoto}
              className="rounded-lg bg-amber-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Add Player'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
