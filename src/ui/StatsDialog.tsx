import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import {
  DRIVER_TITLE_MAP,
  type DriverTitleId,
  type ProfileEmblemId,
} from '../progress/cosmeticRewards.ts';
import { getSafeDisplayNickname } from '../progress/nickname.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import { AwardsTab } from './AwardsTab.tsx';
import { CloseIcon } from './Icons.tsx';

export type StatsTabId = 'overview' | 'awards' | 'leaderboard';

function formatReverseDistance(meters: number): string {
  if (meters >= 1000) {
    return formatDistanceKm(meters);
  }
  return `${Math.round(meters)} m`;
}

interface StatsDialogProps {
  leaderboardSlot?: React.ReactNode;
  onEquipTitle?: (titleId: DriverTitleId) => void;
  onEquipEmblem?: (emblemId: ProfileEmblemId) => void;
}

export function StatsDialog({
  leaderboardSlot,
  onEquipTitle,
  onEquipEmblem,
}: StatsDialogProps) {
  const statsOpen = useGameStore((s) => s.statsOpen);
  const setStatsOpen = useGameStore((s) => s.setStatsOpen);
  const records = useGameStore((s) => s.records);
  const metrics = useGameStore((s) => s.metrics);
  const nickname = useGameStore((s) => s.nickname);
  const equipped = useGameStore((s) => s.equippedCosmetics);
  const unreadAwardsCount = useGameStore((s) => s.unreadAwardsCount);
  const clearUnreadAwards = useGameStore((s) => s.clearUnreadAwards);
  const { accountState } = useAuth();

  const [tab, setTab] = useState<StatsTabId>('overview');

  useEffect(() => {
    if (statsOpen && tab === 'awards' && unreadAwardsCount > 0) {
      clearUnreadAwards();
    }
  }, [statsOpen, tab, unreadAwardsCount, clearUnreadAwards]);

  if (!statsOpen) {
    return null;
  }

  const isSignedIn = accountState === 'authenticated' || accountState === 'offline_authenticated';
  // Never reveal account name or email while displaying stats.
  const displayName = getSafeDisplayNickname(nickname, isSignedIn);
  const equippedTitleLabel =
    equipped.titleId !== 'none' ? DRIVER_TITLE_MAP[equipped.titleId]?.label : null;

  const mapTotal = Math.max(1, metrics.forestDistanceMeters + metrics.mountainPassDistanceMeters);
  const forestPct = Math.round((metrics.forestDistanceMeters / mapTotal) * 100);
  const mountainPct = Math.round((metrics.mountainPassDistanceMeters / mapTotal) * 100);

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Driver Stats"
      data-testid="stats-dialog"
    >
      <div className="stats-bento">
        {/* Hero Driver Header + Tab Bar */}
        <section className="bento-tile stats-hero-tile">
          <div className="auth-head">
            <div className="stats-hero-id">
              <span className="bento-kicker">Driver Record</span>
              <div className="stats-hero-name-row">
                <span
                  className={`emblem-dot emblem-${equipped.emblemId}`}
                  aria-hidden="true"
                />
                <h2 className="stats-hero-name" data-testid="stats-driver-name">
                  {displayName}
                </h2>
              </div>
              {equippedTitleLabel && (
                <span className="stats-hero-title" data-testid="stats-equipped-title">
                  {equippedTitleLabel}
                </span>
              )}
            </div>
            <button
              type="button"
              className="setup-close-btn"
              onClick={() => setStatsOpen(false)}
              aria-label="Close stats"
              data-testid="stats-close"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          <div className="stats-tab-bar" role="tablist" aria-label="Stats sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'overview'}
              className={`stats-tab-btn${tab === 'overview' ? ' is-active' : ''}`}
              onClick={() => setTab('overview')}
              data-testid="stats-tab-overview"
            >
              Overview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'awards'}
              className={`stats-tab-btn${tab === 'awards' ? ' is-active' : ''}`}
              onClick={() => setTab('awards')}
              data-testid="stats-tab-awards"
            >
              Awards
              {unreadAwardsCount > 0 && <span className="poster-stats-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'leaderboard'}
              className={`stats-tab-btn${tab === 'leaderboard' ? ' is-active' : ''}`}
              onClick={() => setTab('leaderboard')}
              data-testid="stats-tab-leaderboard"
            >
              Rankings
            </button>
          </div>

          <div className="jd-lightbar-line auth-lightbar-left" aria-hidden="true" />

          {tab === 'overview' && (
            <div className="stats-kpi-row">
              <div className="stats-kpi">
                <span>Total</span>
                <strong data-testid="stat-total-km">
                  {formatDistanceKm(records.totalDistanceMeters)}
                </strong>
              </div>
              <div className="stats-kpi">
                <span>Best Drive</span>
                <strong data-testid="stat-best-km">
                  {formatDistanceKm(records.bestRunMeters)}
                </strong>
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
          )}
        </section>

        {tab === 'overview' && (
          <>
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
                <div
                  className={`stats-mini-tile${metrics.ghostEncounters > 0 ? ' is-secret-found' : ''}`}
                >
                  <span>Encounters</span>
                  <strong data-testid="stat-ghost-encounters">
                    {metrics.ghostEncounters > 0 ? metrics.ghostEncounters : '???'}
                  </strong>
                </div>
              </div>
            </section>
          </>
        )}

        {tab === 'awards' && (
          <section className="bento-tile stats-full-span">
            <AwardsTab onEquipTitle={onEquipTitle} onEquipEmblem={onEquipEmblem} />
          </section>
        )}

        {tab === 'leaderboard' && (
          <section className="bento-tile stats-full-span">
            {leaderboardSlot ?? (
              <div className="award-empty">Rankings load once cloud services connect.</div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
