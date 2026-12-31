import type { ChassisPhysicsSpec } from '../physics/PhysicsWorld.ts';

export interface WheelSpec {
  id: 'FL' | 'FR' | 'RL' | 'RR';
  /** Attachment point relative to chassis origin (forward = -Z, right = +X, up = +Y) */
  anchor: { x: number; y: number; z: number };
  isFront: boolean;
  isDriven: boolean;
  springStiffness: number;
  bumpDamping: number;
  reboundDamping: number;
  gripFactor: number;
}

export interface VehicleConfig {
  massKg: number;
  wheelbase: number;
  trackWidth: number;
  wheelRadius: number;
  suspensionRestLength: number;
  maxSuspensionForce: number;
  maxCompressionVelocity: number;
  antiRollFront: number;
  antiRollRear: number;
  /** Configurable highway top speed target (comfortable cruising: 70–110 km/h, max ~120–130 km/h). */
  maxSpeedKmh: number;
  /** Temporary top speed target while holding Boost (Shift / mobile boost button). */
  boostMaxSpeedKmh: number;
  /** Engine force multiplier while Boost is active. */
  boostForceMultiplier: number;
  /** Charge consumed per second while Boost is held (0..1 scale). */
  boostDrainPerSec: number;
  /** Charge restored per second while Boost is inactive (0..1 scale). */
  boostRegenPerSec: number;
  /** Delay before boost begins regenerating after release. */
  boostRegenDelaySec: number;
  /** Minimum charge required to re-engage Boost after running empty. */
  boostMinResumeCharge: number;
  /** Low-speed lock angle (parking/U-turns). */
  maxSteerAngleRad: number;
  /** Minimum comfortable wheel angle at top highway speed (prevents dead/locked steering above 50 km/h). */
  minHighwaySteerAngleRad: number;
  /** Electronic Stability Control (ESC) gain opposing excess chassis sideslip (prevents drifting). */
  escSideslipGain: number;
  steerSpeedTurnInLow: number;
  steerSpeedTurnInHigh: number;
  steerSpeedReturn: number;
  yawDampingCoeff: number;
  maxEngineForceN: number;
  maxBrakeForceN: number;
  handbrakeForceN: number;
  reverseMaxSpeedMs: number;
  reverseForceN: number;
  tireFrictionMu: number;
  corneringStiffness: number;
  rollingResistanceCoeff: number;
  aeroDragAreaCdA: number;
  engineBrakingCoeff: number;
  gearRatios: readonly number[];
  finalDriveRatio: number;
  idleRpm: number;
  redlineRpm: number;
  absEnabled: boolean;
  tcsEnabled: boolean;
  wheels: readonly WheelSpec[];
  chassisSpec: ChassisPhysicsSpec;
}

const WHEELBASE = 2.75; // PRD §6.5
const TRACK_WIDTH = 1.60; // PRD §6.5
const HALF_WB = WHEELBASE / 2;
const HALF_TW = TRACK_WIDTH / 2;

export const DEFAULT_VEHICLE_CONFIG: VehicleConfig = {
  massKg: 1500, // PRD §6.5
  wheelbase: WHEELBASE,
  trackWidth: TRACK_WIDTH,
  wheelRadius: 0.33,
  suspensionRestLength: 0.42,
  maxSuspensionForce: 18_000,
  maxCompressionVelocity: 2.0, // Clamps sudden crest/seam raycast spikes
  antiRollFront: 11_000,
  antiRollRear: 9_000,
  maxSpeedKmh: 125, // Configurable target: 120–130 km/h
  boostMaxSpeedKmh: 185, // Exhilarating top speed while boosting
  boostForceMultiplier: 1.85,
  boostDrainPerSec: 0.28, // ~3.6 s continuous full burn
  boostRegenPerSec: 0.14, // ~7.1 s full recharge
  boostRegenDelaySec: 0.75,
  boostMinResumeCharge: 0.18,
  maxSteerAngleRad: (30 * Math.PI) / 180,
  minHighwaySteerAngleRad: (2.6 * Math.PI) / 180, // Lively highway response (~4.1° @100, ~3.4° @125)
  escSideslipGain: 7800, // Smooth ESC prevents drifting when turning crisply at highway speed
  steerSpeedTurnInLow: 3.6,
  steerSpeedTurnInHigh: 3.0, // Eager, smooth turn-in across all speeds
  steerSpeedReturn: 6.2, // Natural crisp return-to-center
  yawDampingCoeff: 320, // Light damping while steering; strong boost on release to straighten cleanly
  maxEngineForceN: 4_800,
  maxBrakeForceN: 11_500,
  handbrakeForceN: 6_400,
  reverseMaxSpeedMs: 9.5,
  reverseForceN: 3_400,
  tireFrictionMu: 1.38, // High relaxed touring grip so spirited highway turns never slide sideways
  corneringStiffness: 13.0, // Direct, planted tracking with crisp turn-in
  rollingResistanceCoeff: 0.015,
  aeroDragAreaCdA: 0.68,
  engineBrakingCoeff: 22.0,
  gearRatios: [3.45, 2.15, 1.50, 1.12, 0.86, 0.68],
  finalDriveRatio: 3.42,
  idleRpm: 780,
  redlineRpm: 6200,
  absEnabled: true,
  tcsEnabled: true,
  wheels: [
    {
      id: 'FL',
      anchor: { x: -HALF_TW, y: 0.0, z: -HALF_WB },
      isFront: true,
      isDriven: false,
      springStiffness: 26_500, // Soft, comfortable touring sedan (~1.33 Hz)
      bumpDamping: 3_900, // Near-critical damping prevents continuous bouncing
      reboundDamping: 5_400,
      gripFactor: 1.0,
    },
    {
      id: 'FR',
      anchor: { x: HALF_TW, y: 0.0, z: -HALF_WB },
      isFront: true,
      isDriven: false,
      springStiffness: 26_500,
      bumpDamping: 3_900,
      reboundDamping: 5_400,
      gripFactor: 1.0,
    },
    {
      id: 'RL',
      anchor: { x: -HALF_TW, y: 0.0, z: HALF_WB },
      isFront: false,
      isDriven: true, // RWD per PRD §6.5
      springStiffness: 25_000,
      bumpDamping: 3_700,
      reboundDamping: 5_200,
      gripFactor: 1.25, // Extra rear stability keeps tail planted while front bites crisply
    },
    {
      id: 'RR',
      anchor: { x: HALF_TW, y: 0.0, z: HALF_WB },
      isFront: false,
      isDriven: true,
      springStiffness: 25_000,
      bumpDamping: 3_700,
      reboundDamping: 5_200,
      gripFactor: 1.25,
    },
  ],
  chassisSpec: {
    massKg: 1500,
    halfExtents: { x: 0.89, y: 0.56, z: 2.15 },
    colliderOffsetY: 0.52,
    centerOfMassOffset: { x: 0, y: -0.18, z: -0.08 },
    principalInertia: { x: 2250, y: 2650, z: 660 },
  },
};
