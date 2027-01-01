import { useEffect, useRef, useState } from 'react';
import type { GameEngine } from '../engine/GameEngine.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import {
  GRAPHICS_PRESETS,
  TRAFFIC_DENSITY_PRESETS,
} from '../state/graphicsSettings.ts';
import { PLAYER_CAR_COLOR_MAP } from '../vehicle/vehicleColors.ts';
import { SCENERY_OPTIONS } from '../world/types.ts';
import { useAndroidUpdaterStore } from '../updater/apkUpdateService.ts';
import { AccountChip } from './auth/AccountChip.tsx';
import { CarColorSwatches } from './CarColorSwatches.tsx';
import {
  ChaseIcon,
  CloseIcon,
  CockpitIcon,
  ForestIcon,
  MountainIcon,
  SlidersIcon,
  WeatherIcon,
} from './Icons.tsx';

interface StartMenuProps {
  engineRef: React.RefObject<GameEngine | null>;
}

/**
 * Minimal Poster Start Menu:
 * - Centered hero wordmark suspended above the glowing Horizon Lightbar & DRIVE pill.
 * - Quick Scenery & Weather pills top-left.
 * - Collapsible Drive Setup popover top-right (Paint, Camera, Traffic, Quality).
 * - Whisper telemetry & credit along the bottom hairline.
 */
export function StartMenu({ engineRef }: StartMenuProps) {
  const started = useGameStore((s) => s.started);
  const assetsReady = useGameStore((s) => s.assetsReady);
  const rendererStatus = useGameStore((s) => s.rendererStatus);
  const cameraMode = useGameStore((s) => s.cameraMode);
  const weatherMode = useGameStore((s) => s.weatherMode);
  const scenery = useGameStore((s) => s.scenery);
  const graphicsPreset = useGameStore((s) => s.graphicsPreset);
  const fpsLimit = useGameStore((s) => s.fpsLimit);
  const setGraphicsOpen = useGameStore((s) => s.setGraphicsOpen);
  const trafficDensity = useGameStore((s) => s.trafficDensity);
  const playerCarColor = useGameStore((s) => s.playerCarColor);
  const records = useGameStore((s) => s.records);
  const unreadAwardsCount = useGameStore((s) => s.unreadAwardsCount);
  const updaterSupported = useAndroidUpdaterStore((s) => s.supported);
  const updaterInstalled = useAndroidUpdaterStore((s) => s.installed);
  const updaterManifest = useAndroidUpdaterStore((s) => s.manifest);
  const updaterStatus = useAndroidUpdaterStore((s) => s.status);
  const updaterPrefs = useAndroidUpdaterStore((s) => s.prefs);
  const updaterError = useAndroidUpdaterStore((s) => s.errorMessage);
  const checkForUpdates = useAndroidUpdaterStore((s) => s.checkForUpdates);
  const setAutoCheckEnabled = useAndroidUpdaterStore((s) => s.setAutoCheckEnabled);
  const openUpdateModal = useAndroidUpdaterStore((s) => s.openModal);

  const [setupOpen, setSetupOpen] = useState(false);
  const setupRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!setupOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (setupRef.current && !setupRef.current.contains(e.target as Node)) {
        setSetupOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSetupOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [setupOpen]);

  if (
    started ||
    !assetsReady ||
    rendererStatus === 'unavailable' ||
    rendererStatus === 'error' ||
    rendererStatus === 'context_lost'
  ) {
    return null;
  }

  const sceneryLabel =
    SCENERY_OPTIONS.find((o) => o.id === scenery)?.label ?? 'Forest';

  const weatherLabel =
    weatherMode === 'dynamic'
      ? 'Auto'
      : weatherMode === 'rain_fog'
        ? 'Rain+Fog'
        : weatherMode[0]!.toUpperCase() + weatherMode.slice(1);

  const activePaintHex = PLAYER_CAR_COLOR_MAP[playerCarColor].swatchHex;

  return (
    <div className="start-poster-overlay" role="dialog" aria-modal="true" data-testid="start-menu">
      {/* Top-left quick world pills */}
      <div className="start-corner-left">
        <button
          type="button"
          className="poster-pill"
          onClick={() => engineRef.current?.cycleScenery()}
          data-testid="start-btn-scenery"
          title="Switch scenery"
        >
          {scenery === 'mountain_pass' ? <MountainIcon size={14} /> : <ForestIcon size={14} />}
          <span>{sceneryLabel}</span>
        </button>

        <button
          type="button"
          className="poster-pill"
          onClick={() => engineRef.current?.cycleWeather()}
          data-testid="start-btn-weather"
          title="Switch weather"
        >
          <WeatherIcon mode={weatherMode} size={14} />
          <span>{weatherLabel}</span>
        </button>
      </div>

      {/* Top-right account chip & collapsible Drive Setup popover */}
      <div className="start-corner-right" ref={setupRef}>
        <AccountChip />
        <button
          type="button"
          className={`poster-pill poster-pill-setup${setupOpen ? ' is-open' : ''}`}
          onClick={() => setSetupOpen((open) => !open)}
          aria-expanded={setupOpen}
          aria-controls="start-setup-popover"
          data-testid="start-btn-setup"
        >
          <span
            className="setup-dot"
            style={{ backgroundColor: activePaintHex }}
            aria-hidden="true"
          />
          <SlidersIcon size={14} />
          <span>Setup</span>
        </button>

        {setupOpen && (
          <div
            id="start-setup-popover"
            className="setup-popover"
            role="region"
            aria-label="Drive setup"
            data-testid="start-setup-popover"
          >
            <div className="setup-pop-head">
              <span className="bento-kicker">Drive Setup</span>
              <button
                type="button"
                className="setup-close-btn"
                onClick={() => setSetupOpen(false)}
                aria-label="Close setup"
              >
                <CloseIcon size={14} />
              </button>
            </div>

            <CarColorSwatches engineRef={engineRef} variant="start" />

            <div className="setup-view-seg" role="group" aria-label="Starting camera view">
              <button
                type="button"
                className={`setup-seg-btn${cameraMode === 'chase' ? ' is-active' : ''}`}
                onClick={() => engineRef.current?.setCameraMode('chase')}
                data-testid="start-btn-camera"
              >
                <ChaseIcon size={13} />
                <span>Chase</span>
              </button>
              <button
                type="button"
                className={`setup-seg-btn${cameraMode === 'cockpit' ? ' is-active' : ''}`}
                onClick={() => engineRef.current?.setCameraMode('cockpit')}
              >
                <CockpitIcon size={13} />
                <span>Cockpit</span>
              </button>
            </div>

            <div className="setup-pair">
              <button
                type="button"
                className="setup-mini-btn"
                onClick={() => engineRef.current?.cycleTrafficDensity()}
                data-testid="start-btn-traffic"
              >
                <span className="setup-mini-label">Traffic</span>
                <span className="setup-mini-val">
                  {TRAFFIC_DENSITY_PRESETS[trafficDensity].label.toUpperCase()}
                </span>
              </button>

              <button
                type="button"
                className="setup-mini-btn"
                onClick={() => {
                  setSetupOpen(false);
                  setGraphicsOpen(true);
                }}
                data-testid="start-btn-graphics"
              >
                <span className="setup-mini-label">Graphics</span>
                <span className="setup-mini-val">
                  {GRAPHICS_PRESETS[graphicsPreset].label.toUpperCase().slice(0, 3)} ·{' '}
                  {fpsLimit === 0 ? 'MAX' : `${fpsLimit}`}
                </span>
              </button>
            </div>

            {updaterSupported && (
              <div className="setup-updates-section" data-testid="android-updates-settings">
                <div className="setup-updates-head">
                  <span className="setup-mini-label">App Updates</span>
                  <span className="setup-updates-ver">
                    {updaterInstalled
                      ? `v${updaterInstalled.versionName} (${updaterInstalled.versionCode})`
                      : `v${__APP_VERSION__}`}
                  </span>
                </div>
                {updaterManifest &&
                  updaterInstalled &&
                  updaterManifest.versionCode > updaterInstalled.versionCode && (
                    <button
                      type="button"
                      className="setup-updates-banner"
                      onClick={() => {
                        setSetupOpen(false);
                        openUpdateModal();
                      }}
                    >
                      Update v{updaterManifest.version} available
                    </button>
                  )}
                {updaterStatus === 'up_to_date' && (
                  <span className="setup-updates-note">Up to date</span>
                )}
                {updaterError && (
                  <span className="setup-updates-note is-err">{updaterError}</span>
                )}
                <div className="setup-updates-row">
                  <button
                    type="button"
                    className="setup-mini-btn"
                    onClick={() => void checkForUpdates({ manual: true })}
                    disabled={updaterStatus === 'checking'}
                  >
                    <span className="setup-mini-val">
                      {updaterStatus === 'checking' ? 'CHECKING…' : 'CHECK'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`setup-mini-btn${updaterPrefs.autoCheckEnabled ? ' is-on' : ''}`}
                    onClick={() => setAutoCheckEnabled(!updaterPrefs.autoCheckEnabled)}
                  >
                    <span className="setup-mini-label">Auto</span>
                    <span className="setup-mini-val">
                      {updaterPrefs.autoCheckEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                </div>
                {updaterPrefs.lastCheckedAt && (
                  <span className="setup-updates-note">
                    Checked {new Date(updaterPrefs.lastCheckedAt).toLocaleDateString()}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Centered Hero Poster Title + Horizon Lightbar + DRIVE pill */}
      <div className="start-poster-hero">
        <span className="start-poster-kicker">An Endless Night Drive</span>
        <h1 className="start-poster-title">Just Drive</h1>
        <div className="jd-lightbar-line start-poster-bar" aria-hidden="true" />
        <button
          type="button"
          className="start-drive-pill"
          onClick={() => engineRef.current?.startDrive()}
          data-testid="btn-start-drive"
          autoFocus
        >
          Drive
        </button>
      </div>

      {/* Whisper bottom hairline footer */}
      <footer className="start-poster-footer">
        <div className="start-poster-records" data-testid="start-records">
          <div className="poster-rec-item">
            <span className="poster-rec-label">TOTAL</span>
            <strong data-testid="record-total">
              {formatDistanceKm(records.totalDistanceMeters)}
            </strong>
          </div>
          <span className="poster-rec-sep" aria-hidden="true" />
          <div className="poster-rec-item">
            <span className="poster-rec-label">BEST</span>
            <strong data-testid="record-best">
              {formatDistanceKm(records.bestRunMeters)}
            </strong>
          </div>
          <span className="poster-rec-sep" aria-hidden="true" />
          <button
            type="button"
            className="poster-stats-btn"
            onClick={() => useGameStore.getState().openStatsTab('awards')}
            data-testid="start-btn-stats"
          >
            Awards
            {unreadAwardsCount > 0 && (
              <span className="poster-stats-dot" aria-label={`${unreadAwardsCount} new awards`} />
            )}
          </button>
          <button
            type="button"
            className="poster-stats-btn"
            onClick={() => useGameStore.getState().openStatsTab('leaderboard')}
            data-testid="start-btn-rankings"
          >
            Rankings
          </button>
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
      </footer>
    </div>
  );
}
