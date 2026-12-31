import type { AudioTelemetryInput } from './types.ts';

export interface GhostAudioStateSnapshot {
  active: boolean;
  appearedFired: boolean;
  stoppedFired: boolean;
  activeOneShotCount: number;
  lastLevel: number;
}

// Slow, unsettling closed-lip minor/modal sigh tones for the ultra-faint distant female hum.
const HUM_NOTES_HZ = [293.66, 311.13, 277.18, 261.63, 329.63] as const;

/**
 * Dedicated procedural horror soundscape for the wrong-way ghost easter egg.
 * Reuses the existing Web Audio API context, noise buffers, and SFX bus (zero external files).
 *
 * Node budget (persistent while attached):
 * - 2 low oscillators (deep beating drone)
 * - 1 looping pink-noise bed (distant hollow wind)
 * - 1 looping brown-noise bed (deep sub-rumble)
 * Occasional whisper/breath and ultra-faint female hum phrases are short-lived, tracked in
 * `activeOneShots`, and stopped/disconnected cleanly on reset or disposal (zero leaks).
 */
export class GhostAudioController {
  private ctx: AudioContext | null = null;
  private busGain: GainNode | null = null;
  private pinkBuffer: AudioBuffer | null = null;

  private droneOscA: OscillatorNode | null = null;
  private droneOscB: OscillatorNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private droneMix: GainNode | null = null;

  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windMix: GainNode | null = null;

  private rumbleSource: AudioBufferSourceNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private rumbleMix: GainNode | null = null;

  private readonly activeOneShots = new Set<AudioScheduledSourceNode>();

  private attached = false;
  private disposed = false;
  private appearedFired = false;
  private stoppedFired = false;
  private lastLevel = 0;
  private elapsedS = 0;
  private nextBreathAtS = 2.4;
  private nextHumAtS = 3.2;
  private humIndex = 0;
  private encounterActive = false;

  attach(
    ctx: AudioContext,
    destination: AudioNode,
    pinkBuffer: AudioBuffer,
    brownBuffer: AudioBuffer,
  ): void {
    if (this.attached || this.disposed) return;
    this.ctx = ctx;
    this.pinkBuffer = pinkBuffer;
    this.attached = true;

    this.busGain = ctx.createGain();
    this.busGain.gain.value = 0;
    this.busGain.connect(destination);

    // 1. Deep beating atmospheric drone (2 oscillators)
    this.droneOscA = ctx.createOscillator();
    this.droneOscB = ctx.createOscillator();
    this.droneOscA.type = 'sine';
    this.droneOscB.type = 'triangle';
    this.droneOscA.frequency.value = 44;
    this.droneOscB.frequency.value = 46.8;

    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 128;
    this.droneFilter.Q.value = 1.2;

    this.droneMix = ctx.createGain();
    this.droneMix.gain.value = 0;

    this.droneOscA.connect(this.droneFilter);
    this.droneOscB.connect(this.droneFilter);
    this.droneFilter.connect(this.droneMix);
    this.droneMix.connect(this.busGain);
    this.droneOscA.start();
    this.droneOscB.start();

    // 2. Distant hollow wind (pink noise through narrow drifting bandpass)
    this.windSource = ctx.createBufferSource();
    this.windSource.buffer = pinkBuffer;
    this.windSource.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 285;
    this.windFilter.Q.value = 3.4;

    this.windMix = ctx.createGain();
    this.windMix.gain.value = 0;

    this.windSource.connect(this.windFilter);
    this.windFilter.connect(this.windMix);
    this.windMix.connect(this.busGain);
    this.windSource.start();

    // 3. Deeper cinematic sub-rumble (brown noise low-passed < 90 Hz)
    this.rumbleSource = ctx.createBufferSource();
    this.rumbleSource.buffer = brownBuffer;
    this.rumbleSource.loop = true;

    this.rumbleFilter = ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 82;
    this.rumbleFilter.Q.value = 0.8;

    this.rumbleMix = ctx.createGain();
    this.rumbleMix.gain.value = 0;

    this.rumbleSource.connect(this.rumbleFilter);
    this.rumbleFilter.connect(this.rumbleMix);
    this.rumbleMix.connect(this.busGain);
    this.rumbleSource.start();
  }

  getSnapshot(): GhostAudioStateSnapshot {
    return {
      active: this.encounterActive,
      appearedFired: this.appearedFired,
      stoppedFired: this.stoppedFired,
      activeOneShotCount: this.activeOneShots.size,
      lastLevel: this.lastLevel,
    };
  }

  update(input: AudioTelemetryInput, dtSec = 1 / 60): void {
    const level = Math.min(1, Math.max(0, input.encounterAudioLevel ?? 0));
    const phase = input.encounterPhase ?? 'normal';
    const isBlackoutOrNormal =
      phase === 'normal' ||
      phase === 'warning' ||
      phase === 'ominous_notice' ||
      phase === 'blackout' ||
      phase === 'blackout_fade_in';
    const inEncounter = phase === 'encounter';

    // Track state cleanly even when AudioContext is suspended/unavailable (for unit tests & recovery).
    this.lastLevel = level;
    const clampedDt = Math.min(0.1, Math.max(0, Number.isFinite(dtSec) ? dtSec : 0));

    if (!inEncounter && level <= 0.002) {
      if (this.encounterActive || this.appearedFired || this.stoppedFired) {
        this.resetState(false);
      }
      this.applyBedTargets(0, false, false);
      return;
    }

    if (phase === 'blackout' || phase === 'blackout_fade_in') {
      // Smoothly silence all supernatural layers behind the blackout cut (no clicks/spikes!).
      this.stopOneShotsSmoothly();
      this.applyBedTargets(0, false, false, 0.22);
      if (this.appearedFired || this.stoppedFired) {
        this.appearedFired = false;
        this.stoppedFired = false;
      }
      this.encounterActive = false;
      return;
    }

    this.encounterActive = true;
    this.elapsedS += clampedDt;

    const vehicleStopped = inEncounter && Boolean(input.encounterStopped);

    // Stage 1 (2.5–3 km): subtle drone & hollow wind coordinated with fog.
    // Stage 2 (3 km): deeper rumble, reversed breath/whisper texture.
    // Stage 3 (stopped): restrained bass swell, stronger wind, ultra-faint female hum.
    this.applyBedTargets(level, inEncounter, vehicleStopped);

    if (!this.ctx || this.ctx.state !== 'running') {
      return;
    }

    if (inEncounter && !this.appearedFired) {
      this.appearedFired = true;
      this.nextBreathAtS = this.elapsedS + 2.4 + Math.random() * 1.4;
      this.nextHumAtS = this.elapsedS + 3.0 + Math.random() * 1.2;
      this.playReversedBreath(0.055);
    }

    if (vehicleStopped && !this.stoppedFired) {
      this.stoppedFired = true;
      this.playStopBassSwell();
      this.playDistantFemaleHum(0.032);
      this.nextHumAtS = this.elapsedS + 3.8 + Math.random() * 1.8;
    }

    // Stage 4 (10-second hold): sparse non-repetitive variations.
    if (inEncounter && !isBlackoutOrNormal) {
      if (this.elapsedS >= this.nextBreathAtS) {
        this.nextBreathAtS = this.elapsedS + 2.8 + Math.random() * 2.2;
        this.playReversedBreath(0.038 + Math.random() * 0.025);
      }
      if (vehicleStopped && this.elapsedS >= this.nextHumAtS) {
        this.nextHumAtS = this.elapsedS + 3.6 + Math.random() * 2.4;
        this.playDistantFemaleHum(0.022 + Math.random() * 0.015);
      }
    }
  }

  /** Resets flags & smoothly fades out any lingering ghost audio (safe to call repeatedly). */
  resetState(stopBedsImmediately = false): void {
    this.encounterActive = false;
    this.appearedFired = false;
    this.stoppedFired = false;
    this.elapsedS = 0;
    this.lastLevel = 0;
    this.nextBreathAtS = 2.4;
    this.nextHumAtS = 3.2;
    this.stopOneShotsSmoothly();
    this.applyBedTargets(0, false, false, stopBedsImmediately ? 0.08 : 0.35);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopOneShotsSmoothly(true);
    const stopSafe = (node: AudioScheduledSourceNode | null) => {
      try {
        node?.stop();
      } catch {
        // Already stopped
      }
      node?.disconnect();
    };
    stopSafe(this.droneOscA);
    stopSafe(this.droneOscB);
    stopSafe(this.windSource);
    stopSafe(this.rumbleSource);
    this.droneFilter?.disconnect();
    this.droneMix?.disconnect();
    this.windFilter?.disconnect();
    this.windMix?.disconnect();
    this.rumbleFilter?.disconnect();
    this.rumbleMix?.disconnect();
    this.busGain?.disconnect();
    this.ctx = null;
    this.pinkBuffer = null;
    this.attached = false;
  }

  private applyBedTargets(
    level: number,
    inEncounter: boolean,
    stopped: boolean,
    rampSec = 0.38,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.busGain) return;
    const now = ctx.currentTime;
    const t = Math.max(0.05, rampSec);

    // Master supernatural bus smoothly tracks fog/encounter intensity (capped restrained).
    this.busGain.gain.setTargetAtTime(level > 0.001 ? 1.0 : 0.0, now, t);

    // Slow non-periodic pitch/filter drift keeps beds organic instead of droning rigidly.
    const drift = Math.sin(this.elapsedS * 0.37) * 0.5 + Math.cos(this.elapsedS * 0.19) * 0.5;

    if (this.droneOscA && this.droneOscB && this.droneFilter && this.droneMix) {
      const fBase = inEncounter ? 38.5 : 44.0;
      this.droneOscA.frequency.setTargetAtTime(fBase + drift * 0.8, now, 0.8);
      this.droneOscB.frequency.setTargetAtTime(fBase + 2.65 + drift * 0.5, now, 0.8);
      this.droneFilter.frequency.setTargetAtTime(inEncounter ? 185 + drift * 22 : 128, now, 0.6);
      const droneTarget = level * (inEncounter ? 0.18 : 0.12);
      this.droneMix.gain.setTargetAtTime(droneTarget, now, t);
    }

    if (this.windFilter && this.windMix) {
      this.windFilter.frequency.setTargetAtTime(
        (stopped ? 330 : 275) + drift * 58,
        now,
        0.7,
      );
      const windTarget = level * (stopped ? 0.15 : inEncounter ? 0.11 : 0.08);
      this.windMix.gain.setTargetAtTime(windTarget, now, t);
    }

    if (this.rumbleFilter && this.rumbleMix) {
      this.rumbleFilter.frequency.setTargetAtTime(inEncounter ? 92 : 70, now, 0.5);
      const rumbleTarget = inEncounter ? level * 0.24 : level * 0.07;
      this.rumbleMix.gain.setTargetAtTime(rumbleTarget, now, t);
    }
  }

  /** Restrained reversed-breathing / cold whisper texture (slow inhale swell, sharp drop). */
  private playReversedBreath(peakGain: number): void {
    const ctx = this.ctx;
    const bus = this.busGain;
    const buf = this.pinkBuffer;
    if (!ctx || !bus || !buf || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const dur = 1.6 + Math.random() * 0.65;
    const peakAt = now + dur * 0.82; // Reversed envelope: builds slowly then cuts off

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520 + Math.random() * 140, now);
    bp.frequency.exponentialRampToValueAtTime(1280 + Math.random() * 240, peakAt);
    bp.frequency.exponentialRampToValueAtTime(760, now + dur);
    bp.Q.value = 3.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peakGain, peakAt);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(bus);

    this.trackOneShot(src, () => {
      bp.disconnect();
      g.disconnect();
    });
    src.start(now, Math.random() * 1.4, dur + 0.05);
    src.stop(now + dur + 0.06);
  }

  /** Short, restrained low-frequency bass swell as the vehicle stops before the apparition. */
  private playStopBassSwell(): void {
    const ctx = this.ctx;
    const bus = this.busGain;
    if (!ctx || !bus || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const dur = 1.8;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(44, now);
    osc.frequency.exponentialRampToValueAtTime(31, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.19, now + 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(g);
    g.connect(bus);
    this.trackOneShot(osc, () => g.disconnect());
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  /**
   * Extremely faint, distant female closed-lip humming texture.
   * Uses subtle vocal formant filters + slow vibrato + descending sigh so it sounds almost imagined.
   */
  private playDistantFemaleHum(peakGain: number): void {
    const ctx = this.ctx;
    const bus = this.busGain;
    if (!ctx || !bus || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const dur = 2.6 + Math.random() * 1.0;
    const baseHz = HUM_NOTES_HZ[this.humIndex % HUM_NOTES_HZ.length]!;
    this.humIndex += 1;

    const voice = ctx.createOscillator();
    voice.type = 'sine';
    voice.frequency.setValueAtTime(baseHz, now);
    // Gentle haunting descending sigh near end of phrase
    voice.frequency.linearRampToValueAtTime(baseHz * 0.96, now + dur);

    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(baseHz * 2.0, now);
    overtone.frequency.linearRampToValueAtTime(baseHz * 1.92, now + dur);

    const overMix = ctx.createGain();
    overMix.gain.value = 0.07;

    // Gentle human vibrato
    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.value = 4.9 + Math.random() * 0.7;
    const vibratoGain = ctx.createGain();
    vibratoGain.gain.value = 2.8;
    vibrato.connect(vibratoGain);
    vibratoGain.connect(voice.frequency);
    vibratoGain.connect(overtone.frequency);

    // Closed-lip "hmm/oo" vocal formant shaping + distance muffling
    const formant = ctx.createBiquadFilter();
    formant.type = 'peaking';
    formant.frequency.value = 510;
    formant.Q.value = 3.5;
    formant.gain.value = 7.0;

    const distanceLp = ctx.createBiquadFilter();
    distanceLp.type = 'lowpass';
    distanceLp.frequency.value = 980;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peakGain, now + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(peakGain * 0.8, now + dur * 0.68);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    voice.connect(formant);
    overtone.connect(overMix);
    overMix.connect(formant);
    formant.connect(distanceLp);
    distanceLp.connect(env);
    env.connect(bus);

    this.trackOneShot(voice, () => {
      overMix.disconnect();
      vibratoGain.disconnect();
      formant.disconnect();
      distanceLp.disconnect();
      env.disconnect();
    });
    this.trackOneShot(overtone, () => {});
    this.trackOneShot(vibrato, () => {});

    voice.start(now);
    overtone.start(now);
    vibrato.start(now);
    voice.stop(now + dur + 0.05);
    overtone.stop(now + dur + 0.05);
    vibrato.stop(now + dur + 0.05);
  }

  private trackOneShot(node: AudioScheduledSourceNode, onCleanup: () => void): void {
    this.activeOneShots.add(node);
    node.onended = () => {
      this.activeOneShots.delete(node);
      node.disconnect();
      onCleanup();
    };
  }

  private stopOneShotsSmoothly(disconnectNow = false): void {
    for (const node of this.activeOneShots) {
      try {
        node.stop();
      } catch {
        // Already ended
      }
      if (disconnectNow) {
        node.disconnect();
      }
    }
    if (disconnectNow) {
      this.activeOneShots.clear();
    }
  }
}
