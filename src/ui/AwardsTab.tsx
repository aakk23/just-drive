import { useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { GameEngine } from '../engine/GameEngine.ts';
import {
  ACHIEVEMENT_CATALOG,
  ACHIEVEMENT_MAP,
  TIER_COLORS,
  type AchievementDefinition,
} from '../progress/achievementCatalog.ts';
import {
  buildEvaluationInput,
  getAchievementProgress,
  summarizeAwards,
} from '../progress/achievements.ts';
import {
  DRIVER_TITLES,
  DRIVER_TITLE_MAP,
  PROFILE_EMBLEMS,
  getEmblemsForAchievement,
  getTitleRewardForAchievement,
  isEmblemUnlocked,
  isPaintUnlocked,
  isTitleUnlocked,
  type DriverTitleId,
  type ProfileEmblemId,
} from '../progress/cosmeticRewards.ts';
import { getSafeDisplayNickname } from '../progress/nickname.ts';
import { progressService } from '../progress/progressService.ts';
import { useGameStore } from '../state/gameStore.ts';
import {
  PLAYER_CAR_COLOR_MAP,
  PLAYER_CAR_COLORS,
} from '../vehicle/vehicleColors.ts';
import { EmblemCrest } from './EmblemCrest.tsx';
import { getEmblemDescription, getEmblemPlateClass } from './emblemCrestUtils.ts';
import {
  CheckIcon,
  GaugeIcon,
  LockIcon,
  SparkIcon,
  TrophyIcon,
} from './Icons.tsx';

type AwardsSubView = 'achievements' | 'badge';
type AwardFilter = 'in_progress' | 'unlocked' | 'secrets' | 'all';

interface AwardsTabProps {
  engineRef?: React.RefObject<GameEngine | null>;
  onEquipTitle?: (titleId: DriverTitleId) => void;
  onEquipEmblem?: (emblemId: ProfileEmblemId) => void;
}

function formatProgressValue(current: number, target: number, unit: string): string {
  if (unit === 'km') {
    return `${current.toFixed(1)} / ${target} km`;
  }
  return `${Math.floor(current)} / ${target} ${unit}`;
}

function getRewardLabelForAchievement(def: AchievementDefinition): string | null {
  const parts: string[] = [];
  const titleReward = getTitleRewardForAchievement(def.id);
  if (titleReward) {
    parts.push(`${titleReward.label} title`);
  }
  const emblemRewards = getEmblemsForAchievement(def.id);
  for (const em of emblemRewards) {
    parts.push(`${em.label} crest`);
  }
  const paintReward = PLAYER_CAR_COLORS.find((c) => c.requiredAchievementId === def.id);
  if (paintReward) {
    parts.push(`${paintReward.label} paint`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

function getEmblemUnlockHint(emblemId: ProfileEmblemId): string {
  const em = PROFILE_EMBLEMS.find((e) => e.id === emblemId);
  const reqs = em?.requiredAchievementIds;
  if (!reqs || reqs.length === 0) return 'Default';
  const def = ACHIEVEMENT_MAP[reqs[0]!];
  if (!def) return 'Locked';
  if (def.isHidden) return 'Secret award';
  return `${def.target} ${def.unit}`;
}

export function AwardsTab({ engineRef, onEquipTitle, onEquipEmblem }: AwardsTabProps) {
  const { accountState, equipCosmeticRemote } = useAuth();
  const records = useGameStore((s) => s.records);
  const metrics = useGameStore((s) => s.metrics);
  const nickname = useGameStore((s) => s.nickname);
  const unlocked = useGameStore((s) => s.unlockedAchievements);
  const equipped = useGameStore((s) => s.equippedCosmetics);
  const playerCarColor = useGameStore((s) => s.playerCarColor);
  const setEquippedTitle = useGameStore((s) => s.setEquippedTitle);
  const setEquippedEmblem = useGameStore((s) => s.setEquippedEmblem);

  const [subView, setSubView] = useState<AwardsSubView>('achievements');
  const [filter, setFilter] = useState<AwardFilter>('in_progress');
  const [lockedPaintHint, setLockedPaintHint] = useState<string | null>(null);

  const isSignedIn = accountState === 'authenticated' || accountState === 'offline_authenticated';
  const displayName = getSafeDisplayNickname(nickname, isSignedIn);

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

  const totalUnlocked = summary.standardUnlocked + summary.hiddenUnlocked;
  const totalCount = summary.standardTotal + summary.hiddenTotal;
  const overallPct = totalCount > 0 ? Math.round((totalUnlocked / totalCount) * 100) : 0;

  const activeEmblemMeta =
    PROFILE_EMBLEMS.find((e) => e.id === equipped.emblemId) ?? PROFILE_EMBLEMS[0]!;
  const activeTitleLabel =
    equipped.titleId !== 'none' ? DRIVER_TITLE_MAP[equipped.titleId]?.label : null;
  const activePaintSpec = PLAYER_CAR_COLOR_MAP[playerCarColor];

  const handleEquipTitle = (id: DriverTitleId) => {
    setEquippedTitle(id);
    onEquipTitle?.(id);
  };

  const handleEquipEmblem = (id: ProfileEmblemId) => {
    setEquippedEmblem(id);
    onEquipEmblem?.(id);
  };

  const visibleItems = useMemo(() => {
    const filtered = ACHIEVEMENT_CATALOG.filter((def) => {
      const isUnlocked = unlockedIds.has(def.id);
      if (filter === 'unlocked') return isUnlocked;
      if (filter === 'in_progress') return !isUnlocked;
      if (filter === 'secrets') return def.isHidden;
      return true;
    }).filter((def) => {
      // Collapse locked True Secrets into a single undiscovered row.
      if (def.isHidden && def.visibility === 'true_secret' && !unlockedIds.has(def.id)) {
        return false;
      }
      return true;
    });

    // Sort in-progress items closest to completion first so players see achievable goals right away.
    if (filter === 'in_progress') {
      return [...filtered].sort((a, b) => {
        if (a.isHidden !== b.isHidden) return a.isHidden ? 1 : -1;
        const pa = getAchievementProgress(a, evalInput, unlockedIds).ratio;
        const pb = getAchievementProgress(b, evalInput, unlockedIds).ratio;
        return pb - pa;
      });
    }
    return filtered;
  }, [filter, unlockedIds, evalInput]);

  const showUndiscoveredRow =
    (filter === 'all' || filter === 'secrets' || filter === 'in_progress') &&
    summary.undiscoveredTrueSecrets > 0;

  return (
    <div className="awards-wrap" data-testid="awards-tab">
      {/* Clean top bar: Achievements list vs My Badge & Style customizer */}
      <div className="hub-awards-top">
        <div className="hub-seg" role="tablist" aria-label="Awards view">
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'achievements'}
            className={`hub-seg-btn${subView === 'achievements' ? ' is-active' : ''}`}
            onClick={() => setSubView('achievements')}
            data-testid="awards-sub-achievements"
          >
            Achievements
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'badge'}
            className={`hub-seg-btn${subView === 'badge' ? ' is-active' : ''}`}
            onClick={() => setSubView('badge')}
            data-testid="awards-sub-badge"
          >
            My Badge &amp; Style
          </button>
        </div>
        <span className="hub-awards-summary" data-testid="awards-standard-count">
          <strong>{totalUnlocked}</strong> of {totalCount} unlocked
          <span className="sr-only" data-testid="awards-hidden-count">
            {summary.hiddenUnlocked}/{summary.hiddenTotal}
          </span>
        </span>
      </div>

      {subView === 'achievements' ? (
        <div className="ach-view">
          {/* Slim overall progress bar + plain-English filters */}
          <div className="ach-filter-panel">
            <div className="stats-bar-track">
              <div className="stats-bar-fill" style={{ width: `${overallPct}%` }} />
            </div>
            <div className="ach-filter-row" role="tablist" aria-label="Filter achievements">
              {(
                [
                  ['in_progress', 'In Progress'],
                  ['unlocked', 'Unlocked'],
                  ['secrets', 'Secrets'],
                  ['all', 'All'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  className={`ach-filter-pill${filter === id ? ' is-active' : ''}`}
                  onClick={() => setFilter(id)}
                  data-testid={`awards-filter-${id}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Calm single-column scannable rows */}
          <div className="ach-list">
            {visibleItems.map((def) => {
              const isUnlocked = unlockedIds.has(def.id);
              const prog = getAchievementProgress(def, evalInput, unlockedIds);
              const tierColor = TIER_COLORS[def.tier];
              const isLockedHinted = def.isHidden && !isUnlocked;
              const rewardLabel = getRewardLabelForAchievement(def);

              return (
                <article
                  key={def.id}
                  className={`ach-row${isUnlocked ? (def.isHidden ? ' is-secret-unlocked' : ' is-unlocked') : ''}`}
                  data-testid={`award-card-${def.id}`}
                >
                  <div
                    className="ach-icon"
                    style={{
                      borderColor: isUnlocked ? tierColor : 'rgba(243, 241, 237, 0.18)',
                      backgroundColor: isUnlocked ? `${tierColor}1f` : 'rgba(255, 255, 255, 0.025)',
                      color: isUnlocked ? tierColor : 'rgba(243, 241, 237, 0.42)',
                      boxShadow: isUnlocked ? `0 0 14px ${tierColor}40` : 'none',
                    }}
                    aria-hidden="true"
                  >
                    {isUnlocked ? (
                      def.isHidden ? <SparkIcon size={17} /> : <TrophyIcon size={16} />
                    ) : isLockedHinted ? (
                      <LockIcon size={15} />
                    ) : (
                      <GaugeIcon size={16} />
                    )}
                  </div>

                  <div className="ach-body">
                    <div className="ach-title-line">
                      <strong>{isLockedHinted ? 'Hidden Award' : def.title}</strong>
                      {def.isHidden && isUnlocked && <span className="ach-secret-pill">Secret</span>}
                    </div>
                    <p className="ach-desc">
                      {isLockedHinted
                        ? `Hint: ${def.hint ?? 'Keep driving into the night.'}`
                        : def.description}
                    </p>
                    {!isLockedHinted && rewardLabel && (
                      <span className={`ach-reward${isUnlocked ? ' is-earned' : ''}`}>
                        {isUnlocked ? 'Unlocked reward:' : 'Reward:'} {rewardLabel}
                      </span>
                    )}
                  </div>

                  <div className="ach-status">
                    {isUnlocked ? (
                      <span className="ach-done-label">
                        <CheckIcon size={14} /> Unlocked
                      </span>
                    ) : isLockedHinted ? (
                      <span className="ach-hint-label">Undiscovered</span>
                    ) : (
                      <>
                        <span className="ach-prog-text">
                          {formatProgressValue(prog.current, prog.target, def.unit)}
                        </span>
                        <div className="stats-bar-track ach-prog-bar">
                          <div
                            className="stats-bar-fill"
                            style={{ width: `${Math.round(prog.ratio * 100)}%` }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}

            {showUndiscoveredRow && (
              <article className="ach-row is-undiscovered" data-testid="awards-undiscovered-card">
                <div className="ach-icon is-dashed" aria-hidden="true">
                  <LockIcon size={15} />
                </div>
                <div className="ach-body">
                  <strong>
                    +{summary.undiscoveredTrueSecrets} Hidden{' '}
                    {summary.undiscoveredTrueSecrets === 1 ? 'Secret' : 'Secrets'}
                  </strong>
                  <p className="ach-desc">
                    Some awards only appear after you discover them on the road.
                  </p>
                </div>
              </article>
            )}

            {visibleItems.length === 0 && !showUndiscoveredRow && (
              <div className="award-empty">
                {filter === 'unlocked'
                  ? 'No achievements unlocked yet — take a night drive to earn your first crest.'
                  : 'Every achievement in this view is complete.'}
              </div>
            )}
          </div>

          <div className="ach-footer">
            <span>Unlocked crests, titles &amp; paints appear in My Badge &amp; Style.</span>
            <button
              type="button"
              className="hub-ghost-btn"
              onClick={() => setSubView('badge')}
            >
              Customize Badge →
            </button>
          </div>
        </div>
      ) : (
        <div className="badge-view">
          {/* Hero Live Nameplate Preview — shows the real visual difference instantly */}
          <section
            className={`badge-preview-plate ${getEmblemPlateClass(equipped.emblemId)}`}
            aria-label="Live driver nameplate preview"
          >
            <div className="badge-preview-left">
              <EmblemCrest
                emblemId={equipped.emblemId}
                initial={displayName}
                size={62}
                paintHex={activePaintSpec.swatchHex}
              />
              <div className="badge-preview-id">
                <span className="bento-kicker">Live Rankings Nameplate</span>
                <strong className="badge-preview-name">{displayName}</strong>
                <div className="badge-preview-meta">
                  {activeTitleLabel ? (
                    <span className="badge-preview-title">{activeTitleLabel}</span>
                  ) : (
                    <span className="badge-preview-muted">No title equipped</span>
                  )}
                  <span className="badge-preview-sep" aria-hidden="true">·</span>
                  <span className="badge-preview-paint">
                    <i
                      className="badge-paint-dot"
                      style={{ backgroundColor: activePaintSpec.swatchHex }}
                    />
                    {activePaintSpec.label}
                  </span>
                </div>
              </div>
            </div>
            <div className="badge-preview-right">
              <span className="bento-kicker">Equipped Frame</span>
              <strong>{activeEmblemMeta.label}</strong>
              <span>{getEmblemDescription(activeEmblemMeta.id)}</span>
            </div>
          </section>

          {/* 1. Distinct SVG Emblem Crest Picker */}
          <section className="badge-section">
            <div className="badge-section-head">
              <span className="bento-kicker">1 · Emblem Crest</span>
              <span className="badge-section-note">
                Updates your crest &amp; glow on Rankings and the Start Menu
              </span>
            </div>
            <div className="badge-emblem-grid">
              {PROFILE_EMBLEMS.map((em) => {
                const ok = isEmblemUnlocked(em.id, unlockedIds);
                const active = equipped.emblemId === em.id;
                const hint = getEmblemUnlockHint(em.id);
                return (
                  <button
                    key={em.id}
                    type="button"
                    disabled={!ok}
                    className={`badge-emblem-card${active ? ` is-active ${getEmblemPlateClass(em.id)}` : ''}${!ok ? ' is-locked' : ''}`}
                    onClick={() => handleEquipEmblem(em.id)}
                    title={ok ? `${em.label} — ${getEmblemDescription(em.id)}` : `Unlock: ${hint}`}
                    data-testid={`equip-emblem-${em.id}`}
                  >
                    <div className="badge-emblem-art">
                      <EmblemCrest
                        emblemId={em.id}
                        initial={displayName}
                        size={42}
                      />
                    </div>
                    <strong className="badge-emblem-name">{em.label}</strong>
                    <span className="badge-emblem-sub">
                      {active ? 'Equipped' : ok ? 'Tap to equip' : hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Driver Title & 3. Car Paint */}
          <div className="badge-lower-grid">
            <section className="badge-lower-card">
              <span className="bento-kicker">2 · Driver Title</span>
              <div className="badge-title-row">
                {DRIVER_TITLES.map((t) => {
                  const ok = t.id === 'none' || isTitleUnlocked(t.id, unlockedIds);
                  const active = equipped.titleId === t.id;
                  const reqDef = t.requiredAchievementId
                    ? ACHIEVEMENT_MAP[t.requiredAchievementId]
                    : null;
                  const lockHint = reqDef
                    ? reqDef.isHidden
                      ? 'Secret award'
                      : `Unlock: ${reqDef.title}`
                    : 'Locked';
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!ok}
                      className={`badge-title-pill${active ? ' is-active' : ''}`}
                      onClick={() => handleEquipTitle(t.id)}
                      title={ok ? t.label : lockHint}
                      data-testid={`equip-title-${t.id}`}
                    >
                      <span>{t.id === 'none' ? 'No Title' : t.label}</span>
                      {!ok && <LockIcon size={10} />}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="badge-lower-card">
              <div className="badge-section-head">
                <span className="bento-kicker">3 · Car Paint</span>
                <span className="badge-section-note">
                  {lockedPaintHint ?? activePaintSpec.label}
                </span>
              </div>
              <div className="badge-paint-row" role="radiogroup" aria-label="Car paint colour">
                {PLAYER_CAR_COLORS.map((c) => {
                  const selected = c.id === playerCarColor;
                  const ok = isPaintUnlocked(c.id, unlockedIds);
                  const reqDef = c.requiredAchievementId
                    ? ACHIEVEMENT_MAP[c.requiredAchievementId]
                    : null;
                  const hintLabel = !ok && reqDef
                    ? reqDef.isHidden
                      ? 'Hidden award'
                      : `Unlock: ${reqDef.title}`
                    : c.label;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-disabled={!ok}
                      aria-label={ok ? c.label : `${c.label} (${hintLabel})`}
                      title={hintLabel}
                      className={`color-swatch${selected ? ' color-swatch-active' : ''}${!ok ? ' color-swatch-locked' : ''}`}
                      style={{ backgroundColor: c.swatchHex }}
                      onClick={() => {
                        if (!ok) {
                          setLockedPaintHint(hintLabel);
                          return;
                        }
                        setLockedPaintHint(null);
                        engineRef?.current?.setPlayerCarColor(c.id);
                        void equipCosmeticRemote('paint', c.id).catch(() => {});
                      }}
                      data-testid={`awards-color-${c.id}`}
                    />
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
