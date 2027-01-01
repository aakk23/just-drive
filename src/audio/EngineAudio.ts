import type { AudioTelemetryInput } from './types.ts';

function createSoftClipCurve(amount = 2.6): Float32Array<ArrayBuffer> {
  const samples = 256;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * amount);
  }
  return curve;
}

/**
 * Multi-layer procedural Porsche flat-4/6 boxer engine synthesizer:
 * - Slightly uneven boxer firing harmonics + subtle idle rumble LFO.
 * - Soft tanh exhaust saturation for warm mechanical texture (avoids buzzy organ tone).
 * - Exhaust resonance formant filter + cabin muffling (cockpit vs chase).
 * - Throttle-linked intake air-rush noise + subtle upshift dip & lift-off burble.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private outGain: GainNode | null = null;
  private rumbleOsc: OscillatorNode | null = null;
  private coreOsc: OscillatorNode | null = null;
  private overtoneOsc: OscillatorNode | null = null;
  private fifthOsc: OscillatorNode | null = null;
  private idleLfo: OscillatorNode | null = null;
  private idleLfoGain: GainNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private formantFilter: BiquadFilterNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private intakeSource: AudioBufferSourceNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;
  private noiseBus: AudioNode | null = null;
  private lastGear = 1;
  private lastThrottle = 0;
  private shiftDipUntil = 0;
  private lastBurbleTime = 0;

  attach(ctx: AudioContext, destination: AudioNode, pinkNoiseBuffer: AudioBuffer): void {
    this.ctx = ctx;
    this.noiseBus = destination;

    this.outGain = ctx.createGain();
    this.outGain.gain.value = 0;
    this.outGain.connect(destination);

    // Exhaust formant resonance (warm mid-bass boxer bark around 165–240 Hz)
    this.formantFilter = ctx.createBiquadFilter();
    this.formantFilter.type = 'peaking';
    this.formantFilter.frequency.value = 185;
    this.formantFilter.Q.value = 2.1;
    this.formantFilter.gain.value = 6.5;

    // Master engine lowpass (cabin muffling in cockpit, open bark in chase)
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.frequency.value = 420;
    this.toneFilter.Q.value = 0.85;

    // Gentle analog exhaust saturation (skip 2x oversampling on mobile GPUs/CPUs to save audio DSP watts)
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = createSoftClipCurve(2.4);
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 900 || Boolean(window.matchMedia?.('(pointer: coarse)').matches));
    this.shaper.oversample = isMobile ? 'none' : '2x';

    const mixer = ctx.createGain();
    mixer.gain.value = 0.42;

    mixer.connect(this.shaper);
    this.shaper.connect(this.formantFilter);
    this.formantFilter.connect(this.toneFilter);
    this.toneFilter.connect(this.outGain);

    // Firing harmonics: 0.5x boxer pulse, 1x core, 2.008x uneven overtone, 1.503x throaty rasp
    this.rumbleOsc = ctx.createOscillator();
    this.rumbleOsc.type = 'sine';
    this.coreOsc = ctx.createOscillator();
    this.coreOsc.type = 'sawtooth';
    this.overtoneOsc = ctx.createOscillator();
    this.overtoneOsc.type = 'triangle';
    this.fifthOsc = ctx.createOscillator();
    this.fifthOsc.type = 'sawtooth';

    const gRumble = ctx.createGain();
    gRumble.gain.value = 0.62;
    const gCore = ctx.createGain();
    gCore.gain.value = 0.42;
    const gOver = ctx.createGain();
    gOver.gain.value = 0.24;
    const gFifth = ctx.createGain();
    gFifth.gain.value = 0.14;

    this.rumbleOsc.connect(gRumble);
    this.coreOsc.connect(gCore);
    this.overtoneOsc.connect(gOver);
    this.fifthOsc.connect(gFifth);
    gRumble.connect(mixer);
    gCore.connect(mixer);
    gOver.connect(mixer);
    gFifth.connect(mixer);

    // Gentle boxer idle chug/rumble modulation (~11 Hz fades out as RPM rises)
    this.idleLfo = ctx.createOscillator();
    this.idleLfo.type = 'sine';
    this.idleLfo.frequency.value = 11.5;
    this.idleLfoGain = ctx.createGain();
    this.idleLfoGain.gain.value = 0.08;
    this.idleLfo.connect(this.idleLfoGain);
    this.idleLfoGain.connect(mixer.gain);

    // Throttle-linked intake air-rush noise
    this.intakeSource = ctx.createBufferSource();
    this.intakeSource.buffer = pinkNoiseBuffer;
    this.intakeSource.loop = true;
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.frequency.value = 620;
    this.intakeFilter.Q.value = 1.1;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    this.intakeSource.connect(this.intakeFilter);
    this.intakeFilter.connect(this.intakeGain);
    this.intakeGain.connect(this.toneFilter);

    this.rumbleOsc.start();
    this.coreOsc.start();
    this.overtoneOsc.start();
    this.fifthOsc.start();
    this.idleLfo.start();
    this.intakeSource.start();
  }

  update(input: AudioTelemetryInput, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.outGain) return;
    const now = ctx.currentTime;

    const rpmClamped = Math.max(720, Math.min(6400, input.rpm));
    const rpmNorm = (rpmClamped - 720) / (6400 - 720);
    const load = Math.max(0, Math.min(1, input.throttle));

    // Detect gear shift dip & subtle throttle lift-off burble
    if (input.gear !== this.lastGear) {
      this.shiftDipUntil = now + 0.14;
      this.lastGear = input.gear;
    }
    if (this.lastThrottle > 0.45 && load < 0.12 && rpmNorm > 0.28 && now - this.lastBurbleTime > 0.65) {
      this.lastBurbleTime = now;
      this.playExhaustPop(volume);
    }
    this.lastThrottle = load;

    const shiftDip = now < this.shiftDipUntil ? 0.58 : 1.0;

    // 4-stroke flat-4 firing frequency ≈ (RPM / 60) * 2 = RPM / 30 (26 Hz idle → 213 Hz redline)
    const firingHz = Math.max(24, rpmClamped / 28.5);
    this.rumbleOsc?.frequency.setTargetAtTime(firingHz * 0.5, now, 0.045);
    this.coreOsc?.frequency.setTargetAtTime(firingHz, now, 0.045);
    this.overtoneOsc?.frequency.setTargetAtTime(firingHz * 2.008, now, 0.045);
    this.fifthOsc?.frequency.setTargetAtTime(firingHz * 1.503, now, 0.045);

    // Stronger rumble wobble at idle, smooths out effortlessly at cruising RPM
    this.idleLfo?.frequency.setTargetAtTime(9.5 + rpmNorm * 14, now, 0.12);
    this.idleLfoGain?.gain.setTargetAtTime(0.095 * (1 - rpmNorm * 0.8), now, 0.12);

    // Exhaust formant rises with RPM & opens smoothly under throttle
    this.formantFilter?.frequency.setTargetAtTime(145 + rpmNorm * 220, now, 0.08);
    this.formantFilter?.gain.setTargetAtTime(4.5 + load * 4.5, now, 0.08);

    // Cabin muffling: warm refined rumble inside Porsche cockpit, fuller bark in chase view
    const baseCutoff = input.isCockpit
      ? 240 + rpmNorm * 580 + load * 260
      : 480 + rpmNorm * 1250 + load * 480;
    this.toneFilter?.frequency.setTargetAtTime(baseCutoff, now, 0.06);

    // Intake air-rush layer reacts immediately to accelerator pedal
    this.intakeFilter?.frequency.setTargetAtTime(460 + rpmNorm * 1450 + load * 520, now, 0.08);
    this.intakeGain?.gain.setTargetAtTime(
      (0.015 + load * 0.095 + rpmNorm * 0.04) * (input.isCockpit ? 0.65 : 1.0),
      now,
      0.06,
    );

    const level = (0.14 + rpmNorm * 0.24 + load * 0.18) * shiftDip * volume;
    this.outGain.gain.setTargetAtTime(level, now, 0.05);
  }

  private playExhaustPop(volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBus || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.085);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.02, 0.11 * volume), now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.10);

    osc.connect(g);
    g.connect(this.noiseBus);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  dispose(): void {
    const stopSafe = (node: OscillatorNode | AudioBufferSourceNode | null) => {
      try {
        node?.stop();
      } catch {
        // Already stopped
      }
      node?.disconnect();
    };
    stopSafe(this.rumbleOsc);
    stopSafe(this.coreOsc);
    stopSafe(this.overtoneOsc);
    stopSafe(this.fifthOsc);
    stopSafe(this.idleLfo);
    stopSafe(this.intakeSource);
    this.outGain?.disconnect();
    this.ctx = null;
    this.noiseBus = null;
  }
}
