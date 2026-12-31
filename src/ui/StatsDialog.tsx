import { useEffect, useMemo } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { GameEngine } from '../engine/GameEngine.ts';
import { ACHIEVEMENT_CATALOG } from '../progress/achievementCatalog.ts';
import { buildEvaluationInput, getAchievementProgress } from '../progress/achievements.ts';
import {
  DRIVER_TITLE_MAP,
  type DriverTitleId,
  type ProfileEmblemId,
} from '../progress/cosmeticRewards.ts';
import { getSafeDisplayNickname } from '../progress/nickname.ts';
import { progressService } from '../progress/progressService.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import { PLAYER_CAR_COLOR_MAP } from '../vehicle/vehicleColors.ts';
import { AccountTab } from './AccountTab.tsx';
import { AwardsTab } from './AwardsTab.tsx';
import { EmblemCrest } from './EmblemCrest.tsx';
import {
  CloseIcon,
  GaugeIcon,
  PodiumIcon,
  TrophyIcon,
  UserIcon,
} from './Icons.tsx';

function formatReverseDistance(meters: number): string {
  if (meters >= 1000) {
    return formatDistanceKm(meters);
  }
  return `${Math.round(meters)} m`;
}

interface StatsDialogProps {
  engineRef?: React.RefObject<GameEngine | null>;
  leaderboardSlot?: React.ReactNode;
  onEquipTitle?: (titleId: DriverTitleId) => void;
  onEquipEmblem?: (emblemId: ProfileEmblemId) => void;
}

/**
 * Unified obsidian-glass Driver Hub combining Overview & Stats,
 * Achievements & Badge Customizer, Community Rankings, and Account / Sign In.
 */
export function StatsDialog({
  engineRef,
  leaderboardSlot,
  onEquipTitle,
  onEquipEmblem,
}: StatsDialogProps) {
  const statsOpen = useGameStore((s) => s.statsOpen);
  const tab = useGameStore((s) => s.statsTab);
  const setStatsOpen = useGameStore((s) => s.setStatsOpen);
  const setStatsTab = useGameStore((s) => s.setStatsTab);
  const records = useGameStore((s) => s.records);
  const metrics = useGameStore((s) => s.metrics);
  const nickname = useGameStore((s) => s.nickname);
  const equipped = useGameStore((s) => s.equippedCosmetics);
  const unlocked = useGameStore((s) => s.unlockedAchievements);
  const playerCarColor = useGameStore((s) => s.playerCarColor);
  const unreadAwardsCount = useGameStore((s) => s.unreadAwardsCount);
  const clearUnreadAwards = useGameStore((s) => s.clearUnreadAwards);
  const { accountState, syncStatus } = useAuth();

  useEffect(() => {
    if (statsOpen && tab === 'awards' && unreadAwardsCount > 0) {
      clearUnreadAwards();
    }
  }, [statsOpen, tab, unreadAwardsCount, clearUnreadAwards]);

  useEffect(() => {
    if (!statsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [statsOpen, setStatsOpen]);

  const unlockedIds = useMemo(
    () => new Set(unlocked.map((r) => r.achievementId)),
    [unlocked],
  );

  const nextAward = useMemo(() => {
    const evalInput = buildEvaluationInput(records, metrics, progressService.getSessions());
    const candidates = ACHIEVEMENT_CATALOG.filter(
      (def) => !def.isHidden && !unlockedIds.has(def.id),
    ).map((def) => ({
      def,
      prog: getAchievementProgress(def, evalInput, unlockedIds),
    }));
    candidates.sort((a, b) => b.prog.ratio - a.prog.ratio);
    return candidates[0] ?? null;
  }, [records, metrics, unlockedIds]);

  if (!statsOpen) {
    return null;
  }

  const isSignedIn = accountState === 'authenticated' || accountState === 'offline_authenticated';
  const displayName = getSafeDisplayNickname(nickname, isSignedIn);
  const equippedTitleLabel =
    equipped.titleId !== 'none' ? DRIVER_TITLE_MAP[equipped.titleId]?.label : null;
  const activePaintHex = PLAYER_CAR_COLOR_MAP[playerCarColor].swatchHex;

  const mapSum = metrics.forestDistanceMeters + metrics.mountainPassDistanceMeters;
  const mapTotal = Math.max(1, mapSum);
  const forestPct = Math.round((metrics.forestDistanceMeters / mapTotal) * 100);
  const mountainPct = Math.round((metrics.mountainPassDistanceMeters / mapTotal) * 100);

  const syncDotClass = !isSignedIn
    ? 'account-dot-guest'
    : syncStatus.state === 'syncing'
      ? 'account-dot-syncing'
      : syncStatus.state === 'offline' || accountState === 'offline_authenticated'
        ? 'account-dot-offline'
        : syncStatus.state === 'error'
          ? 'account-dot-error'
          : 'account-dot-synced';

  const statusText = !isSignedIn
    ? 'Guest · Local'
    : accountState === 'offline_authenticated' || syncStatus.state === 'offline'
      ? 'Offline'
      : syncStatus.state === 'syncing'
        ? 'Syncing…'
        : 'Synced';

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Driver Hub"
      data-testid="stats-dialog"
    >
      <div className="hub-shell">
        <header className="hub-header">
          <div className="hub-header-top">
            <div className="hub-driver-id">
              <EmblemCrest
                emblemId={isSignedIn ? equipped.emblemId : 'standard'}
                initial={displayName}
                size={46}
                paintHex={isSignedIn ? activePaintHex : null}
              />
              <div className="hub-driver-copy">
                <div className="hub-driver-title-row">
                  <h2 className="hub-driver-name" data-testid="stats-driver-name">
                    {displayName}
                  </h2>
                  <span className="hub-status-pill">
                    <span className={`account-dot ${syncDotClass}`} aria-hidden="true" />
                    <span>{statusText}</span>
                  </span>
                </div>
                {isSignedIn && equippedTitleLabel ? (
                  <span className="stats-hero-title" data-testid="stats-equipped-title">
                    {equippedTitleLabel}
                  </span>
                ) : (
                  <span className="hub-driver-sub">Driver Hub</span>
                )}
              </div>
            </div>

            <button
              type="button"
              className="hub-close-btn"
              onClick={() => setStatsOpen(false)}
              aria-label="Close Driver Hub"
              data-testid="stats-close"
            >
              <CloseIcon size={15} />
            </button>
          </div>

          <nav className="stats-tab-bar" role="tablist" aria-label="Driver Hub sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'overview'}
              className={`stats-tab-btn${tab === 'overview' ? ' is-active' : ''}`}
              onClick={() => setStatsTab('overview')}
              data-testid="stats-tab-overview"
            >
              <GaugeIcon size={12} />
              <span>Overview</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'awards'}
              className={`stats-tab-btn${tab === 'awards' ? ' is-active' : ''}`}
              onClick={() => setStatsTab('awards')}
              data-testid="stats-tab-awards"
            >
              <TrophyIcon size={12} />
              <span>Awards</span>
              {unreadAwardsCount > 0 && <span className="poster-stats-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'leaderboard'}
              className={`stats-tab-btn${tab === 'leaderboard' ? ' is-active' : ''}`}
              onClick={() => setStatsTab('leaderboard')}
              data-testid="stats-tab-leaderboard"
            >
              <PodiumIcon size={12} />
              <span>Rankings</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'account'}
              className={`stats-tab-btn${tab === 'account' ? ' is-active' : ''}`}
              onClick={() => setStatsTab('account')}
              data-testid="stats-tab-account"
            >
              <UserIcon size={12} />
              <span>{isSignedIn ? 'Account' : 'Sign In'}</span>
            </button>
          </nav>

          <div className="jd-lightbar-line auth-lightbar-left" aria-hidden="true" />
        </header>

        <div className="hub-body">
          {tab === 'overview' && (
            <div className="hub-overview">
              <div className="stats-kpi-row">
                <div className="stats-kpi is-accent">
                  <span>Total Distance</span>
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
                  <strong data-testid="stat-top-speed">
                    {Math.round(metrics.topSpeedKmh)} km/h
                  </strong>
                </div>
                <div className="stats-kpi">
                  <span>Drives</span>
                  <strong data-testid="stat-drives">{records.totalDrives}</strong>
                </div>
              </div>

              <div className="hub-overview-grid">
                <section className="hub-card hub-route-card">
                  <div className="hub-card-head">
                    <span className="bento-kicker">Distance By Route</span>
                    {mapSum > 0 && (
                      <span className="hub-card-meta">
                        {forestPct}% Forest · {mountainPct}% Pass
                      </span>
                    )}
                  </div>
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

                  <div className="hub-quick-row">
                    <button
                      type="button"
                      className="hub-quick-tile"
                      onClick={() => setStatsTab('awards')}
                    >
                      <span className="bento-kicker">Next Award</span>
                      <strong>
                        {nextAward
                          ? `${nextAward.def.title} · ${Math.round(nextAward.prog.ratio * 100)}%`
                          : 'All Standard Complete'}
                      </strong>
                      {nextAward && (
                        <div className="stats-bar-track">
                          <div
                            className="stats-bar-fill"
                            style={{ width: `${Math.round(nextAward.prog.ratio * 100)}%` }}
                          />
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      className="hub-quick-tile"
                      onClick={() => setStatsTab('leaderboard')}
                    >
                      <span className="bento-kicker">Rankings</span>
                      <strong>{isSignedIn ? 'View Standings →' : 'Sign In to Rank →'}</strong>
                    </button>
                  </div>
                </section>

                <section className="hub-card">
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
              </div>
            </div>
          )}

          {tab === 'awards' && (
            <AwardsTab
              engineRef={engineRef}
              onEquipTitle={onEquipTitle}
              onEquipEmblem={onEquipEmblem}
            />
          )}

          {tab === 'leaderboard' && (
            leaderboardSlot ?? (
              <div className="award-empty">Rankings load once cloud services connect.</div>
            )
          )}

          {tab === 'account' && <AccountTab />}
        </div>
      </div>
    </div>
  );
}
