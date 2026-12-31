import { useMemo, useState } from 'react';
import {
  ACHIEVEMENT_CATALOG,
  TIER_COLORS,
  type AchievementTrustSource,
} from '../progress/achievementCatalog.ts';
import {
  buildEvaluationInput,
  getAchievementProgress,
  summarizeAwards,
} from '../progress/achievements.ts';
import {
  DRIVER_TITLES,
  PROFILE_EMBLEMS,
  getTitleRewardForAchievement,
  isEmblemUnlocked,
  isTitleUnlocked,
  type DriverTitleId,
  type ProfileEmblemId,
} from '../progress/cosmeticRewards.ts';
import { progressService } from '../progress/progressService.ts';
import { useGameStore } from '../state/gameStore.ts';

type AwardFilter = 'all' | 'unlocked' | 'standard' | 'hidden';

interface AwardsTabProps {
  onEquipTitle?: (titleId: DriverTitleId) => void;
  onEquipEmblem?: (emblemId: ProfileEmblemId) => void;
}

function formatTrustBadge(src: AchievementTrustSource): string {
  switch (src) {
    case 'session_derived':
      return 'Session';
    case 'metric_reported':
      return 'Reported';
    case 'local_only':
    default:
      return 'Local';
  }
}

function formatProgressValue(current: number, target: number, unit: string): string {
  if (unit === 'km') {
    return `${current.toFixed(1)} / ${target} km`;
  }
  return `${Math.floor(current)} / ${target} ${unit}`;
}

export function AwardsTab({ onEquipTitle, onEquipEmblem }: AwardsTabProps) {
  const records = useGameStore((s) => s.records);
  const metrics = useGameStore((s) => s.metrics);
  const unlocked = useGameStore((s) => s.unlockedAchievements);
  const equipped = useGameStore((s) => s.equippedCosmetics);
  const setEquippedTitle = useGameStore((s) => s.setEquippedTitle);
  const setEquippedEmblem = useGameStore((s) => s.setEquippedEmblem);

  const [filter, setFilter] = useState<AwardFilter>('all');

  const unlockedMap = useMemo(
    () => new Map(unlocked.map((r) => [r.achievementId, r])),
    [unlocked],
  );
  const unlockedIds = useMemo(() => new Set(unlockedMap.keys()), [unlockedMap]);
  const evalInput = useMemo(
    () => buildEvaluationInput(records, metrics, progressService.getSessions()),
    [records, metrics],
  );
  const summary = useMemo(() => summarizeAwards(unlockedIds), [unlockedIds]);

  const handleEquipTitle = (id: DriverTitleId) => {
    setEquippedTitle(id);
    onEquipTitle?.(id);
  };

  const handleEquipEmblem = (id: ProfileEmblemId) => {
    setEquippedEmblem(id);
    onEquipEmblem?.(id);
  };

  const visibleItems = useMemo(() => {
    return ACHIEVEMENT_CATALOG.filter((def) => {
      const isUnlocked = unlockedIds.has(def.id);
      if (filter === 'unlocked') return isUnlocked;
      if (filter === 'standard') return !def.isHidden;
      if (filter === 'hidden') return def.isHidden;
      return true;
    }).filter((def) => {
      // Collapse locked True Secrets into a single undiscovered count card.
      if (def.isHidden && def.visibility === 'true_secret' && !unlockedIds.has(def.id)) {
        return false;
      }
      return true;
    });
  }, [filter, unlockedIds]);

  const showUndiscoveredCount =
    (filter === 'all' || filter === 'hidden') && summary.undiscoveredTrueSecrets > 0;

  return (
    <div className="awards-wrap" data-testid="awards-tab">
      <div className="awards-toolbar">
        <div className="awards-counts">
          <span data-testid="awards-standard-count">
            <strong>{summary.standardUnlocked}</strong>/{summary.standardTotal} Standard
          </span>
          <span className="poster-rec-sep" aria-hidden="true" />
          <span data-testid="awards-hidden-count">
            <strong>{summary.hiddenUnlocked}</strong>/{summary.hiddenTotal} Hidden
          </span>
        </div>

        <div className="awards-filters" role="tablist" aria-label="Filter awards">
          {(['all', 'unlocked', 'standard', 'hidden'] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              className={`awards-filter-pill${filter === f ? ' is-active' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Cosmetic Flair Equip Strip (Titles & Emblems) */}
      <section className="awards-cosmetics">
        <div className="awards-cosmetic-group">
          <span className="bento-kicker">Emblem Flair</span>
          <div className="awards-emblem-row">
            {PROFILE_EMBLEMS.map((em) => {
              const ok = isEmblemUnlocked(em.id, unlockedIds);
              const active = equipped.emblemId === em.id;
              return (
                <button
                  key={em.id}
                  type="button"
                  disabled={!ok}
                  className={`awards-chip-btn${active ? ' is-active' : ''}`}
                  onClick={() => handleEquipEmblem(em.id)}
                  title={ok ? em.label : `Locked: ${em.label}`}
                  data-testid={`equip-emblem-${em.id}`}
                >
                  <span className={`emblem-dot emblem-${em.id}`} aria-hidden="true" />
                  <span>{em.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="awards-cosmetic-group">
          <span className="bento-kicker">Equipped Title</span>
          <div className="awards-emblem-row">
            {DRIVER_TITLES.filter((t) => t.id === 'none' || isTitleUnlocked(t.id, unlockedIds)).map(
              (t) => {
                const active = equipped.titleId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`awards-chip-btn${active ? ' is-active' : ''}`}
                    onClick={() => handleEquipTitle(t.id)}
                    data-testid={`equip-title-${t.id}`}
                  >
                    <span>{t.id === 'none' ? 'None' : t.label}</span>
                  </button>
                );
              },
            )}
          </div>
        </div>
      </section>

      {/* Achievement List */}
      <div className="awards-grid">
        {visibleItems.map((def) => {
          const rec = unlockedMap.get(def.id);
          const isUnlocked = Boolean(rec);
          const prog = getAchievementProgress(def, evalInput, unlockedIds);
          const titleReward = getTitleRewardForAchievement(def.id);
          const tierColor = TIER_COLORS[def.tier];
          const isLockedHinted = def.isHidden && !isUnlocked;

          return (
            <article
              key={def.id}
              className={`award-card${isUnlocked ? ' is-unlocked' : ''}${def.isHidden ? ' is-secret' : ''}`}
              data-testid={`award-card-${def.id}`}
            >
              <div className="award-card-head">
                <span
                  className="award-tier-dot"
                  style={{
                    backgroundColor: isUnlocked ? tierColor : 'rgba(243,241,237,0.2)',
                    boxShadow: isUnlocked ? `0 0 10px ${tierColor}` : 'none',
                  }}
                  aria-hidden="true"
                />
                <div className="award-card-title-wrap">
                  <strong>{isLockedHinted ? 'Hidden Award' : def.title}</strong>
                  <span className="award-tier-tag">{def.tier}</span>
                </div>
                {rec && (
                  <span className="award-trust-tag">{formatTrustBadge(rec.trustSource)}</span>
                )}
              </div>

              <p className="award-card-desc">
                {isLockedHinted ? `"${def.hint ?? 'Keep driving into the night.'}"` : def.description}
              </p>

              {!def.isHidden && !isUnlocked && (
                <div className="award-progress">
                  <div className="stats-bar-track">
                    <div
                      className="stats-bar-fill"
                      style={{ width: `${Math.round(prog.ratio * 100)}%` }}
                    />
                  </div>
                  <span className="award-progress-text">
                    {formatProgressValue(prog.current, prog.target, def.unit)}
                  </span>
                </div>
              )}

              {isUnlocked && titleReward && (
                <div className="award-card-foot">
                  <span className="award-reward-hint">Title: {titleReward.label}</span>
                  <button
                    type="button"
                    className={`awards-mini-btn${equipped.titleId === titleReward.id ? ' is-active' : ''}`}
                    onClick={() => handleEquipTitle(titleReward.id)}
                  >
                    {equipped.titleId === titleReward.id ? 'Equipped' : 'Equip'}
                  </button>
                </div>
              )}
            </article>
          );
        })}

        {showUndiscoveredCount && (
          <article className="award-card is-undiscovered-box" data-testid="awards-undiscovered-card">
            <span className="bento-kicker">Undiscovered</span>
            <strong>
              +{summary.undiscoveredTrueSecrets} Secret{' '}
              {summary.undiscoveredTrueSecrets === 1 ? 'Award' : 'Awards'}
            </strong>
            <p className="award-card-desc">Some roads only reveal themselves when you stray.</p>
          </article>
        )}

        {visibleItems.length === 0 && !showUndiscoveredCount && (
          <div className="award-empty">No awards match this filter yet.</div>
        )}
      </div>
    </div>
  );
}
