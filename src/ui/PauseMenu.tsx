import { useEffect, useState } from 'react';
import type { AudioLayer, AudioSnapshot } from '../audio/types.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import {
  GRAPHICS_PRESET_ORDER,
  GRAPHICS_PRESETS,
  TOUCH_STEERING_STYLE_ORDER,
  TOUCH_STEERING_STYLES,
  TRAFFIC_DENSITY_ORDER,
  TRAFFIC_DENSITY_PRESETS,
} from '../state/graphicsSettings.ts';
import type { WeatherMode } from '../weather/WeatherManager.ts';
import { CarColorSwatches } from './CarColorSwatches.tsx';
import {
  HeadlightsIcon,
  HomeIcon,
  PlayIcon,
  ResetIcon,
  SoundOffIcon,
  SoundOnIcon,
  WeatherIcon,
} from './Icons.tsx';

interface PauseMenuProps {
  engineRef: React.RefObject<GameEngine | null>;
}

const WEATHER_OPTIONS: ReadonlyArray<{ mode: WeatherMode; label: string }> = [
  { mode: 'dynamic', label: 'Auto' },
  { mode: 'clear', label: 'Clear' },
  { mode: 'fog', label: 'Fog' },
  { mode: 'rain', label: 'Rain' },
  { mode: 'rain_fog', label: 'R+F' },
];

const AUDIO_SLIDERS: ReadonlyArray<{ key: AudioLayer; label: string; short: string }> = [
  { key: 'master', label: 'Master', short: 'MST' },
  { key: 'engine', label: 'Engine', short: 'ENG' },
  { key: 'road', label: 'Road / Tires', short: 'RD' },
  { key: 'ambience', label: 'Rain & Wind', short: 'ENV' },
  { key: 'sfx', label: 'Vehicle SFX', short: 'SFX' },
];

interface VerticalFaderProps {
  layer: AudioLayer;
  label: string;
  shortLabel: string;
  value: number;
  muted: boolean;
  onChange: (next: number) => void;
}

function VerticalFader({
  layer,
  label,
  shortLabel,
  value,
  muted,
  onChange,
}: VerticalFaderProps) {
  const displayPct = Math.round((muted ? 0 : value) * 100);

  const setFromClientY = (el: HTMLDivElement, clientY: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    const raw = 1 - (clientY - rect.top) / rect.height;
    const stepped = Math.round(Math.max(0, Math.min(1, raw)) * 50) / 50;
    onChange(stepped);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic pointer event cannot be captured.
    }
    setFromClientY(e.currentTarget, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.buttons & 1) === 0 && e.pointerType === 'mouse') return;
    if (!e.currentTarget.hasPointerCapture(e.pointerId) && e.pointerType !== 'mouse') return;
    setFromClientY(e.currentTarget, e.clientY);
  };

  return (
    <div className="bento-fader">
      <span className="bento-fader-pct">{Math.round(value * 100)}</span>
      <div
        className="bento-fader-track"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        title={`${label}: ${Math.round(value * 100)}%`}
      >
        <div className="bento-fader-fill" style={{ height: `${displayPct}%` }} />
        <div className="bento-fader-knob" style={{ bottom: `${displayPct}%` }} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.02}
          value={value}
          aria-label={`${label} volume`}
          className="bento-fader-input"
          onChange={(e) => onChange(Number(e.target.value))}
          data-testid={`audio-slider-${layer}`}
        />
      </div>
      <span className="bento-fader-label">{shortLabel}</span>
    </div>
  );
}

/**
 * Bento Grid Pause Menu — asymmetric obsidian glass tiles with:
 * - Hero Resume Drive & live trip distance tile
 * - DSP-style vertical Audio Console tile
 * - Atmosphere tile (Headlights + Weather icons)
 * - Tactile 3×2 Paint Studio tile
 * - Compact Setup tile (Camera, Traffic, Quality, Tilt, Diag)
 * - Slim bottom utility & keybind bar
 */
export function PauseMenu({ engineRef }: PauseMenuProps) {
  const paused = useGameStore((s) => s.paused);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const headlightsOn = useGameStore((s) => s.headlightsOn);
  const weatherMode = useGameStore((s) => s.weatherMode);
  const graphicsPreset = useGameStore((s) => s.graphicsPreset);
  const trafficDensity = useGameStore((s) => s.trafficDensity);
  const touchSteeringStyle = useGameStore((s) => s.touchSteeringStyle);
  const setTouchSteeringStyle = useGameStore((s) => s.setTouchSteeringStyle);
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
  const currentKm = (currentRunMeters / 1000).toFixed(2);

  return (
    <div
      className="pause-bento-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Paused"
      data-testid="pause-menu"
    >
      <div className="bento-grid">
        {/* Tile 1: Hero Resume & Live Run Stats */}
        <section className="bento-tile bento-hero" data-testid="pause-records">
          <div className="bento-hero-top">
            <div>
              <div className="bento-kicker">Paused · Just Drive</div>
              <div className="bento-run-dist">
                {currentKm}
                <span>km</span>
              </div>
            </div>
            <div className="bento-hero-recs">
              <div>
                <span>BEST</span>
                <strong>{formatDistanceKm(records.bestRunMeters)}</strong>
              </div>
              <div>
                <span>TOTAL</span>
                <strong>{formatDistanceKm(records.totalDistanceMeters)}</strong>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="bento-resume-btn"
            onClick={() => engine?.setPaused(false)}
            data-testid="pause-btn-resume"
            autoFocus
          >
            <PlayIcon size={14} />
            <span>Resume Drive</span>
          </button>
        </section>

        {/* Tile 2: Vertical DSP Audio Console */}
        <section className="bento-tile bento-audio" aria-label="Sound and SFX Mixer">
          <div className="bento-tile-head">
            <div className="bento-head-inline">
              <span className="bento-kicker">Audio Console</span>
              {audioSnap && (
                <span className="bento-status-tag" data-testid="audio-panel-status">
                  {audioSnap.status}
                </span>
              )}
            </div>
            {audioSnap && (
              <button
                type="button"
                className={`bento-chip-sm${audioSnap.muted ? ' is-accent' : ''}`}
                onClick={() => {
                  engine?.toggleAudioMute();
                  if (engine) setAudioSnap(engine.getAudioSnapshot());
                }}
                data-testid="btn-audio-mute"
                title="Mute / Unmute (M)"
              >
                {audioSnap.muted ? <SoundOffIcon size={12} /> : <SoundOnIcon size={12} />}
                <span>{audioSnap.muted ? 'Muted' : 'On'}</span>
              </button>
            )}
          </div>

          {audioSnap?.lastError && <div className="diag-error">{audioSnap.lastError}</div>}

          {audioSnap && (
            <div className="bento-faders-row">
              {AUDIO_SLIDERS.map(({ key, label, short }) => (
                <VerticalFader
                  key={key}
                  layer={key}
                  label={label}
                  shortLabel={short}
                  value={audioSnap.volumes[key]}
                  muted={audioSnap.muted}
                  onChange={(v) => {
                    engine?.setAudioVolume(key, v);
                    if (engine) setAudioSnap(engine.getAudioSnapshot());
                  }}
                />
              ))}
            </div>
          )}
        </section>

        {/* Tile 3: Atmosphere (Headlights + Weather) */}
        <section className="bento-tile bento-atmosphere" aria-label="Atmosphere">
          <div className="bento-tile-head">
            <span className="bento-kicker">Atmosphere</span>
            <div className="bento-lights-seg" role="group" aria-label="Headlights">
              <button
                type="button"
                className={`bento-chip-sm${headlightsOn ? ' is-accent' : ''}`}
                onClick={() => engine?.setHeadlights(true)}
                data-testid="pause-lights-on"
              >
                <HeadlightsIcon size={12} />
                <span>On</span>
              </button>
              <button
                type="button"
                className={`bento-chip-sm${!headlightsOn ? ' is-accent' : ''}`}
                onClick={() => engine?.setHeadlights(false)}
                data-testid="pause-lights-off"
              >
                <span>Off</span>
              </button>
            </div>
          </div>

          <div className="bento-weather-grid" role="group" aria-label="Weather mode">
            {WEATHER_OPTIONS.map((opt) => (
              <button
                key={opt.mode}
                type="button"
                className={`bento-weather-btn${weatherMode === opt.mode ? ' is-active' : ''}`}
                onClick={() => engine?.setWeatherMode(opt.mode)}
                data-testid={`pause-weather-${opt.mode}`}
              >
                <WeatherIcon mode={opt.mode} size={15} />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <div className="bento-sub-row">
            <div className="bento-sub-group">
              <span className="bento-mini-kicker">Traffic</span>
              <div className="bento-mini-seg" role="group" aria-label="Traffic density">
                {TRAFFIC_DENSITY_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={`bento-mini-chip${trafficDensity === id ? ' is-active' : ''}`}
                    onClick={() => engine?.setTrafficDensity(id, true)}
                    data-testid={`pause-traffic-${id}`}
                  >
                    {TRAFFIC_DENSITY_PRESETS[id].label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Tile 4: Paint Studio */}
        <section className="bento-tile bento-paint" aria-label="Vehicle paint">
          <CarColorSwatches engineRef={engineRef} variant="pause" />
        </section>

        {/* Tile 5: Camera & System Setup */}
        <section className="bento-tile bento-setup" aria-label="Camera and system">
          <span className="bento-kicker">Setup</span>

          <div className="bento-mini-seg" role="group" aria-label="Camera mode">
            <button
              type="button"
              className={`bento-mini-chip flex-1${cameraMode === 'chase' ? ' is-active' : ''}`}
              onClick={() => engine?.setCameraMode('chase')}
              data-testid="pause-cam-chase"
            >
              Chase
            </button>
            <button
              type="button"
              className={`bento-mini-chip flex-1${cameraMode === 'cockpit' ? ' is-active' : ''}`}
              onClick={() => engine?.setCameraMode('cockpit')}
              data-testid="pause-cam-cockpit"
            >
              Cockpit
            </button>
          </div>

          <div className="bento-mini-seg" role="group" aria-label="Graphics quality">
            {GRAPHICS_PRESET_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className={`bento-mini-chip flex-1${graphicsPreset === id ? ' is-active' : ''}`}
                onClick={() => engine?.applyGraphicsPreset(id, true)}
                data-testid={`pause-quality-${id}`}
              >
                {GRAPHICS_PRESETS[id].label.slice(0, 3)}
              </button>
            ))}
          </div>

          <div className="bento-mini-seg" role="group" aria-label="Touch steering style">
            {TOUCH_STEERING_STYLE_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className={`bento-mini-chip flex-1${touchSteeringStyle === id ? ' is-active' : ''}`}
                onClick={() => setTouchSteeringStyle(id)}
                data-testid={`pause-steer-${id}`}
              >
                {TOUCH_STEERING_STYLES[id].label}
              </button>
            ))}
          </div>

          <div className="bento-mini-seg">
            <button
              type="button"
              className={`bento-mini-chip flex-1${tiltEnabled ? ' is-active' : ''}`}
              onClick={() => void engine?.toggleTiltSteering()}
              data-testid="pause-btn-tilt"
            >
              Tilt
            </button>
            <button
              type="button"
              className={`bento-mini-chip flex-1${diagnosticsOpen ? ' is-active' : ''}`}
              onClick={toggleDiagnostics}
              data-testid="diagnostics-toggle"
            >
              Diag
            </button>
          </div>

          {tiltEnabled && (
            <button
              type="button"
              className="bento-mini-chip w-full"
              onClick={() => engine?.calibrateTiltSteering()}
              data-testid="pause-btn-calibrate"
            >
              Calibrate Tilt
            </button>
          )}

          {tiltMessage && <p className="bento-note">{tiltMessage}</p>}
        </section>

        {/* Tile 6: Bottom Utility & Keybind Strip */}
        <footer className="bento-tile bento-footer">
          <div className="bento-footer-actions">
            <button
              type="button"
              className="bento-util-btn"
              onClick={() => {
                engine?.resetVehicleToNearestRoad();
                engine?.setPaused(false);
              }}
              data-testid="pause-btn-reset"
            >
              <ResetIcon size={13} />
              <span>Reset Vehicle</span>
            </button>
            <button
              type="button"
              className="bento-util-btn is-muted"
              onClick={() => engine?.returnToMenu()}
              data-testid="btn-main-menu"
            >
              <HomeIcon size={13} />
              <span>Main Menu</span>
            </button>
          </div>

          <div className="bento-keys" aria-hidden="true">
            <span><kbd>WASD</kbd> Drive</span>
            <span><kbd>Space</kbd> Brake</span>
            <span><kbd>Shift</kbd> Boost</span>
            <span><kbd>C</kbd> Cam</span>
            <span><kbd>L</kbd> Lights</span>
            <span><kbd>M</kbd> Mute</span>
            <span><kbd>R</kbd> Reset</span>
            <span><kbd>P</kbd> Resume</span>
          </div>
          <span className="bento-version-tag" data-testid="app-version">v{__APP_VERSION__}</span>
        </footer>
      </div>
    </div>
  );
}
