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

  const mapTotal = Math.max(1, metrics.forestDistanceMeters + metrics.mountainPassDistanceMeters);
  const forestPct = Math.round((metrics.forestDistanceMeters / mapTotal) * 100);
  const mountainPct = Math.round((metrics.mountainPassDistanceMeters / mapTotal) * 100);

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
      <div className="stats-bento">
        {/* Hero Driver Tile */}
        <section className="bento-tile stats-hero-tile">
          <div className="auth-head">
            <div className="stats-hero-id">
              <span className="bento-kicker">Driver Record</span>
              <h2 className="stats-hero-name" data-testid="stats-driver-name">
                {displayName}
              </h2>
            </div>
            <div className="stats-hero-actions">
              {!editing && (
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
                  {nickname ? 'Edit Nickname' : 'Set Nickname'}
                </button>
              )}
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
                <CloseIcon size={16} />
              </button>
            </div>
          </div>

          {editing && (
            <form className="auth-nick-form" onSubmit={(e) => void handleSave(e)}>
              <input
                type="text"
                maxLength={MAX_NICKNAME_LEN}
                placeholder="Choose a custom nickname"
                value={nickDraft}
                onChange={(e) => setNickDraft(e.target.value)}
                disabled={saving}
                data-testid="stats-nickname-input"
                autoFocus
              />
              <button
                type="submit"
                className="auth-btn-accent auth-btn-sm"
                disabled={saving}
                data-testid="stats-nickname-save"
              >
                Save
              </button>
              <button
                type="button"
                className="auth-btn-ghost auth-btn-sm"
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

          <div className="jd-lightbar-line auth-lightbar-left" aria-hidden="true" />

          <div className="stats-kpi-row">
            <div className="stats-kpi">
              <span>Total</span>
              <strong data-testid="stat-total-km">{formatDistanceKm(records.totalDistanceMeters)}</strong>
            </div>
            <div className="stats-kpi">
              <span>Best Drive</span>
              <strong data-testid="stat-best-km">{formatDistanceKm(records.bestRunMeters)}</strong>
            </div>
            <div className="stats-kpi">
              <span>Top Speed</span>
              <strong data-testid="stat-top-speed">{Math.round(metrics.topSpeedKmh)} km/h</strong>
            </div>
            <div className="stats-kpi">
              <span>Drives</span>
              <strong data-testid="stat-drives">{records.totalDrives}</strong>
            </div>
          </div>
        </section>

        {/* Bottom 2-column Bento row */}
        <section className="bento-tile">
          <span className="bento-kicker">Distance By Map</span>
          <div className="stats-map-list">
            <div className="stats-map-item">
              <div className="stats-map-head">
                <span>Forest Highway</span>
                <strong data-testid="stat-forest-km">
                  {formatDistanceKm(metrics.forestDistanceMeters)}
                </strong>
              </div>
              <div className="stats-bar-track">
                <div className="stats-bar-fill" style={{ width: `${forestPct}%` }} />
              </div>
            </div>
            <div className="stats-map-item">
              <div className="stats-map-head">
                <span>Mountain Pass</span>
                <strong data-testid="stat-mountain-km">
                  {formatDistanceKm(metrics.mountainPassDistanceMeters)}
                </strong>
              </div>
              <div className="stats-bar-track">
                <div className="stats-bar-fill" style={{ width: `${mountainPct}%` }} />
              </div>
            </div>
          </div>
        </section>

        <section className="bento-tile">
          <span className="bento-kicker">Incidents &amp; Quirks</span>
          <div className="stats-mini-grid">
            <div className="stats-mini-tile">
              <span>Car Crashes</span>
              <strong data-testid="stat-car-crashes">{metrics.carCrashes}</strong>
            </div>
            <div className="stats-mini-tile">
              <span>Guardrail Hits</span>
              <strong data-testid="stat-rail-crashes">{metrics.railCrashes}</strong>
            </div>
            <div className="stats-mini-tile">
              <span>Reverse</span>
              <strong data-testid="stat-reverse-dist">
                {formatReverseDistance(metrics.reverseDistanceMeters)}
              </strong>
            </div>
            <div className={`stats-mini-tile${metrics.ghostEncounters > 0 ? ' is-secret-found' : ''}`}>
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
