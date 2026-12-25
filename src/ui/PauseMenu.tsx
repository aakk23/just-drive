import type { GameEngine } from '../engine/GameEngine.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { GRAPHICS_PRESETS } from '../state/graphicsSettings.ts';
import { useGameStore } from '../state/gameStore.ts';

interface PauseMenuProps {
  engineRef: React.RefObject<GameEngine | null>;
}

export function PauseMenu({ engineRef }: PauseMenuProps) {
  const paused = useGameStore((s) => s.paused);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const headlightsOn = useGameStore((s) => s.headlightsOn);
  const graphicsPreset = useGameStore((s) => s.graphicsPreset);
  const tiltEnabled = useGameStore((s) => s.tiltSteeringEnabled);
  const tiltMessage = useGameStore((s) => s.tiltMessage);
  const records = useGameStore((s) => s.records);
  const currentRunMeters = useGameStore((s) => s.currentRunMeters);

  if (!paused) {
    return null;
  }

  return (
    <div className="fallback-backdrop" role="dialog" aria-modal="true" data-testid="pause-menu">
      <div className="fallback-card">
        <h2>Paused</h2>
        <p>Just Drive</p>

        <div className="pause-records">
          <div className="pause-record-cell">
            <span>This Drive</span>
            <strong>{formatDistanceKm(currentRunMeters)}</strong>
          </div>
          <div className="pause-record-cell">
            <span>Best Drive</span>
            <strong>{formatDistanceKm(records.bestRunMeters)}</strong>
          </div>
          <div className="pause-record-cell">
            <span>Overall</span>
            <strong>{formatDistanceKm(records.totalDistanceMeters)}</strong>
          </div>
        </div>

        <div className="fallback-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => engineRef.current?.setPaused(false)}
          >
            Resume
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              engineRef.current?.resetVehicle();
              engineRef.current?.setPaused(false);
            }}
          >
            Reset Vehicle
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => engineRef.current?.toggleCamera()}
          >
            Camera: {cameraMode === 'cockpit' ? 'Cockpit' : 'Chase'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => engineRef.current?.toggleHeadlights()}
          >
            Lights: {headlightsOn ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => engineRef.current?.cycleGraphicsPreset()}
            data-testid="pause-btn-quality"
          >
            Quality: {GRAPHICS_PRESETS[graphicsPreset].label}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void engineRef.current?.toggleTiltSteering()}
            data-testid="pause-btn-tilt"
          >
            Tilt Steer: {tiltEnabled ? 'On' : 'Off'}
          </button>
          {tiltEnabled && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => engineRef.current?.calibrateTiltSteering()}
            >
              Calibrate Tilt
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => engineRef.current?.returnToMenu()}
            data-testid="btn-main-menu"
          >
            Main Menu
          </button>
        </div>
        {tiltMessage && <p className="pause-note">{tiltMessage}</p>}
      </div>
    </div>
  );
}
