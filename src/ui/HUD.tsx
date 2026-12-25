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
  headingDeg: number;
}

export function HUD({ engineRef }: HudProps) {
  const started = useGameStore((s) => s.started);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const headlightsOn = useGameStore((s) => s.headlightsOn);
  const weatherMode = useGameStore((s) => s.weatherMode);
  const paused = useGameStore((s) => s.paused);
  const newBestReached = useGameStore((s) => s.newBestReached);
  const records = useGameStore((s) => s.records);

  const weatherLabel =
    weatherMode === 'dynamic'
      ? 'Auto'
      : weatherMode === 'rain_fog'
        ? 'Rain+Fog'
        : weatherMode.charAt(0).toUpperCase() + weatherMode.slice(1);
  const diagnosticsOpen = useGameStore((s) => s.diagnosticsOpen);
  const toggleDiagnostics = useGameStore((s) => s.toggleDiagnostics);
  const audioOpen = useGameStore((s) => s.audioOpen);
  const toggleAudioPanel = useGameStore((s) => s.toggleAudioPanel);

  const [readout, setReadout] = useState<HudReadout>({
    speedKmh: 0,
    gear: 1,
    distanceMeters: 0,
    headingDeg: 0,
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
        headingDeg: p.headingDeg,
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [engineRef]);

  if (!started) {
    return null;
  }

  return (
    <>
      <div className="hud-topbar">
        <div className="hud-chip hud-speed-chip" data-testid="hud-speed">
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

        <div className="hud-actions">
          <button
            type="button"
            className="hud-btn"
            onClick={() => engineRef.current?.toggleCamera()}
            title="Toggle camera (C)"
            data-testid="btn-camera"
          >
            {cameraMode === 'cockpit' ? 'Cockpit' : 'Chase'}
          </button>
          <button
            type="button"
            className={`hud-btn ${headlightsOn ? 'hud-btn-active' : ''}`}
            onClick={() => engineRef.current?.toggleHeadlights()}
            title="Toggle headlights (L)"
            data-testid="btn-lights"
          >
            {headlightsOn ? 'Lights ON' : 'Lights OFF'}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => engineRef.current?.cycleWeather()}
            title="Cycle weather mode"
            data-testid="btn-weather"
          >
            {weatherLabel}
          </button>
          <button
            type="button"
            className={`hud-btn ${audioOpen ? 'hud-btn-active' : ''}`}
            onClick={() => {
              engineRef.current?.audio.unlock();
              toggleAudioPanel();
            }}
            title="Sound & SFX settings (M to mute)"
            data-testid="btn-audio"
          >
            SFX
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => engineRef.current?.togglePause()}
            title="Pause (P / Esc)"
            data-testid="btn-pause"
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            className={`hud-btn hud-btn-icon ${diagnosticsOpen ? 'hud-btn-active' : ''}`}
            onClick={toggleDiagnostics}
            title="Toggle diagnostics"
            data-testid="diagnostics-toggle"
          >
            {diagnosticsOpen ? 'Hide Diag' : 'Diag'}
          </button>
        </div>
      </div>

      {/* Subtle heading compass (desktop only — keeps mobile touch area clear) */}
      <div className="hud-compass" aria-hidden="true">
        <span className="compass-n">N</span>
        <div
          className="compass-arrow"
          style={{ transform: `rotate(${-readout.headingDeg}deg)` }}
        />
      </div>

      <div className="hud-hint" aria-hidden="true">
        <span><kbd>W</kbd> Accelerate</span>
        <span><kbd>S</kbd> Brake</span>
        <span><kbd>A</kbd><kbd>D</kbd> Steer</span>
        <span><kbd>Space</kbd> Handbrake</span>
        <span><kbd>C</kbd> Camera</span>
        <span><kbd>L</kbd> Lights</span>
        <span><kbd>P</kbd> Pause</span>
      </div>
    </>
  );
}
