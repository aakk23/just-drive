import type { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';
import {
  FPS_LIMIT_LABELS,
  FPS_LIMIT_ORDER,
  GRAPHICS_PRESET_ORDER,
  GRAPHICS_PRESETS,
  type FpsLimitId,
  type GraphicsPresetId,
} from '../state/graphicsSettings.ts';
import { CloseIcon } from './Icons.tsx';

interface GraphicsSettingsDialogProps {
  engineRef: React.RefObject<GameEngine | null>;
}

const QUALITY_DESCRIPTIONS: Record<GraphicsPresetId, string> = {
  high: 'Sharpest resolution, 1024px real-time shadows, full mirrors',
  balanced: 'Mobile-tuned resolution, 15 Hz soft shadows, 18 Hz mirrors',
  low: 'Coolest & lightest — shadows and mirrors off for max battery',
};

const FPS_DESCRIPTIONS: Record<FpsLimitId, string> = {
  30: 'Coolest & longest battery life (recommended if phone gets warm)',
  45: 'Smooth balance between fluidity and lower heat',
  60: 'Default mobile target — prevents 90/120 Hz runaway heat',
  0: 'Matches full display refresh rate (best on desktop)',
};

/**
 * Dedicated Obsidian Glass Graphics Settings modal housing Quality & FPS Limit together.
 * Accessible from both Start Menu Setup popover and Pause Menu.
 */
export function GraphicsSettingsDialog({ engineRef }: GraphicsSettingsDialogProps) {
  const graphicsOpen = useGameStore((s) => s.graphicsOpen);
  const setGraphicsOpen = useGameStore((s) => s.setGraphicsOpen);
  const graphicsPreset = useGameStore((s) => s.graphicsPreset);
  const fpsLimit = useGameStore((s) => s.fpsLimit);

  if (!graphicsOpen) {
    return null;
  }

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Graphics settings"
      data-testid="graphics-settings-dialog"
    >
      <div className="bento-tile auth-card auth-poster-card gfx-dialog-card">
        <button
          type="button"
          className="setup-close-btn auth-close-corner"
          onClick={() => setGraphicsOpen(false)}
          aria-label="Close graphics settings"
        >
          <CloseIcon size={15} />
        </button>

        <header className="auth-poster-head">
          <span className="bento-kicker auth-poster-kicker">Display &amp; Thermal</span>
          <h2 className="auth-poster-title">Graphics</h2>
          <div className="jd-lightbar-line auth-lightbar" aria-hidden="true" />
        </header>

        <div className="gfx-section">
          <span className="bento-kicker">Quality</span>
          <div className="bento-mini-seg" role="group" aria-label="Graphics quality">
            {GRAPHICS_PRESET_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className={`bento-mini-chip flex-1${graphicsPreset === id ? ' is-active' : ''}`}
                onClick={() => engineRef.current?.applyGraphicsPreset(id, true)}
                data-testid={`gfx-quality-${id}`}
              >
                {GRAPHICS_PRESETS[id].label}
              </button>
            ))}
          </div>
          <p className="gfx-desc">{QUALITY_DESCRIPTIONS[graphicsPreset]}</p>
        </div>

        <div className="gfx-section">
          <span className="bento-kicker">Frame Rate Limit</span>
          <div className="bento-mini-seg" role="group" aria-label="Frame rate limit">
            {FPS_LIMIT_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                className={`bento-mini-chip flex-1${fpsLimit === id ? ' is-active' : ''}`}
                onClick={() => engineRef.current?.setFpsLimit(id, true)}
                data-testid={`gfx-fps-${id}`}
              >
                {FPS_LIMIT_LABELS[id]}
              </button>
            ))}
          </div>
          <p className="gfx-desc">{FPS_DESCRIPTIONS[fpsLimit]}</p>
        </div>

        <p className="gfx-note">
          Start Menu automatically caps at 30 FPS to keep your device cool while parked.
        </p>

        <button
          type="button"
          className="auth-btn-accent auth-btn-full"
          onClick={() => setGraphicsOpen(false)}
          data-testid="gfx-done"
        >
          Done
        </button>
      </div>
    </div>
  );
}
