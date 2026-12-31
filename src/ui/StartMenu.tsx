import type { GameEngine } from '../engine/GameEngine.ts';
import { GRAPHICS_PRESETS, TRAFFIC_DENSITY_PRESETS } from '../state/graphicsSettings.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import { SCENERY_OPTIONS } from '../world/types.ts';
import { CarColorSwatches } from './CarColorSwatches.tsx';

interface StartMenuProps {
  engineRef: React.RefObject<GameEngine | null>;
}

export function StartMenu({ engineRef }: StartMenuProps) {
  const started = useGameStore((s) => s.started);
  const rendererStatus = useGameStore((s) => s.rendererStatus);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const weatherMode = useGameStore((s) => s.weatherMode);
  const scenery = useGameStore((s) => s.scenery);
  const graphicsPreset = useGameStore((s) => s.graphicsPreset);
  const trafficDensity = useGameStore((s) => s.trafficDensity);
  const records = useGameStore((s) => s.records);
  const sceneryLabel =
    SCENERY_OPTIONS.find((o) => o.id === scenery)?.label.toUpperCase() ?? 'FOREST';

  if (
    started ||
    rendererStatus === 'unavailable' ||
    rendererStatus === 'error' ||
    rendererStatus === 'context_lost'
  ) {
    return null;
  }

  const weatherLabel =
    weatherMode === 'dynamic'
      ? 'AUTO'
      : weatherMode === 'rain_fog'
        ? 'RAIN+FOG'
        : weatherMode.toUpperCase();

  return (
    <div className="start-overlay" role="dialog" aria-modal="true" data-testid="start-menu">
      <div className="start-hud">
        <div className="start-brand">
          <h1 className="start-wordmark">Just Drive</h1>
          <div className="start-streak" aria-hidden="true" />
        </div>

        <nav className="start-list" aria-label="Start Menu">
          <button
            type="button"
            className="start-item start-item-active"
            onClick={() => engineRef.current?.startDrive()}
            data-testid="btn-start-drive"
            autoFocus
          >
            <span>Start Driving</span>
            <span className="start-item-value" aria-hidden="true">↵</span>
          </button>

          <button
            type="button"
            className="start-item"
            onClick={() => engineRef.current?.cycleScenery()}
            data-testid="start-btn-scenery"
          >
            <span>Scenery</span>
            <span className="start-item-value">{sceneryLabel}</span>
          </button>

          <button
            type="button"
            className="start-item"
            onClick={() => engineRef.current?.toggleCamera()}
            data-testid="start-btn-camera"
          >
            <span>View</span>
            <span className="start-item-value">
              {cameraMode === 'cockpit' ? 'COCKPIT' : 'CHASE'}
            </span>
          </button>

          <button
            type="button"
            className="start-item"
            onClick={() => engineRef.current?.cycleWeather()}
            data-testid="start-btn-weather"
          >
            <span>Weather</span>
            <span className="start-item-value">{weatherLabel}</span>
          </button>

          <button
            type="button"
            className="start-item"
            onClick={() => engineRef.current?.cycleGraphicsPreset()}
            data-testid="start-btn-quality"
          >
            <span>Quality</span>
            <span className="start-item-value">
              {GRAPHICS_PRESETS[graphicsPreset].label.toUpperCase()}
            </span>
          </button>

          <button
            type="button"
            className="start-item"
            onClick={() => engineRef.current?.cycleTrafficDensity()}
            data-testid="start-btn-traffic"
          >
            <span>Traffic</span>
            <span className="start-item-value">
              {TRAFFIC_DENSITY_PRESETS[trafficDensity].label.toUpperCase()}
            </span>
          </button>

          <CarColorSwatches engineRef={engineRef} variant="start" />
        </nav>

        <div className="start-telemetry" data-testid="start-records">
          <div className="start-tel-item">
            <span className="start-tel-label">OVERALL</span>
            <strong data-testid="record-total">
              {formatDistanceKm(records.totalDistanceMeters)}
            </strong>
          </div>
          <div className="start-tel-sep" aria-hidden="true" />
          <div className="start-tel-item">
            <span className="start-tel-label">BEST</span>
            <strong data-testid="record-best">
              {formatDistanceKm(records.bestRunMeters)}
            </strong>
          </div>
        </div>
      </div>

      <a
        href="https://github.com/aakk23"
        target="_blank"
        rel="noopener noreferrer"
        className="start-credit"
        data-testid="start-github-credit"
      >
        Built by <span>aakk23</span>
      </a>
    </div>
  );
}
