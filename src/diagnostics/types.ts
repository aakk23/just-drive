export type RendererStatus =
  | 'pending'
  | 'initializing'
  | 'ready'
  | 'context_lost'
  | 'restored'
  | 'unavailable'
  | 'error';

export type RapierInitStatus = 'pending' | 'loading' | 'ready' | 'error';

export type PhysicsStepStatus = 'idle' | 'stepping' | 'paused' | 'error';

export interface RendererDiagnostics {
  status: RendererStatus;
  webgl2Supported: boolean;
  rendererName: string;
  vendorName: string;
  glVersion: string;
  canvasWidth: number;
  canvasHeight: number;
  backingWidth: number;
  backingHeight: number;
  pixelRatio: number;
  contextLossCount: number;
  lastError: string | null;
}

export interface RapierInitDiagnostics {
  status: RapierInitStatus;
  version: string;
  wasmMode: 'external' | 'compat';
  initDurationMs: number | null;
  lastError: string | null;
}

export interface PhysicsStepDiagnostics {
  status: PhysicsStepStatus;
  fixedDtMs: number;
  totalSteps: number;
  stepsLastFrame: number;
  accumulatorMs: number;
  overflowCount: number;
  droppedTimeMs: number;
  lastStepDurationMs: number;
  groundedWheels: number;
  speedKmh: number;
  gear: number;
  rpm: number;
  steerDeg: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  distanceMeters: number;
  boostCharge: number;
  boostActive: boolean;
  activeSegments: number;
  currentSegmentIndex: number;
  rebaseCount: number;
  trafficCount: number;
  weatherMode: string;
  weatherType: string;
  rainfall: number;
  wetness: number;
  vehicleVisualMode: 'procedural' | 'glb';
  audioStatus: string;
  posZ: number;
  compressionMm: [number, number, number, number];
  lastError: string | null;
}

export interface GpuStats {
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  pixelRatio: number;
}

export interface DiagnosticsSnapshot {
  renderer: RendererDiagnostics;
  rapier: RapierInitDiagnostics;
  physics: PhysicsStepDiagnostics;
  gpu: GpuStats;
}
