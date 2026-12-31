import { useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { GameEngine } from '../engine/GameEngine.ts';
import { ACHIEVEMENT_MAP } from '../progress/achievementCatalog.ts';
import { isPaintUnlocked } from '../progress/cosmeticRewards.ts';
import { useGameStore } from '../state/gameStore.ts';
import {
  PLAYER_CAR_COLOR_MAP,
  PLAYER_CAR_COLORS,
} from '../vehicle/vehicleColors.ts';

interface CarColorSwatchesProps {
  engineRef: React.RefObject<GameEngine | null>;
  variant: 'start' | 'pause';
}

export function CarColorSwatches({ engineRef, variant }: CarColorSwatchesProps) {
  const { equipCosmeticRemote } = useAuth();
  const playerCarColor = useGameStore((s) => s.playerCarColor);
  const unlocked = useGameStore((s) => s.unlockedAchievements);
  const [lockedHint, setLockedHint] = useState<string | null>(null);

  const unlockedIds = useMemo(
    () => new Set(unlocked.map((r) => r.achievementId)),
    [unlocked],
  );
  const activeSpec = PLAYER_CAR_COLOR_MAP[playerCarColor];
  const prefix = variant === 'start' ? 'start' : 'pause';

  return (
    <div
      className={variant === 'start' ? 'setup-paint-group' : 'bento-paint-wrap'}
      data-testid={`${prefix}-car-color`}
    >
      <div className="swatch-head">
        <span className="bento-kicker">Paint</span>
        <span
          className="swatch-active-name"
          data-testid={`${prefix}-car-color-name`}
        >
          {lockedHint ?? activeSpec.label}
        </span>
      </div>

      <div
        className={variant === 'pause' ? 'color-swatches color-swatches-grid' : 'color-swatches'}
        role="radiogroup"
        aria-label="Car paint colour"
      >
        {PLAYER_CAR_COLORS.map((c) => {
          const selected = c.id === playerCarColor;
          const isUnlocked = isPaintUnlocked(c.id, unlockedIds);
          const reqDef = c.requiredAchievementId
            ? ACHIEVEMENT_MAP[c.requiredAchievementId]
            : null;
          const hintLabel = !isUnlocked && reqDef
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
              aria-disabled={!isUnlocked}
              aria-label={isUnlocked ? c.label : `${c.label} (${hintLabel})`}
              title={hintLabel}
              className={`color-swatch${selected ? ' color-swatch-active' : ''}${!isUnlocked ? ' color-swatch-locked' : ''}`}
              style={{ backgroundColor: c.swatchHex }}
              onClick={() => {
                if (!isUnlocked) {
                  setLockedHint(hintLabel);
                  return;
                }
                setLockedHint(null);
                engineRef.current?.setPlayerCarColor(c.id);
                void equipCosmeticRemote('paint', c.id).catch(() => {});
              }}
              data-testid={`${prefix}-color-${c.id}`}
            />
          );
        })}
      </div>
    </div>
  );
}
