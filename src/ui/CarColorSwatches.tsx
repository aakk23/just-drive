import type { GameEngine } from '../engine/GameEngine.ts';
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
  const playerCarColor = useGameStore((s) => s.playerCarColor);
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
          {activeSpec.label}
        </span>
      </div>

      <div
        className={variant === 'pause' ? 'color-swatches color-swatches-grid' : 'color-swatches'}
        role="radiogroup"
        aria-label="Car paint colour"
      >
        {PLAYER_CAR_COLORS.map((c) => {
          const selected = c.id === playerCarColor;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={c.label}
              title={c.label}
              className={`color-swatch${selected ? ' color-swatch-active' : ''}`}
              style={{ backgroundColor: c.swatchHex }}
              onClick={() => engineRef.current?.setPlayerCarColor(c.id)}
              data-testid={`${prefix}-color-${c.id}`}
            />
          );
        })}
      </div>
    </div>
  );
}
