import type { RoadFrame, Vec3 } from '../world/types.ts';

export type WrongWayPhase =
  | 'normal'
  | 'warning'
  | 'ominous_notice'
  | 'encounter'
  | 'blackout'
  | 'blackout_fade_in';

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
  /** Distance threshold (m) where subtle cold supernatural fog begins building. */
  fogStartDistanceM: number;
  /** Distance threshold (m) at which the system looks for a straight stretch to trigger the ghost. */
  encounterDistanceM: number;
  /** Maximum |κ| (1/m) considered "straight" for the encounter stretch. */
  straightCurvatureMax: number;
  /** Minimum straight distance (m) ahead in the wrong-way travel direction. */
  straightLookaheadM: number;
  /** Controlled fallback: trigger anyway if still no straight stretch within this extra distance (m). */
  maxStraightWaitM: number;
  /** Seconds to ramp fog from pre-encounter mist (0.30) up to full dense supernatural fog (1.0). */
  encounterFogRampSec: number;
  /** Seconds for the ghost silhouette to materialize smoothly out of the headlights. */
  ghostFadeInSec: number;
  /** Seconds the ghostly figure holds the car immobilized before cutting to black. */
  encounterHoldSec: number;
  /** Seconds the screen holds pure black after respawning at the starting point. */
  blackoutHoldSec: number;
  /** Seconds to fade back in from pure black onto the calm starting road. */
  blackoutFadeInSec: number;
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
  fogStartDistanceM: 2500,
  encounterDistanceM: 3000,
  straightCurvatureMax: 0.003,
  straightLookaheadM: 45,
  maxStraightWaitM: 400,
  encounterFogRampSec: 1.8,
  ghostFadeInSec: 1.1,
  encounterHoldSec: 10.0,
  blackoutHoldSec: 0.85,
  blackoutFadeInSec: 1.0,
  ghostSpawnAheadM: 21,
  barrierBufferBeforeGhostM: 3.5,
};

export const SINISTER_MESSAGE = 'Something sinister has noticed you. Please turn around.';

const PRE_ENCOUNTER_FOG_MAX = 0.30;

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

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
  /** Emitted on the exact frame the camera should smoothly transition to cockpit view. */
  triggerCockpitTransition: boolean;
  /** Ghost visibility opacity in [0, 1]. */
  ghostOpacity: number;
  /** Full-screen cut-to-black overlay opacity in [0, 1]. */
  blackoutOpacity: number;
  /** Transient supernatural fog intensity in [0, 1] (0 = normal weather fog untouched). */
  encounterFogFactor: number;
  /** Continuous eerie drone/wind bed intensity in [0, 1]. */
  encounterAudioLevel: number;
  /** Emitted on the exact frame the screen cuts to black and the car should respawn at start behind it. */
  triggerBlackoutReset: boolean;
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
  private blackoutTimerSec = 0;
  private usedStraightFallback = false;
  private lastDotVelTangent = 0;
  private isCurrentlyWrongDirection = false;
  private fogStartFactor = PRE_ENCOUNTER_FOG_MAX;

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
    return (
      this.phase === 'encounter' ||
      this.phase === 'blackout' ||
      this.phase === 'blackout_fade_in'
    );
  }

  isWrongWayActive(): boolean {
    return this.phase !== 'normal';
  }

  getUsedStraightFallback(): boolean {
    return this.usedStraightFallback;
  }

  getPreEncounterFogFactor(): number {
    if (this.wrongWayMeters <= this.config.fogStartDistanceM) {
      return 0;
    }
    const span = Math.max(1, this.config.encounterDistanceM - this.config.fogStartDistanceM);
    const t = Math.min(1, (this.wrongWayMeters - this.config.fogStartDistanceM) / span);
    return smoothstep01(t) * PRE_ENCOUNTER_FOG_MAX;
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

  /**
   * Dev/E2E-only helper to advance encounter timer deterministically under slow software WebGL2.
   * Only wired by GameEngine behind `import.meta.env.DEV || import.meta.env.MODE === 'e2e'`.
   */
  forceAdvanceEncounterSec(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0 || !this.isEncounterActive()) {
      return;
    }
    if (this.phase === 'encounter') {
      const target = this.encounterTimerSec + seconds;
      // Stop one epsilon shy of hold end so the next real update() executes triggerBlackoutReset verbatim!
      this.encounterTimerSec = Math.min(this.config.encounterHoldSec - 0.001, target);
    } else if (this.phase === 'blackout' || this.phase === 'blackout_fade_in') {
      this.blackoutTimerSec += seconds;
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
    this.blackoutTimerSec = 0;
    this.usedStraightFallback = false;
    this.lastDotVelTangent = 0;
    this.isCurrentlyWrongDirection = false;
    this.fogStartFactor = PRE_ENCOUNTER_FOG_MAX;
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

    // Encounter reveal & 10-second hold run strictly on timer; ghost stays solid until the instant cut to black.
    if (this.phase === 'encounter') {
      this.encounterTimerSec += dt;
      const fogT = smoothstep01(this.encounterTimerSec / Math.max(0.1, this.config.encounterFogRampSec));
      const encounterFogFactor = this.fogStartFactor + (1 - this.fogStartFactor) * fogT;
      const ghostOpacity = smoothstep01(this.encounterTimerSec / Math.max(0.1, this.config.ghostFadeInSec));
      let triggerBlackoutReset = false;
      let blackoutOpacity = 0;
      if (this.encounterTimerSec >= this.config.encounterHoldSec) {
        this.phase = 'blackout';
        this.blackoutTimerSec = 0;
        triggerBlackoutReset = true;
        blackoutOpacity = 1;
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
        triggerCockpitTransition: false,
        ghostOpacity: triggerBlackoutReset ? 0 : ghostOpacity,
        blackoutOpacity,
        encounterFogFactor: triggerBlackoutReset ? 0 : encounterFogFactor,
        encounterAudioLevel: triggerBlackoutReset ? 0 : encounterFogFactor,
        triggerBlackoutReset,
        usedStraightFallback: this.usedStraightFallback,
      };
    }

    // Pure black hold immediately after the instant respawn back at the starting point.
    if (this.phase === 'blackout') {
      this.blackoutTimerSec += dt;
      if (this.blackoutTimerSec >= this.config.blackoutHoldSec) {
        this.phase = 'blackout_fade_in';
        this.blackoutTimerSec = 0;
      }
      return {
        phase: this.phase,
        wrongWayActive: false,
        wrongWayMeters: 0,
        suppressDistanceRecords: true,
        lockControls: true,
        sinisterMessage: null,
        triggerOminousCue: false,
        triggerEncounter: false,
        triggerCockpitTransition: false,
        ghostOpacity: 0,
        blackoutOpacity: 1,
        encounterFogFactor: 0,
        encounterAudioLevel: 0,
        triggerBlackoutReset: false,
        usedStraightFallback: false,
      };
    }

    // Smooth fade-in from black onto the calm moonlit starting road.
    if (this.phase === 'blackout_fade_in') {
      this.blackoutTimerSec += dt;
      const progress = Math.min(1, this.blackoutTimerSec / Math.max(0.05, this.config.blackoutFadeInSec));
      const blackoutOpacity = 1 - smoothstep01(progress);
      if (progress >= 1) {
        this.reset();
        return {
          phase: this.phase,
          wrongWayActive: false,
          wrongWayMeters: 0,
          suppressDistanceRecords: false,
          lockControls: false,
          sinisterMessage: null,
          triggerOminousCue: false,
          triggerEncounter: false,
          triggerCockpitTransition: false,
          ghostOpacity: 0,
          blackoutOpacity: 0,
          encounterFogFactor: 0,
          encounterAudioLevel: 0,
          triggerBlackoutReset: false,
          usedStraightFallback: false,
        };
      }
      return {
        phase: this.phase,
        wrongWayActive: false,
        wrongWayMeters: 0,
        suppressDistanceRecords: false,
        lockControls: false,
        sinisterMessage: null,
        triggerOminousCue: false,
        triggerEncounter: false,
        triggerCockpitTransition: false,
        ghostOpacity: 0,
        blackoutOpacity,
        encounterFogFactor: 0,
        encounterAudioLevel: 0,
        triggerBlackoutReset: false,
        usedStraightFallback: false,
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
          triggerCockpitTransition: false,
          ghostOpacity: 0,
          blackoutOpacity: 0,
          encounterFogFactor: 0,
          encounterAudioLevel: 0,
          triggerBlackoutReset: false,
          usedStraightFallback: false,
        };
      }
    } else {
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

    const preFog = this.getPreEncounterFogFactor();

    // Check 3 km encounter trigger (requires straight road ahead OR controlled max-wait fallback).
    let triggerEncounter = false;
    let triggerCockpitTransition = false;
    if (this.wrongWayMeters >= this.config.encounterDistanceM) {
      const waitElapsed = this.wrongWayMeters - this.config.encounterDistanceM;
      const fallbackHit = waitElapsed >= this.config.maxStraightWaitM;
      if (input.straightAheadOk || fallbackHit) {
        this.fogStartFactor = preFog;
        this.phase = 'encounter';
        this.encounterTimerSec = 0;
        this.usedStraightFallback = !input.straightAheadOk && fallbackHit;
        this.ominousTimerSec = 0;
        sinisterMessage = null;
        triggerEncounter = true;
        triggerCockpitTransition = true;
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
      triggerCockpitTransition,
      ghostOpacity: 0,
      blackoutOpacity: 0,
      encounterFogFactor: triggerEncounter ? this.fogStartFactor : preFog,
      encounterAudioLevel: triggerEncounter ? this.fogStartFactor : preFog * 0.85,
      triggerBlackoutReset: false,
      usedStraightFallback: this.usedStraightFallback,
    };
  }
}
