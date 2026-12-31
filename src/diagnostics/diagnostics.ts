import type {
  DiagnosticsSnapshot,
  GpuStats,
  PhysicsStepDiagnostics,
  RapierInitDiagnostics,
  RendererDiagnostics,
} from './types.ts';

export class DiagnosticsCollector {
  readonly renderer: RendererDiagnostics = {
    status: 'pending',
    webgl2Supported: false,
    rendererName: 'unknown',
    vendorName: 'unknown',
    glVersion: 'unknown',
    canvasWidth: 0,
    canvasHeight: 0,
    backingWidth: 0,
    backingHeight: 0,
    pixelRatio: 1,
    contextLossCount: 0,
    lastError: null,
  };

  readonly rapier: RapierInitDiagnostics = {
    status: 'pending',
    version: '0.21.0',
    wasmMode: 'external',
    initDurationMs: null,
    lastError: null,
  };

  readonly physics: PhysicsStepDiagnostics = {
    status: 'idle',
    fixedDtMs: (1 / 60) * 1000,
    totalSteps: 0,
    stepsLastFrame: 0,
    accumulatorMs: 0,
    overflowCount: 0,
    droppedTimeMs: 0,
    lastStepDurationMs: 0,
    groundedWheels: 0,
    speedKmh: 0,
    gear: 1,
    rpm: 780,
    steerDeg: 0,
    headingDeg: 0,
    pitchDeg: 0,
    rollDeg: 0,
    distanceMeters: 0,
    boostCharge: 1,
    boostActive: false,
    activeSegments: 0,
    currentSegmentIndex: 0,
    rebaseCount: 0,
    trafficCount: 0,
    weatherMode: 'dynamic',
    weatherType: 'clear',
    rainfall: 0,
    wetness: 0.18,
    vehicleVisualMode: 'procedural',
    audioStatus: 'idle',
    posZ: 0,
    compressionMm: [0, 0, 0, 0],
    lastError: null,
  };

  readonly gpu: GpuStats = {
    fps: 0,
    frameTimeMs: 0,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    programs: 0,
    pixelRatio: 1,
  };

  private frameAccumulatorMs = 0;
  private frameCount = 0;
  private readonly fpsWindowMs = 500;

  recordFrameTiming(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
      return;
    }

    this.gpu.frameTimeMs = deltaMs;
    this.frameAccumulatorMs += deltaMs;
    this.frameCount += 1;

    if (this.frameAccumulatorMs >= this.fpsWindowMs) {
      this.gpu.fps = (this.frameCount * 1000) / this.frameAccumulatorMs;
      this.frameAccumulatorMs = 0;
      this.frameCount = 0;
    }
  }

  resetFrameTiming(): void {
    this.frameAccumulatorMs = 0;
    this.frameCount = 0;
    this.gpu.fps = 0;
  }

  getSnapshot(): DiagnosticsSnapshot {
    return {
      renderer: { ...this.renderer },
      rapier: { ...this.rapier },
      physics: {
        ...this.physics,
        compressionMm: [...this.physics.compressionMm],
      },
      gpu: { ...this.gpu },
    };
  }
}
