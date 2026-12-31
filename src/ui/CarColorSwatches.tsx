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
      className={variant === 'start' ? 'start-color-row' : 'pause-group'}
      data-testid={`${prefix}-car-color`}
    >
      <div className={variant === 'start' ? 'start-color-head' : 'pause-color-head'}>
        <span className={variant === 'start' ? 'start-color-label' : 'pause-label'}>
          Paint
        </span>
        <span
          className={variant === 'start' ? 'start-color-name' : 'pause-color-name'}
          data-testid={`${prefix}-car-color-name`}
        >
          {activeSpec.label}
        </span>
      </div>

      <div className="color-swatches" role="radiogroup" aria-label="Car paint colour">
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
              className={`color-swatch ${selected ? 'color-swatch-active' : ''} ${
                variant === 'start' ? 'color-swatch-sm' : ''
              }`}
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
