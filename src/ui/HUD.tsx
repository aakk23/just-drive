import { useEffect, useState } from 'react';
import type { GameEngine } from '../engine/GameEngine.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import { PauseIcon } from './Icons.tsx';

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
 * Minimal Poster HUD — zero-chrome floating whisper numerals with a 2px Horizon Lightbar boost line.
 * Positioned bottom-left on desktop, top-left on mobile/coarse viewports so touch controls never obscure it.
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
      const nextSpeed = Math.round(p.speedKmh);
      const nextBoost = Math.round(Math.max(0, Math.min(1, p.boostCharge)) * 100);
      const nextOdo = Math.floor(p.distanceMeters / 10); // 0.01 km resolution
      setReadout((prev) => {
        if (
          Math.round(prev.speedKmh) === nextSpeed &&
          prev.gear === p.gear &&
          Math.floor(prev.distanceMeters / 10) === nextOdo &&
          Math.round(Math.max(0, Math.min(1, prev.boostCharge)) * 100) === nextBoost &&
          prev.boostActive === p.boostActive
        ) {
          return prev;
        }
        return {
          speedKmh: p.speedKmh,
          gear: p.gear,
          distanceMeters: p.distanceMeters,
          boostCharge: p.boostCharge,
          boostActive: p.boostActive,
        };
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [engineRef]);

  if (!started || paused) {
    return null;
  }

  const boostPct = Math.round(Math.max(0, Math.min(1, readout.boostCharge)) * 100);

  return (
    <>
      {/* Bare floating speed readout (no box card chrome) */}
      <div
        className={`hud-whisper${readout.boostActive ? ' is-boosting' : ''}`}
        data-testid="hud-speed"
      >
        <div className="hud-whisper-main">
          <span className="hud-whisper-speed">{Math.round(readout.speedKmh)}</span>
          <div className="hud-whisper-meta">
            <span className="hud-whisper-gear" data-testid="hud-gear">
              {readout.gear < 0 ? 'R' : readout.gear}
            </span>
            <span className="hud-whisper-unit">KM/H</span>
          </div>
        </div>

        <div className="hud-whisper-sub">
          <div
            className={`hud-lightbar-track${readout.boostActive ? ' is-active' : ''}`}
            title="Boost (Hold Shift)"
            aria-label={`Boost ${boostPct}%`}
            data-testid="hud-boost-bar"
          >
            <div className="hud-lightbar-fill" style={{ width: `${boostPct}%` }} />
          </div>

          <span
            className="hud-whisper-odo"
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
      </div>

      {/* Whisper circular Pause button top-right */}
      <button
        type="button"
        className="hud-pause-circle"
        onClick={() => engineRef.current?.togglePause()}
        title="Pause (P / Esc)"
        aria-label="Pause"
        data-testid="btn-pause"
      >
        <PauseIcon size={15} />
      </button>

      {wrongWayVisible && (
        <div className="hud-wrong-way" role="status" aria-live="polite" data-testid="hud-wrong-way">
          <span>WRONG WAY</span>
          <div className="jd-lightbar-line hud-wrong-way-bar" aria-hidden="true" />
        </div>
      )}

      {sinisterMessage && (
        <div
          className="hud-sinister-notice"
          role="alert"
          aria-live="assertive"
          data-testid="hud-sinister-notice"
        >
          <div className="jd-lightbar-line hud-sinister-bar" aria-hidden="true" />
          <p className="hud-sinister-text">{sinisterMessage}</p>
          <div className="jd-lightbar-line hud-sinister-bar is-bottom" aria-hidden="true" />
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
