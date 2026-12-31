import type { RoadFrame, Vec3 } from '../world/types.ts';

export type WrongWayPhase =
  | 'normal'
  | 'warning'
  | 'ominous_notice'
  | 'encounter'
  | 'fading_out';

export interface WrongWayConfig {
  /** Minimum speed moving against road spline direction (m/s) to count as wrong-way. */
  minWrongWaySpeedMs: number;
  /** Sustained wrong-way seconds required before showing WRONG WAY banner. */
  warningDelaySec: number;
  /** Continuous correct-direction seconds required to clear warning & wrong-way tracking. */
  correctDirectionClearSec: number;
  /** Minimum correct-direction speed (m/s) to count toward clearing wrong-way state. */
  minCorrectSpeedMs: number;
  /** Distance threshold (m) for the ominous notification + audio cue. */
  ominousDistanceM: number;
  /** Duration (s) the ominous notification stays visible before auto-fading. */
  ominousNoticeDurationSec: number;
  /** Distance threshold (m) at which the system looks for a straight stretch to trigger the ghost. */
  encounterDistanceM: number;
  /** Maximum |κ| (1/m) considered "straight" for the encounter stretch. */
  straightCurvatureMax: number;
  /** Minimum straight distance (m) ahead in the wrong-way travel direction. */
  straightLookaheadM: number;
  /** Controlled fallback: trigger anyway if still no straight stretch within this extra distance (m). */
  maxStraightWaitM: number;
  /** Seconds the ghostly figure holds the car immobilized before beginning fade-out. */
  encounterHoldSec: number;
  /** Seconds for the ghost to fade out before resetting the vehicle to start. */
  fadeOutSec: number;
  /** Distance (m) ahead of the player (along travel direction) to place the ghost. */
  ghostSpawnAheadM: number;
  /** Distance (m) closer to the player than the ghost to place the invisible barrier. */
  barrierBufferBeforeGhostM: number;
}

export const DEFAULT_WRONG_WAY_CONFIG: WrongWayConfig = {
  minWrongWaySpeedMs: 4.0, // ~14.4 km/h
  warningDelaySec: 2.0,
  correctDirectionClearSec: 1.5,
  minCorrectSpeedMs: 2.0,
  ominousDistanceM: 2000,
  ominousNoticeDurationSec: 6.5,
  encounterDistanceM: 3000,
  straightCurvatureMax: 0.003,
  straightLookaheadM: 45,
  maxStraightWaitM: 400,
  encounterHoldSec: 10.0,
  fadeOutSec: 1.2,
  ghostSpawnAheadM: 20,
  barrierBufferBeforeGhostM: 3.5,
};

export const SINISTER_MESSAGE = 'Something sinister has noticed you. Please turn around.';

export interface WrongWayUpdateInput {
  dt: number;
  /** Current player chassis linear velocity in world XZ (m/s). */
  velocity: Vec3;
  /** Nearest road spline frame (provides intended forward tangent & arc length s). */
  roadFrame: RoadFrame;
  /** True when vehicle is intentionally in reverse gear (never triggers wrong-way). */
  isReversing: boolean;
  /** True when the road ahead in the wrong-way travel direction meets |κ| < threshold over 45 m. */
  straightAheadOk: boolean;
}

export interface WrongWayUpdateResult {
  phase: WrongWayPhase;
  wrongWayActive: boolean;
  wrongWayMeters: number;
  /** True while player is driving against the intended road spline direction (protects records). */
  suppressDistanceRecords: boolean;
  /** True when player controls must be ignored and car held immobilized. */
  lockControls: boolean;
  /** Non-null only when the ominous notice should be displayed. */
  sinisterMessage: string | null;
  /** Emitted on the exact frame the 2 km ominous audio cue should play. */
  triggerOminousCue: boolean;
  /** Emitted on the exact frame the ghost + invisible barrier should spawn. */
  triggerEncounter: boolean;
  /** Ghost visibility opacity in [0, 1]. */
  ghostOpacity: number;
  /** Emitted on the exact frame after fade-out when the game should reset cleanly to start. */
  needsFullReset: boolean;
  /** True if the encounter used the max-wait fallback instead of a straight stretch. */
  usedStraightFallback: boolean;
}

/**
 * Pure-TS isolated state machine for wrong-way detection & the sinister road easter egg.
 * Zero React, Three.js, or Rapier imports — fully deterministic and unit-testable.
 *
 * Uses road-relative signed velocity (`dot(velocityXZ, roadTangentXZ)`), never compass heading,
 * so it works identically on Forest Highway and alternating 180° Mountain Pass switchbacks.
 */
export class WrongWaySystem {
  readonly config: WrongWayConfig;

  private phase: WrongWayPhase = 'normal';
  private wrongWayTimeSec = 0;
  private correctTimeSec = 0;
  private wrongWayMeters = 0;
  private ominousShown = false;
  private ominousTimerSec = 0;
  private encounterTimerSec = 0;
  private fadeTimerSec = 0;
  private usedStraightFallback = false;
  private lastDotVelTangent = 0;
  private isCurrentlyWrongDirection = false;

  constructor(config: Partial<WrongWayConfig> = {}) {
    this.config = { ...DEFAULT_WRONG_WAY_CONFIG, ...config };
  }

  getPhase(): WrongWayPhase {
    return this.phase;
  }

  getWrongWayMeters(): number {
    return this.wrongWayMeters;
  }

  isEncounterActive(): boolean {
    return this.phase === 'encounter' || this.phase === 'fading_out';
  }

  isWrongWayActive(): boolean {
    return this.phase !== 'normal';
  }

  getUsedStraightFallback(): boolean {
    return this.usedStraightFallback;
  }

  /**
   * Checks whether `curvatureAt(s)` stays below `straightCurvatureMax` over `straightLookaheadM`
   * in the wrong-way travel direction (`s` decreasing toward `s - lookahead`).
   * Guaranteed true for `s <= -20` on both Forest and Mountain Pass.
   */
  isRoadAheadStraight(currentS: number, curvatureAt: (s: number) => number): boolean {
    const step = 5;
    const steps = Math.ceil(this.config.straightLookaheadM / step);
    for (let i = 0; i <= steps; i += 1) {
      const sSample = currentS - Math.min(this.config.straightLookaheadM, i * step);
      if (Math.abs(curvatureAt(sSample)) >= this.config.straightCurvatureMax) {
        return false;
      }
    }
    return true;
  }

  /**
   * Dev/E2E-only helper to fast-forward wrong-way distance without altering normal gameplay.
   * Only wired by GameEngine behind `import.meta.env.DEV || import.meta.env.MODE === 'e2e'`.
   */
  forceAdvanceMeters(meters: number): void {
    if (!Number.isFinite(meters) || meters <= 0 || this.isEncounterActive()) {
      return;
    }
    this.wrongWayMeters += meters;
    this.wrongWayTimeSec = Math.max(this.wrongWayTimeSec, this.config.warningDelaySec);
    this.correctTimeSec = 0;
    this.isCurrentlyWrongDirection = true;
    if (this.phase === 'normal') {
      this.phase = 'warning';
    }
  }

  reset(): void {
    this.phase = 'normal';
    this.wrongWayTimeSec = 0;
    this.correctTimeSec = 0;
    this.wrongWayMeters = 0;
    this.ominousShown = false;
    this.ominousTimerSec = 0;
    this.encounterTimerSec = 0;
    this.fadeTimerSec = 0;
    this.usedStraightFallback = false;
    this.lastDotVelTangent = 0;
    this.isCurrentlyWrongDirection = false;
  }

  /**
   * Returns true only when forward progress should be credited to distance records.
   * Excludes reversing, any wrong-way driving, negative velocity along the spline, and encounters.
   */
  shouldCountDistance(): boolean {
    if (this.phase !== 'normal') {
      return false;
    }
    return !this.isCurrentlyWrongDirection && this.lastDotVelTangent > 0.1;
  }

  update(input: WrongWayUpdateInput): WrongWayUpdateResult {
    const dt = Number.isFinite(input.dt) && input.dt > 0 ? input.dt : 0;

    // Encounter hold & fade-out run strictly on timer regardless of player input.
    if (this.phase === 'encounter') {
      this.encounterTimerSec += dt;
      if (this.encounterTimerSec >= this.config.encounterHoldSec) {
        this.phase = 'fading_out';
        this.fadeTimerSec = 0;
      }
      return {
        phase: this.phase,
        wrongWayActive: true,
        wrongWayMeters: this.wrongWayMeters,
        suppressDistanceRecords: true,
        lockControls: true,
        sinisterMessage: null,
        triggerOminousCue: false,
        triggerEncounter: false,
        ghostOpacity: this.phase === 'fading_out' ? 1 : 1,
        needsFullReset: false,
        usedStraightFallback: this.usedStraightFallback,
      };
    }

    if (this.phase === 'fading_out') {
      this.fadeTimerSec += dt;
      const progress = Math.min(1, this.fadeTimerSec / Math.max(0.05, this.config.fadeOutSec));
      const needsFullReset = progress >= 1;
      return {
        phase: this.phase,
        wrongWayActive: true,
        wrongWayMeters: this.wrongWayMeters,
        suppressDistanceRecords: true,
        lockControls: true,
        sinisterMessage: null,
        triggerOminousCue: false,
        triggerEncounter: false,
        ghostOpacity: 1 - progress,
        needsFullReset,
        usedStraightFallback: this.usedStraightFallback,
      };
    }

    // Road-relative signed longitudinal velocity in XZ plane (immune to compass heading & hairpins).
    const tx = input.roadFrame.tangent.x;
    const tz = input.roadFrame.tangent.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const dotVelTangent = (input.velocity.x * tx + input.velocity.z * tz) / tLen;
    this.lastDotVelTangent = dotVelTangent;

    // Normal reversing never triggers wrong-way warning, even though records stay suppressed.
    const movingWrongWay = !input.isReversing && dotVelTangent <= -this.config.minWrongWaySpeedMs;
    const movingRightWay = dotVelTangent >= this.config.minCorrectSpeedMs;

    this.isCurrentlyWrongDirection = input.isReversing || dotVelTangent < -0.5;

    // Accumulate or clear sustained timers.
    if (movingWrongWay) {
      this.wrongWayTimeSec += dt;
      this.correctTimeSec = 0;
      if (this.wrongWayTimeSec >= this.config.warningDelaySec && this.phase === 'normal') {
        this.phase = 'warning';
      }
      if (this.phase !== 'normal') {
        this.wrongWayMeters += Math.abs(dotVelTangent) * dt;
      }
    } else if (movingRightWay) {
      this.correctTimeSec += dt;
      this.wrongWayTimeSec = Math.max(0, this.wrongWayTimeSec - dt * 2.0);
      if (this.correctTimeSec >= this.config.correctDirectionClearSec) {
        // Player turned around and committed to the correct direction: reset cleanly.
        this.reset();
        this.lastDotVelTangent = dotVelTangent;
        return {
          phase: this.phase,
          wrongWayActive: false,
          wrongWayMeters: 0,
          suppressDistanceRecords: false,
          lockControls: false,
          sinisterMessage: null,
          triggerOminousCue: false,
          triggerEncounter: false,
          ghostOpacity: 0,
          needsFullReset: false,
          usedStraightFallback: false,
        };
      }
    } else {
      // Stopped, coasting slowly, or normal reversing: decay pre-warning buildup without resetting active warning.
      if (this.phase === 'normal') {
        this.wrongWayTimeSec = Math.max(0, this.wrongWayTimeSec - dt * 1.25);
      }
      this.correctTimeSec = 0;
    }

    // Check ominous 2 km notification threshold.
    let triggerOminousCue = false;
    if (!this.ominousShown && this.wrongWayMeters >= this.config.ominousDistanceM) {
      this.ominousShown = true;
      this.ominousTimerSec = this.config.ominousNoticeDurationSec;
      this.phase = 'ominous_notice';
      triggerOminousCue = true;
    }

    let sinisterMessage: string | null = null;
    if (this.ominousTimerSec > 0) {
      this.ominousTimerSec = Math.max(0, this.ominousTimerSec - dt);
      if (this.ominousTimerSec > 0) {
        sinisterMessage = SINISTER_MESSAGE;
      } else if (this.phase === 'ominous_notice') {
        this.phase = 'warning';
      }
    }

    // Check 3 km encounter trigger (requires straight road ahead OR controlled max-wait fallback).
    let triggerEncounter = false;
    if (this.wrongWayMeters >= this.config.encounterDistanceM) {
      const waitElapsed = this.wrongWayMeters - this.config.encounterDistanceM;
      const fallbackHit = waitElapsed >= this.config.maxStraightWaitM;
      if (input.straightAheadOk || fallbackHit) {
        this.phase = 'encounter';
        this.encounterTimerSec = 0;
        this.usedStraightFallback = !input.straightAheadOk && fallbackHit;
        this.ominousTimerSec = 0;
        sinisterMessage = null;
        triggerEncounter = true;
      }
    }

    return {
      phase: this.phase,
      wrongWayActive: this.phase !== 'normal',
      wrongWayMeters: this.wrongWayMeters,
      suppressDistanceRecords: this.phase !== 'normal' || this.isCurrentlyWrongDirection,
      lockControls: this.phase === 'encounter',
      sinisterMessage,
      triggerOminousCue,
      triggerEncounter,
      ghostOpacity: this.phase === 'encounter' ? 1 : 0,
      needsFullReset: false,
      usedStraightFallback: this.usedStraightFallback,
    };
  }
}
