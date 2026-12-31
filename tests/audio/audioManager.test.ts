import { describe, expect, it } from 'vitest';
import { AudioManager } from '../../src/audio/AudioManager.ts';
import { GhostAudioController } from '../../src/audio/GhostAudioController.ts';
import { clampVolume } from '../../src/audio/types.ts';

describe('AudioManager (SFX-only mode & fallback)', () => {
  it('clamps volume values safely between 0 and 1', () => {
    expect(clampVolume(-0.5)).toBe(0);
    expect(clampVolume(0)).toBe(0);
    expect(clampVolume(0.45)).toBeCloseTo(0.45, 6);
    expect(clampVolume(1.8)).toBe(1);
    expect(clampVolume(Number.NaN)).toBe(0);
  });

  it('tracks independent SFX layer volumes and mute toggle cleanly', () => {
    const audio = new AudioManager();
    audio.setVolume('master', 0.9);
    audio.setVolume('engine', 0.55);
    audio.setVolume('road', 1.5);
    audio.setVolume('ambience', -0.2);
    audio.setVolume('sfx', 0.7);

    let snap = audio.getSnapshot();
    expect(snap.volumes.master).toBeCloseTo(0.9, 6);
    expect(snap.volumes.engine).toBeCloseTo(0.55, 6);
    expect(snap.volumes.road).toBe(1);
    expect(snap.volumes.ambience).toBe(0);
    expect(snap.volumes.sfx).toBeCloseTo(0.7, 6);
    expect(snap.muted).toBe(false);

    expect(audio.toggleMute()).toBe(true);
    snap = audio.getSnapshot();
    expect(snap.muted).toBe(true);

    audio.dispose();
  });

  it('degrades gracefully without throwing when Web Audio API is unavailable', () => {
    const audio = new AudioManager();
    expect(() =>
      audio.update({
        speedKmh: 95,
        rpm: 3400,
        gear: 3,
        throttle: 0.7,
        brake: 0.25,
        rainfall: 0.8,
        wetness: 0.9,
        isCockpit: true,
        wiperActive: true,
        wiperPhaseRad: 2.0,
      }),
    ).not.toThrow();
    expect(() => audio.suspendForPause()).not.toThrow();
    expect(() => audio.resumeFromPause()).not.toThrow();
    expect(() => audio.playImpact(0.8)).not.toThrow();
    expect(() =>
      audio.playVehiclePass(
        { pan: -0.5, intensity: 0.85, relativeSpeedMs: 42, kind: 'oncoming' },
        { isCockpit: true, wetness: 0.6 },
      ),
    ).not.toThrow();
    expect(() => audio.playUiClick()).not.toThrow();
    expect(() => audio.resetGhostAudio()).not.toThrow();
    expect(() => audio.dispose()).not.toThrow();
  });

  it('GhostAudioController tracks full encounter lifecycle cleanly across repeated runs without leaking state', () => {
    const ghost = new GhostAudioController();
    const base = {
      speedKmh: 90,
      rpm: 3000,
      gear: 4,
      throttle: 0.5,
      brake: 0,
      rainfall: 0,
      wetness: 0.2,
      isCockpit: true,
      wiperActive: false,
      wiperPhaseRad: 0,
    };

    // Stage 1: 2.5 km subtle early warning bed
    ghost.update({ ...base, encounterPhase: 'warning', encounterAudioLevel: 0.15 }, 1 / 60);
    expect(ghost.getSnapshot().active).toBe(true);
    expect(ghost.getSnapshot().appearedFired).toBe(false);
    expect(ghost.getSnapshot().stoppedFired).toBe(false);

    // Stage 2: 3 km ghost appearance (no active AudioContext -> safely tracks state without throwing)
    ghost.update({ ...base, encounterPhase: 'encounter', encounterAudioLevel: 0.65, encounterStopped: false }, 1 / 60);
    expect(ghost.getSnapshot().active).toBe(true);

    // Stage 3: blackout reset clears state & active one-shots cleanly
    ghost.update({ ...base, encounterPhase: 'blackout', encounterAudioLevel: 0, encounterStopped: true }, 1 / 60);
    expect(ghost.getSnapshot().active).toBe(false);
    expect(ghost.getSnapshot().appearedFired).toBe(false);
    expect(ghost.getSnapshot().stoppedFired).toBe(false);
    expect(ghost.getSnapshot().activeOneShotCount).toBe(0);

    // Second encounter & dispose work cleanly
    ghost.update({ ...base, encounterPhase: 'encounter', encounterAudioLevel: 1.0, encounterStopped: true }, 1 / 60);
    expect(ghost.getSnapshot().active).toBe(true);
    ghost.resetState(true);
    expect(ghost.getSnapshot().active).toBe(false);
    expect(ghost.getSnapshot().lastLevel).toBe(0);
    expect(() => ghost.dispose()).not.toThrow();
  });
});
