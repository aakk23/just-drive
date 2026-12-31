import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { MAX_NICKNAME_LEN, getSafeDisplayNickname } from '../progress/nickname.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import { CloseIcon } from './Icons.tsx';

function formatReverseDistance(meters: number): string {
  if (meters >= 1000) {
    return formatDistanceKm(meters);
  }
  return `${Math.round(meters)} m`;
}

export function StatsDialog() {
  const statsOpen = useGameStore((s) => s.statsOpen);
  const setStatsOpen = useGameStore((s) => s.setStatsOpen);
  const records = useGameStore((s) => s.records);
  const metrics = useGameStore((s) => s.metrics);
  const nickname = useGameStore((s) => s.nickname);
  const { accountState, saveNickname } = useAuth();

  const [editing, setEditing] = useState(false);
  const [nickDraft, setNickDraft] = useState(nickname ?? '');
  const [nickError, setNickError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!statsOpen) {
    return null;
  }

  const isSignedIn = accountState === 'authenticated' || accountState === 'offline_authenticated';
  // Never reveal account name or email while displaying stats.
  const displayName = getSafeDisplayNickname(nickname, isSignedIn);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNickError(null);
    try {
      await saveNickname(nickDraft);
      setEditing(false);
    } catch (err) {
      setNickError(err instanceof Error ? err.message : 'Unable to save nickname.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Driver Stats"
      data-testid="stats-dialog"
    >
      <div className="auth-card stats-card">
        <div className="auth-head">
          <div>
            <h2 className="auth-title" data-testid="stats-driver-name">{displayName}</h2>
            <p className="auth-sub">Driver stats tracked for future awards.</p>
          </div>
          <button
            type="button"
            className="setup-close-btn"
            onClick={() => {
              setEditing(false);
              setNickError(null);
              setStatsOpen(false);
            }}
            aria-label="Close stats"
            data-testid="stats-close"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        {!editing ? (
          <div className="auth-nick-row">
            <span className="auth-sync-label">Custom nickname</span>
            <button
              type="button"
              className="poster-stats-btn"
              onClick={() => {
                setNickDraft(nickname ?? '');
                setNickError(null);
                setEditing(true);
              }}
              data-testid="stats-edit-nickname"
            >
              {nickname ? 'Edit' : 'Set Nickname'}
            </button>
          </div>
        ) : (
          <form className="auth-nick-form" onSubmit={(e) => void handleSave(e)}>
            <input
              type="text"
              maxLength={MAX_NICKNAME_LEN}
              placeholder="Choose a nickname"
              value={nickDraft}
              onChange={(e) => setNickDraft(e.target.value)}
              disabled={saving}
              data-testid="stats-nickname-input"
              autoFocus
            />
            <button
              type="submit"
              className="auth-btn-primary"
              disabled={saving}
              data-testid="stats-nickname-save"
            >
              Save
            </button>
            <button
              type="button"
              className="auth-btn-ghost"
              onClick={() => {
                setEditing(false);
                setNickError(null);
              }}
              disabled={saving}
            >
              Cancel
            </button>
          </form>
        )}
        {nickError && <div className="auth-error">{nickError}</div>}

        <section className="stats-section">
          <span className="stats-kicker">Overview</span>
          <div className="stats-grid stats-grid-2">
            <div className="stats-tile">
              <span>Total Distance</span>
              <strong data-testid="stat-total-km">{formatDistanceKm(records.totalDistanceMeters)}</strong>
            </div>
            <div className="stats-tile">
              <span>Best Drive</span>
              <strong data-testid="stat-best-km">{formatDistanceKm(records.bestRunMeters)}</strong>
            </div>
            <div className="stats-tile">
              <span>Top Speed</span>
              <strong data-testid="stat-top-speed">{Math.round(metrics.topSpeedKmh)} km/h</strong>
            </div>
            <div className="stats-tile">
              <span>Drives</span>
              <strong data-testid="stat-drives">{records.totalDrives}</strong>
            </div>
          </div>
        </section>

        <section className="stats-section">
          <span className="stats-kicker">Distance By Map</span>
          <div className="stats-grid stats-grid-2">
            <div className="stats-tile">
              <span>Forest Highway</span>
              <strong data-testid="stat-forest-km">
                {formatDistanceKm(metrics.forestDistanceMeters)}
              </strong>
            </div>
            <div className="stats-tile">
              <span>Mountain Pass</span>
              <strong data-testid="stat-mountain-km">
                {formatDistanceKm(metrics.mountainPassDistanceMeters)}
              </strong>
            </div>
          </div>
        </section>

        <section className="stats-section">
          <span className="stats-kicker">Incidents &amp; Quirks</span>
          <div className="stats-grid stats-grid-2">
            <div className="stats-tile">
              <span>Car Crashes</span>
              <strong data-testid="stat-car-crashes">{metrics.carCrashes}</strong>
            </div>
            <div className="stats-tile">
              <span>Guardrail Hits</span>
              <strong data-testid="stat-rail-crashes">{metrics.railCrashes}</strong>
            </div>
            <div className="stats-tile">
              <span>Reverse Driven</span>
              <strong data-testid="stat-reverse-dist">
                {formatReverseDistance(metrics.reverseDistanceMeters)}
              </strong>
            </div>
            <div className="stats-tile">
              <span>Encounters</span>
              <strong data-testid="stat-ghost-encounters">
                {metrics.ghostEncounters > 0 ? metrics.ghostEncounters : '???'}
              </strong>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
