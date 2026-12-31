import { useEffect, useState } from 'react';
import type { AudioLayer, AudioSnapshot } from '../audio/types.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import {
  GRAPHICS_PRESET_ORDER,
  GRAPHICS_PRESETS,
  TRAFFIC_DENSITY_ORDER,
  TRAFFIC_DENSITY_PRESETS,
} from '../state/graphicsSettings.ts';
import type { WeatherMode } from '../weather/WeatherManager.ts';
import { CarColorSwatches } from './CarColorSwatches.tsx';

interface PauseMenuProps {
  engineRef: React.RefObject<GameEngine | null>;
}

const WEATHER_OPTIONS: ReadonlyArray<{ mode: WeatherMode; label: string }> = [
  { mode: 'dynamic', label: 'Auto' },
  { mode: 'clear', label: 'Clear' },
  { mode: 'fog', label: 'Fog' },
  { mode: 'rain', label: 'Rain' },
  { mode: 'rain_fog', label: 'Rain+Fog' },
];

const AUDIO_SLIDERS: ReadonlyArray<{ key: AudioLayer; label: string }> = [
  { key: 'master', label: 'Master' },
  { key: 'engine', label: 'Engine' },
  { key: 'road', label: 'Road / Tires' },
  { key: 'ambience', label: 'Rain & Wind' },
  { key: 'sfx', label: 'Vehicle SFX' },
];

export function PauseMenu({ engineRef }: PauseMenuProps) {
  const paused = useGameStore((s) => s.paused);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const headlightsOn = useGameStore((s) => s.headlightsOn);
  const weatherMode = useGameStore((s) => s.weatherMode);
  const graphicsPreset = useGameStore((s) => s.graphicsPreset);
  const trafficDensity = useGameStore((s) => s.trafficDensity);
  const tiltEnabled = useGameStore((s) => s.tiltSteeringEnabled);
  const tiltMessage = useGameStore((s) => s.tiltMessage);
  const diagnosticsOpen = useGameStore((s) => s.diagnosticsOpen);
  const toggleDiagnostics = useGameStore((s) => s.toggleDiagnostics);
  const records = useGameStore((s) => s.records);
  const currentRunMeters = useGameStore((s) => s.currentRunMeters);

  const [audioSnap, setAudioSnap] = useState<AudioSnapshot | null>(null);

  useEffect(() => {
    if (!paused) {
      return;
    }
    const sync = () => {
      const engine = engineRef.current;
      if (engine) setAudioSnap(engine.getAudioSnapshot());
    };
    sync();
    const id = window.setInterval(sync, 250);
    return () => window.clearInterval(id);
  }, [engineRef, paused]);

  if (!paused) {
    return null;
  }

  const engine = engineRef.current;

  return (
    <div className="pause-backdrop" role="dialog" aria-modal="true" aria-label="Paused" data-testid="pause-menu">
      <div className="pause-panel">
        <header className="pause-header">
          <div className="pause-brand">
            <h2 className="pause-title">Paused</h2>
            <span className="pause-subtitle">Just Drive</span>
            <div className="pause-streak" aria-hidden="true" />
          </div>

          <div className="pause-stats" data-testid="pause-records">
            <div className="pause-stat">
              <span>This Drive</span>
              <strong>{formatDistanceKm(currentRunMeters)}</strong>
            </div>
            <div className="pause-stat-sep" aria-hidden="true" />
            <div className="pause-stat">
              <span>Best</span>
              <strong>{formatDistanceKm(records.bestRunMeters)}</strong>
            </div>
            <div className="pause-stat-sep" aria-hidden="true" />
            <div className="pause-stat">
              <span>Overall</span>
              <strong>{formatDistanceKm(records.totalDistanceMeters)}</strong>
            </div>
          </div>
        </header>

        <div className="pause-body">
          {/* Left column: Drive, Environment & Controls */}
          <section className="pause-col" aria-label="Drive Settings">
            <div className="pause-group">
              <span className="pause-label">Camera</span>
              <div className="pause-seg" role="group" aria-label="Camera mode">
                <button
                  type="button"
                  className={`pause-chip ${cameraMode === 'chase' ? 'pause-chip-active' : ''}`}
                  onClick={() => engine?.setCameraMode('chase')}
                  data-testid="pause-cam-chase"
                >
                  Chase
                </button>
                <button
                  type="button"
                  className={`pause-chip ${cameraMode === 'cockpit' ? 'pause-chip-active' : ''}`}
                  onClick={() => engine?.setCameraMode('cockpit')}
                  data-testid="pause-cam-cockpit"
                >
                  Cockpit
                </button>
              </div>
            </div>

            <div className="pause-group">
              <span className="pause-label">Headlights</span>
              <div className="pause-seg" role="group" aria-label="Headlights">
                <button
                  type="button"
                  className={`pause-chip ${headlightsOn ? 'pause-chip-active' : ''}`}
                  onClick={() => engine?.setHeadlights(true)}
                  data-testid="pause-lights-on"
                >
                  On
                </button>
                <button
                  type="button"
                  className={`pause-chip ${!headlightsOn ? 'pause-chip-active' : ''}`}
                  onClick={() => engine?.setHeadlights(false)}
                  data-testid="pause-lights-off"
                >
                  Off
                </button>
              </div>
            </div>

            <div className="pause-group">
              <span className="pause-label">Weather</span>
              <div className="pause-seg pause-seg-wrap" role="group" aria-label="Weather mode">
                {WEATHER_OPTIONS.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    className={`pause-chip ${weatherMode === opt.mode ? 'pause-chip-active' : ''}`}
                    onClick={() => engine?.setWeatherMode(opt.mode)}
                    data-testid={`pause-weather-${opt.mode}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pause-group">
              <span className="pause-label">Quality</span>
              <div className="pause-seg" role="group" aria-label="Graphics quality">
                {GRAPHICS_PRESET_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`pause-chip ${graphicsPreset === id ? 'pause-chip-active' : ''}`}
                    onClick={() => engine?.applyGraphicsPreset(id, true)}
                    data-testid={`pause-quality-${id}`}
                  >
                    {GRAPHICS_PRESETS[id].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pause-group">
              <span className="pause-label">Traffic</span>
              <div className="pause-seg" role="group" aria-label="Traffic density">
                {TRAFFIC_DENSITY_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`pause-chip ${trafficDensity === id ? 'pause-chip-active' : ''}`}
                    onClick={() => engine?.setTrafficDensity(id, true)}
                    data-testid={`pause-traffic-${id}`}
                  >
                    {TRAFFIC_DENSITY_PRESETS[id].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pause-group pause-group-row">
              <div className="pause-inline-group">
                <span className="pause-label">Steering</span>
                <div className="pause-seg">
                  <button
                    type="button"
                    className={`pause-chip ${tiltEnabled ? 'pause-chip-active' : ''}`}
                    onClick={() => void engine?.toggleTiltSteering()}
                    data-testid="pause-btn-tilt"
                  >
                    Tilt {tiltEnabled ? 'On' : 'Off'}
                  </button>
                  {tiltEnabled && (
                    <button
                      type="button"
                      className="pause-chip"
                      onClick={() => engine?.calibrateTiltSteering()}
                      data-testid="pause-btn-calibrate"
                    >
                      Calibrate
                    </button>
                  )}
                </div>
              </div>

              <div className="pause-inline-group">
                <span className="pause-label">Stats</span>
                <button
                  type="button"
                  className={`pause-chip ${diagnosticsOpen ? 'pause-chip-active' : ''}`}
                  onClick={toggleDiagnostics}
                  data-testid="diagnostics-toggle"
                >
                  {diagnosticsOpen ? 'Diag On' : 'Diag Off'}
                </button>
              </div>
            </div>

            {tiltMessage && <p className="pause-note">{tiltMessage}</p>}
          </section>

          <div className="pause-divider" aria-hidden="true" />

          {/* Right column: Sound & SFX Mixer + Controls */}
          <section className="pause-col" aria-label="Sound and Controls">
            <div className="pause-audio-head">
              <div>
                <span className="pause-label">Sound &amp; SFX</span>
                {audioSnap && (
                  <span className="pause-audio-status" data-testid="audio-panel-status">
                    {audioSnap.status}
                  </span>
                )}
              </div>
              {audioSnap && (
                <button
                  type="button"
                  className={`pause-chip ${!audioSnap.muted ? 'pause-chip-active' : ''}`}
                  onClick={() => {
                    engine?.toggleAudioMute();
                    if (engine) setAudioSnap(engine.getAudioSnapshot());
                  }}
                  data-testid="btn-audio-mute"
                  title="Mute / Unmute (M)"
                >
                  {audioSnap.muted ? 'Muted' : 'Sound On'}
                </button>
              )}
            </div>

            {audioSnap?.lastError && <div className="diag-error">{audioSnap.lastError}</div>}

            {audioSnap && (
              <div className="pause-sliders">
                {AUDIO_SLIDERS.map(({ key, label }) => (
                  <label key={key} className="pause-slider-row">
                    <span>{label}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={audioSnap.volumes[key]}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        engine?.setAudioVolume(key, v);
                        if (engine) setAudioSnap(engine.getAudioSnapshot());
                      }}
                      data-testid={`audio-slider-${key}`}
                    />
                    <span className="pause-pct">{Math.round(audioSnap.volumes[key] * 100)}%</span>
                  </label>
                ))}
              </div>
            )}

            <CarColorSwatches engineRef={engineRef} variant="pause" />

            <div className="pause-keys" aria-hidden="true">
              <span><kbd>W</kbd><kbd>S</kbd> Drive</span>
              <span><kbd>A</kbd><kbd>D</kbd> Steer</span>
              <span><kbd>Space</kbd> Handbrake</span>
              <span><kbd>Shift</kbd> Boost</span>
              <span><kbd>C</kbd> View</span>
              <span><kbd>L</kbd> Lights</span>
              <span><kbd>M</kbd> Mute</span>
              <span><kbd>R</kbd> Reset</span>
              <span><kbd>P</kbd> Resume</span>
            </div>
          </section>
        </div>

        <footer className="pause-footer">
          <div className="pause-footer-left">
            <button
              type="button"
              className="pause-btn-ghost"
              onClick={() => {
                engine?.resetVehicleToNearestRoad();
                engine?.setPaused(false);
              }}
              data-testid="pause-btn-reset"
            >
              Reset Vehicle
            </button>
            <button
              type="button"
              className="pause-btn-ghost"
              onClick={() => engine?.returnToMenu()}
              data-testid="btn-main-menu"
            >
              Main Menu
            </button>
          </div>

          <button
            type="button"
            className="pause-btn-resume"
            onClick={() => engine?.setPaused(false)}
            data-testid="pause-btn-resume"
            autoFocus
          >
            Resume Driving
          </button>
        </footer>
      </div>
    </div>
  );
}
