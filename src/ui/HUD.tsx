import { useEffect, useState } from 'react';
import type { GameEngine } from '../engine/GameEngine.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';

interface HudProps {
  engineRef: React.RefObject<GameEngine | null>;
}

interface HudReadout {
  speedKmh: number;
  gear: number;
  distanceMeters: number;
  boostCharge: number;
  boostActive: boolean;
}

/**
 * Minimal scenic game-view overlay for both desktop and mobile:
 * shows only the subtle speed/distance readout and the Pause button.
 * All settings, camera, lights, weather, audio, and diagnostics live inside PauseMenu.
 */
export function HUD({ engineRef }: HudProps) {
  const started = useGameStore((s) => s.started);
  const paused = useGameStore((s) => s.paused);
  const newBestReached = useGameStore((s) => s.newBestReached);
  const records = useGameStore((s) => s.records);
  const wrongWayVisible = useGameStore((s) => s.wrongWayVisible);
  const sinisterMessage = useGameStore((s) => s.sinisterMessage);
  const blackoutOpacity = useGameStore((s) => s.blackoutOpacity);

  const [readout, setReadout] = useState<HudReadout>({
    speedKmh: 0,
    gear: 1,
    distanceMeters: 0,
    boostCharge: 1,
    boostActive: false,
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const p = engine.diagnostics.physics;
      setReadout({
        speedKmh: p.speedKmh,
        gear: p.gear,
        distanceMeters: p.distanceMeters,
        boostCharge: p.boostCharge,
        boostActive: p.boostActive,
      });
    }, 80);
    return () => window.clearInterval(id);
  }, [engineRef]);

  if (!started || paused) {
    return null;
  }

  return (
    <>
      <div className="hud-topbar">
        <div className="hud-cluster-left">
          <div
            className={`hud-chip hud-speed-chip${readout.boostActive ? ' hud-speed-boosting' : ''}`}
            data-testid="hud-speed"
          >
            <span className="hud-speed-value">{Math.round(readout.speedKmh)}</span>
            <span className="hud-speed-unit">KM/H</span>
            <span className="hud-gear" data-testid="hud-gear">
              {readout.gear < 0 ? 'R' : readout.gear}
            </span>
            <span
              className="hud-odo"
              data-testid="hud-odo"
              title={`Best single drive: ${formatDistanceKm(records.bestRunMeters)} · Overall: ${formatDistanceKm(records.totalDistanceMeters)}`}
            >
              {(readout.distanceMeters / 1000).toFixed(2)} km
            </span>
            {newBestReached && (
              <span className="hud-best-badge" data-testid="hud-new-best">
                BEST
              </span>
            )}
          </div>
          <div
            className={`hud-boost-track${readout.boostActive ? ' is-active' : ''}`}
            title="Boost (Hold Shift)"
            aria-label={`Boost ${Math.round(readout.boostCharge * 100)}%`}
            data-testid="hud-boost-bar"
          >
            <div
              className="hud-boost-fill"
              style={{ width: `${Math.round(Math.max(0, Math.min(1, readout.boostCharge)) * 100)}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          className="hud-pause-btn"
          onClick={() => engineRef.current?.togglePause()}
          title="Pause (P / Esc)"
          aria-label="Pause"
          data-testid="btn-pause"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4.5" width="4.2" height="15" rx="1.4" />
            <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4" />
          </svg>
          <span className="hud-pause-label">Pause</span>
        </button>
      </div>

      {wrongWayVisible && (
        <div className="hud-wrong-way" role="status" aria-live="polite" data-testid="hud-wrong-way">
          WRONG WAY
        </div>
      )}

      {sinisterMessage && (
        <div
          className="hud-sinister-notice"
          role="alert"
          aria-live="assertive"
          data-testid="hud-sinister-notice"
        >
          {sinisterMessage}
        </div>
      )}

      {blackoutOpacity > 0.005 && (
        <div
          className="screen-blackout"
          style={{ opacity: blackoutOpacity }}
          aria-hidden="true"
          data-testid="screen-blackout"
        />
      )}
    </>
  );
}
