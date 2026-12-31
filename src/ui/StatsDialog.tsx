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

  if (!statsOpen) {
    return null;
  }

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
            <h2 className="auth-title">Driver Stats</h2>
            <p className="auth-sub">Lifetime telemetry tracked for future awards.</p>
          </div>
          <button
            type="button"
            className="setup-close-btn"
            onClick={() => setStatsOpen(false)}
            aria-label="Close stats"
            data-testid="stats-close"
          >
            <CloseIcon size={15} />
          </button>
        </div>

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
