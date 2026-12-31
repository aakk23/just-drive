import { useEffect, useState } from 'react';
import type { DiagnosticsSnapshot } from '../diagnostics/types.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';
import { CloseIcon } from './Icons.tsx';

interface DiagnosticsOverlayProps {
  engineRef: React.RefObject<GameEngine | null>;
}

const POLL_INTERVAL_MS = 200;

function statusClass(status: string): string {
  switch (status) {
    case 'ready':
    case 'stepping':
      return 'status-pill status-ok';
    case 'context_lost':
    case 'restored':
    case 'paused':
    case 'initializing':
    case 'loading':
      return 'status-pill status-warn';
    case 'unavailable':
    case 'error':
      return 'status-pill status-err';
    default:
      return 'status-pill status-info';
  }
}

export function DiagnosticsOverlay({ engineRef }: DiagnosticsOverlayProps) {
  const open = useGameStore((s) => s.diagnosticsOpen);
  const toggleDiagnostics = useGameStore((s) => s.toggleDiagnostics);
  const [snapshot, setSnapshot] = useState<DiagnosticsSnapshot | null>(null);

  useEffect(() => {
    const read = () => {
      const engine = engineRef.current;
      if (engine) {
        setSnapshot(engine.getDiagnosticsSnapshot());
      }
    };
    read();
    const id = window.setInterval(read, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [engineRef]);

  if (!open || !snapshot) {
    return null;
  }

  return (
    <aside className="diag-panel" aria-label="Diagnostics" data-testid="diagnostics-panel">
      <div className="diag-topbar">
        <span className="bento-kicker">Diagnostics</span>
        <button
          type="button"
          className="diag-close-btn"
          onClick={toggleDiagnostics}
          aria-label="Close diagnostics"
          data-testid="diag-close"
        >
          <CloseIcon size={14} />
        </button>
      </div>
      <section className="diag-section" data-testid="diag-renderer">
        <div className="diag-header">
          <span>1. Renderer (WebGL2)</span>
          <span className={statusClass(snapshot.renderer.status)} data-testid="renderer-status">
            {snapshot.renderer.status}
          </span>
        </div>
        <div className="diag-row">
          <span>WebGL2 / Loss</span>
          <span>
            {snapshot.renderer.webgl2Supported ? 'yes' : 'no'} /{' '}
            <span data-testid="context-loss-count">{snapshot.renderer.contextLossCount}</span>
          </span>
        </div>
        <div className="diag-row">
          <span>Canvas / Backing</span>
          <span>
            {snapshot.renderer.canvasWidth}×{snapshot.renderer.canvasHeight} (
            {snapshot.renderer.backingWidth}×{snapshot.renderer.backingHeight})
          </span>
        </div>
        {snapshot.renderer.lastError && (
          <div className="diag-error">{snapshot.renderer.lastError}</div>
        )}
      </section>

      <section className="diag-section" data-testid="diag-rapier">
        <div className="diag-header">
          <span>2. Rapier WASM</span>
          <span className={statusClass(snapshot.rapier.status)} data-testid="rapier-status">
            {snapshot.rapier.status}
          </span>
        </div>
        <div className="diag-row">
          <span>Version / Mode</span>
          <span>
            {snapshot.rapier.version} ({snapshot.rapier.wasmMode})
          </span>
        </div>
        <div className="diag-row">
          <span>Init Duration</span>
          <span>
            {snapshot.rapier.initDurationMs !== null
              ? `${snapshot.rapier.initDurationMs.toFixed(1)} ms`
              : '—'}
          </span>
        </div>
        {snapshot.rapier.lastError && <div className="diag-error">{snapshot.rapier.lastError}</div>}
      </section>

      <section className="diag-section" data-testid="diag-physics">
        <div className="diag-header">
          <span>3. Physics &amp; Vehicle</span>
          <span className={statusClass(snapshot.physics.status)} data-testid="physics-status">
            {snapshot.physics.status}
          </span>
        </div>
        <div className="diag-row">
          <span>Steps (last) / Step ms</span>
          <span data-testid="physics-steps">
            {snapshot.physics.totalSteps} ({snapshot.physics.stepsLastFrame}) /{' '}
            {snapshot.physics.lastStepDurationMs.toFixed(2)} ms
          </span>
        </div>
        <div className="diag-row">
          <span>Overflows / Dropped</span>
          <span>
            {snapshot.physics.overflowCount} / {snapshot.physics.droppedTimeMs.toFixed(1)} ms
          </span>
        </div>
        <div className="diag-row">
          <span>Grounded / Dist</span>
          <span data-testid="vehicle-grounded">
            {snapshot.physics.groundedWheels}/4 / {snapshot.physics.distanceMeters.toFixed(1)} m
          </span>
        </div>
        <div className="diag-row">
          <span>Speed / Gear / RPM</span>
          <span data-testid="vehicle-speed">
            {snapshot.physics.speedKmh.toFixed(1)} km/h /{' '}
            {snapshot.physics.gear < 0 ? 'R' : snapshot.physics.gear} /{' '}
            {Math.round(snapshot.physics.rpm)}
          </span>
        </div>
        <div className="diag-row">
          <span>Steer / Heading</span>
          <span data-testid="vehicle-angles">
            {snapshot.physics.steerDeg.toFixed(1)}° / {snapshot.physics.headingDeg.toFixed(1)}°
          </span>
        </div>
        <div className="diag-row">
          <span>Pitch / Roll</span>
          <span>
            {snapshot.physics.pitchDeg.toFixed(1)}° / {snapshot.physics.rollDeg.toFixed(1)}°
          </span>
        </div>
        <div className="diag-row">
          <span>Susp (mm) FL/FR/RL/RR</span>
          <span>
            {snapshot.physics.compressionMm.map((v) => Math.round(v)).join('/')}
          </span>
        </div>
        <div className="diag-row">
          <span>Segs / Idx / Rebases</span>
          <span data-testid="world-stream">
            {snapshot.physics.activeSegments} / {snapshot.physics.currentSegmentIndex} /{' '}
            {snapshot.physics.rebaseCount}
          </span>
        </div>
        <div className="diag-row">
          <span>Weather / Rain / Wet</span>
          <span data-testid="weather-state">
            {snapshot.physics.weatherType} ({snapshot.physics.weatherMode}) /{' '}
            {Math.round(snapshot.physics.rainfall * 100)}% /{' '}
            {Math.round(snapshot.physics.wetness * 100)}%
          </span>
        </div>
        <div className="diag-row">
          <span>Traffic / Model</span>
          <span data-testid="traffic-model">
            {snapshot.physics.trafficCount} / {snapshot.physics.vehicleVisualMode}
          </span>
        </div>
        <div className="diag-row">
          <span>Audio</span>
          <span data-testid="audio-status">{snapshot.physics.audioStatus}</span>
        </div>
        {snapshot.physics.lastError && (
          <div className="diag-error">{snapshot.physics.lastError}</div>
        )}
      </section>

      <section className="diag-section" data-testid="diag-gpu">
        <div className="diag-header">
          <span>4. GPU &amp; Frame Stats</span>
          <span data-testid="gpu-fps">{snapshot.gpu.fps.toFixed(0)} FPS</span>
        </div>
        <div className="diag-row">
          <span>Frame Time / DPR</span>
          <span>
            {snapshot.gpu.frameTimeMs.toFixed(1)} ms / {snapshot.gpu.pixelRatio.toFixed(2)}
          </span>
        </div>
        <div className="diag-row">
          <span>Draw Calls / Triangles</span>
          <span data-testid="gpu-draws">
            {snapshot.gpu.drawCalls} / {snapshot.gpu.triangles}
          </span>
        </div>
        <div className="diag-row">
          <span>Geo / Tex / Progs</span>
          <span>
            {snapshot.gpu.geometries} / {snapshot.gpu.textures} / {snapshot.gpu.programs}
          </span>
        </div>
      </section>
    </aside>
  );
}
