import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WRONG_WAY_CONFIG,
  SINISTER_MESSAGE,
  WrongWaySystem,
} from '../../src/easterEgg/WrongWaySystem.ts';
import { RoadSpline } from '../../src/world/RoadSpline.ts';
import { DEFAULT_WORLD_SEED } from '../../src/world/types.ts';

function step(
  sys: WrongWaySystem,
  seconds: number,
  opts: {
    velocity: { x: number; y: number; z: number };
    roadFrame: ReturnType<RoadSpline['sampleSegmentFrames']>[number];
    isReversing?: boolean;
    straightAheadOk?: boolean;
  },
) {
  const dt = 1 / 60;
  const ticks = Math.round(seconds / dt);
  let last = sys.update({
    dt,
    velocity: opts.velocity,
    roadFrame: opts.roadFrame,
    isReversing: opts.isReversing ?? false,
    straightAheadOk: opts.straightAheadOk ?? true,
  });
  let sawOminousCue = last.triggerOminousCue;
  let sawEncounter = last.triggerEncounter;
  let sawBlackoutReset = last.triggerBlackoutReset;
  let sawSinisterText = last.sinisterMessage;
  for (let i = 1; i < ticks; i += 1) {
    last = sys.update({
      dt,
      velocity: opts.velocity,
      roadFrame: opts.roadFrame,
      isReversing: opts.isReversing ?? false,
      straightAheadOk: opts.straightAheadOk ?? true,
    });
    if (last.triggerOminousCue) sawOminousCue = true;
    if (last.triggerEncounter) sawEncounter = true;
    if (last.triggerBlackoutReset) sawBlackoutReset = true;
    if (last.sinisterMessage) sawSinisterText = last.sinisterMessage;
  }
  return { last, sawOminousCue, sawEncounter, sawBlackoutReset, sawSinisterText };
}

describe('WrongWaySystem (road-relative detection & easter egg)', () => {
  it('uses road-relative tangent direction across Forest and 180-degree Mountain Pass hairpins', () => {
    const forest = new RoadSpline(DEFAULT_WORLD_SEED, 'forest');
    const mp = new RoadSpline(DEFAULT_WORLD_SEED, 'mountain_pass');

    // Southbound leg on Mountain Pass (seg 2): tangent points toward +Z!
    const mpSouth = mp.sampleSegmentFrames(2)[20]!;
    expect(mpSouth.tangent.z).toBeGreaterThan(0.9);

    const sys = new WrongWaySystem();
    // Moving +Z along Southbound leg is CORRECT direction -> never triggers warning!
    const ok = step(sys, 4, {
      velocity: { x: 0, y: 0, z: 25 },
      roadFrame: mpSouth,
    });
    expect(ok.last.wrongWayActive).toBe(false);
    expect(sys.shouldCountDistance()).toBe(true);

    // Moving -Z along Southbound leg IS wrong-way -> triggers sustained warning!
    const bad = step(sys, 2.5, {
      velocity: { x: 0, y: 0, z: -20 },
      roadFrame: mpSouth,
    });
    expect(bad.last.wrongWayActive).toBe(true);
    expect(bad.last.suppressDistanceRecords).toBe(true);
    expect(sys.shouldCountDistance()).toBe(false);

    // Forest straight seg 0: moving -Z is correct, moving +Z is wrong-way.
    const f0 = forest.sampleSegmentFrames(0)[10]!;
    const fSys = new WrongWaySystem();
    expect(step(fSys, 2.5, { velocity: { x: 0, y: 0, z: -22 }, roadFrame: f0 }).last.wrongWayActive).toBe(false);
    expect(step(fSys, 2.5, { velocity: { x: 0, y: 0, z: 22 }, roadFrame: f0 }).last.wrongWayActive).toBe(true);
  });

  it('ignores normal reversing, brief U-turns, and low-speed corrections', () => {
    const spline = new RoadSpline(DEFAULT_WORLD_SEED, 'forest');
    const frame = spline.sampleSegmentFrames(0)[10]!;
    const sys = new WrongWaySystem();

    // Normal reversing suppresses distance records but never shows WRONG WAY.
    const rev = step(sys, 5, {
      velocity: { x: 0, y: 0, z: 8 },
      roadFrame: frame,
      isReversing: true,
    });
    expect(rev.last.wrongWayActive).toBe(false);
    expect(rev.last.suppressDistanceRecords).toBe(true);

    // Brief 1.0 s wrong-way blip (< 2.0 s threshold) does not trigger.
    const brief = step(sys, 1.0, {
      velocity: { x: 0, y: 0, z: 18 },
      roadFrame: frame,
    });
    expect(brief.last.wrongWayActive).toBe(false);

    // Returning to correct direction clears buildup cleanly.
    const recover = step(sys, 2.0, {
      velocity: { x: 0, y: 0, z: -18 },
      roadFrame: frame,
    });
    expect(recover.last.wrongWayActive).toBe(false);
    expect(recover.last.wrongWayMeters).toBe(0);
    expect(sys.shouldCountDistance()).toBe(true);
  });

  it('triggers ominous 2 km message/audio cue and auto-fades while continuing to track', () => {
    const spline = new RoadSpline(DEFAULT_WORLD_SEED, 'forest');
    const frame = spline.sampleSegmentFrames(0)[10]!;
    const sys = new WrongWaySystem();

    sys.forceAdvanceMeters(1995);
    const hit2km = step(sys, 0.5, {
      velocity: { x: 0, y: 0, z: 20 },
      roadFrame: frame,
    });
    expect(hit2km.sawOminousCue).toBe(true);
    expect(hit2km.sawSinisterText).toBe(SINISTER_MESSAGE);
    expect(hit2km.last.wrongWayMeters).toBeGreaterThan(2000);

    // After duration elapses, message auto-fades while WRONG WAY remains active.
    const faded = step(sys, DEFAULT_WRONG_WAY_CONFIG.ominousNoticeDurationSec + 0.2, {
      velocity: { x: 0, y: 0, z: 20 },
      roadFrame: frame,
    });
    expect(faded.last.sinisterMessage).toBeNull();
    expect(faded.last.wrongWayActive).toBe(true);
    expect(faded.sawOminousCue).toBe(false);
  });

  it('waits for straight road at 3 km and uses controlled max-wait fallback if still curved', () => {
    const spline = new RoadSpline(DEFAULT_WORLD_SEED, 'mountain_pass');
    const frame = spline.sampleSegmentFrames(0)[10]!;
    const sys = new WrongWaySystem();

    // Negative arc length s <= -20 is always straight on both sceneries.
    expect(sys.isRoadAheadStraight(-20, (s) => spline.curvatureAt(s))).toBe(true);
    // Hairpin midpoint is curved.
    expect(sys.isRoadAheadStraight(240, (s) => spline.curvatureAt(s))).toBe(false);

    // At 3,005 m on a curved stretch, waits cleanly without triggering.
    sys.forceAdvanceMeters(3005);
    const waiting = sys.update({
      dt: 1 / 60,
      velocity: { x: 0, y: 0, z: 20 },
      roadFrame: frame,
      isReversing: false,
      straightAheadOk: false,
    });
    expect(waiting.triggerEncounter).toBe(false);
    expect(waiting.phase).not.toBe('encounter');

    // Controlled max-wait fallback triggers after waiting maxStraightWaitM (400 m).
    sys.forceAdvanceMeters(410);
    const fallback = sys.update({
      dt: 1 / 60,
      velocity: { x: 0, y: 0, z: 20 },
      roadFrame: frame,
      isReversing: false,
      straightAheadOk: false,
    });
    expect(fallback.triggerEncounter).toBe(true);
    expect(fallback.usedStraightFallback).toBe(true);
    expect(fallback.lockControls).toBe(true);
  });

  it('ramps fog subtly from 2.5 km to 3 km, triggers cockpit transition, fades in/out cleanly, and resets', () => {
    const spline = new RoadSpline(DEFAULT_WORLD_SEED, 'forest');
    const frame = spline.sampleSegmentFrames(0)[10]!;
    const sys = new WrongWaySystem();

    // Below 2.5 km: zero supernatural fog.
    sys.forceAdvanceMeters(2400);
    const beforeFog = sys.update({
      dt: 1 / 60,
      velocity: { x: 0, y: 0, z: 20 },
      roadFrame: frame,
      isReversing: false,
      straightAheadOk: true,
    });
    expect(beforeFog.encounterFogFactor).toBe(0);

    // At 2.75 km: subtle supernatural fog building gently.
    sys.forceAdvanceMeters(350);
    const midFog = sys.update({
      dt: 1 / 60,
      velocity: { x: 0, y: 0, z: 20 },
      roadFrame: frame,
      isReversing: false,
      straightAheadOk: true,
    });
    expect(midFog.encounterFogFactor).toBeGreaterThan(0.05);
    expect(midFog.encounterFogFactor).toBeLessThan(0.30);

    // Trigger at 3 km -> emits cockpit transition & starts fog ramp + ghost fade-in.
    sys.forceAdvanceMeters(260);
    const trig = sys.update({
      dt: 1 / 60,
      velocity: { x: 0, y: 0, z: 25 },
      roadFrame: frame,
      isReversing: false,
      straightAheadOk: true,
    });
    expect(trig.triggerEncounter).toBe(true);
    expect(trig.triggerCockpitTransition).toBe(true);
    expect(trig.lockControls).toBe(true);
    expect(trig.suppressDistanceRecords).toBe(true);
    expect(trig.ghostOpacity).toBe(0);

    // After 2.0 s: fog reached 1.0 & ghost fully materialized.
    const revealed = step(sys, 2.0, {
      velocity: { x: 0, y: 0, z: 0 },
      roadFrame: frame,
    });
    expect(revealed.last.encounterFogFactor).toBeCloseTo(1, 3);
    expect(revealed.last.ghostOpacity).toBeCloseTo(1, 3);
    expect(revealed.last.encounterAudioLevel).toBeCloseTo(1, 3);

    // At t = 9.0 s: ghost remains solid at 1.0 until the instant cut to black.
    const midHold = step(sys, 7.0, {
      velocity: { x: 0, y: 0, z: 0 },
      roadFrame: frame,
    });
    expect(midHold.last.phase).toBe('encounter');
    expect(midHold.last.ghostOpacity).toBe(1);
    expect(midHold.last.blackoutOpacity).toBe(0);
    expect(midHold.sawBlackoutReset).toBe(false);

    // Crossing t = 10.0 s cuts immediately to pure black and emits triggerBlackoutReset!
    const cut = step(sys, 1.2, {
      velocity: { x: 0, y: 0, z: 0 },
      roadFrame: frame,
    });
    expect(cut.sawBlackoutReset).toBe(true);
    expect(cut.last.phase).toBe('blackout');
    expect(cut.last.blackoutOpacity).toBe(1);
    expect(cut.last.ghostOpacity).toBe(0);
    expect(cut.last.encounterFogFactor).toBe(0);
    expect(cut.last.encounterAudioLevel).toBe(0);

    // After blackout hold (0.85 s), smoothly fades back in onto the calm starting road.
    const fadingIn = step(sys, 1.1, {
      velocity: { x: 0, y: 0, z: 0 },
      roadFrame: frame,
    });
    expect(fadingIn.last.phase).toBe('blackout_fade_in');
    expect(fadingIn.last.blackoutOpacity).toBeGreaterThan(0);
    expect(fadingIn.last.blackoutOpacity).toBeLessThan(1);

    // Complete fade-in returns cleanly to normal phase with blackout gone.
    const done = step(sys, 1.0, {
      velocity: { x: 0, y: 0, z: 0 },
      roadFrame: frame,
    });
    expect(done.last.phase).toBe('normal');
    expect(done.last.blackoutOpacity).toBe(0);
    expect(sys.getWrongWayMeters()).toBe(0);
    expect(sys.isEncounterActive()).toBe(false);
    expect(sys.getPreEncounterFogFactor()).toBe(0);
  });
});
