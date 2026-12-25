import { useEffect, useState } from 'react';
import type { AudioLayer, AudioSnapshot } from '../audio/types.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';

interface AudioPanelProps {
  engineRef: React.RefObject<GameEngine | null>;
}

const SLIDERS: ReadonlyArray<{ key: AudioLayer; label: string }> = [
  { key: 'master', label: 'Master' },
  { key: 'engine', label: 'Engine' },
  { key: 'road', label: 'Road / Tires' },
  { key: 'ambience', label: 'Rain & Wind' },
  { key: 'sfx', label: 'Vehicle SFX' },
];

export function AudioPanel({ engineRef }: AudioPanelProps) {
  const open = useGameStore((s) => s.audioOpen);
  const toggleAudioPanel = useGameStore((s) => s.toggleAudioPanel);
  const [snap, setSnap] = useState<AudioSnapshot | null>(null);

  useEffect(() => {
    const sync = () => {
      const engine = engineRef.current;
      if (engine) setSnap(engine.getAudioSnapshot());
    };
    sync();
    const id = window.setInterval(sync, 250);
    return () => window.clearInterval(id);
  }, [engineRef, open]);

  if (!open || !snap) {
    return null;
  }

  const engine = engineRef.current;

  return (
    <aside className="audio-panel" aria-label="Sound Settings" data-testid="audio-panel">
      <div className="audio-header">
        <span>Sound &amp; SFX</span>
        <div className="audio-header-actions">
          <button
            type="button"
            className={`hud-btn ${snap.muted ? '' : 'hud-btn-active'}`}
            onClick={() => {
              engine?.toggleAudioMute();
              if (engine) setSnap(engine.getAudioSnapshot());
            }}
            data-testid="btn-audio-mute"
            title="Mute / Unmute (M)"
          >
            {snap.muted ? 'Muted' : 'Sound ON'}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={toggleAudioPanel}
            aria-label="Close audio panel"
          >
            ×
          </button>
        </div>
      </div>

      <div className="audio-status-line">
        <span>Web Audio SFX</span>
        <span data-testid="audio-panel-status">{snap.status}</span>
      </div>

      {snap.lastError && <div className="diag-error">{snap.lastError}</div>}

      <div className="audio-sliders">
        {SLIDERS.map(({ key, label }) => (
          <label key={key} className="audio-slider-row">
            <span>{label}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={snap.volumes[key]}
              onChange={(e) => {
                const v = Number(e.target.value);
                engine?.setAudioVolume(key, v);
                if (engine) setSnap(engine.getAudioSnapshot());
              }}
              data-testid={`audio-slider-${key}`}
            />
            <span className="audio-pct">{Math.round(snap.volumes[key] * 100)}%</span>
          </label>
        ))}
      </div>
    </aside>
  );
}
