import { EngineAudio } from './EngineAudio.ts';
import { GhostAudioController } from './GhostAudioController.ts';
import { createLoopingNoiseBuffer } from './noise.ts';
import {
  clampVolume,
  DEFAULT_AUDIO_VOLUMES,
  type AudioLayer,
  type AudioSnapshot,
  type AudioStatus,
  type AudioTelemetryInput,
  type AudioVolumes,
  type VehiclePassEvent,
} from './types.ts';

/**
 * Pure Web Audio API SFX manager (music-free, zero external downloads):
 * - Independent layers: Master, Engine (Porsche boxer flat-4/6 synth + intake + upshift dip/burble),
 *   Road / Tires (brown noise + wet-asphalt hiss), Rain & Forest Ambience,
 *   and Vehicle SFX (rubber wiper swish, brake pad whisper, collision thump/scrape, switch clicks).
 * - Safe autoplay unlock on first user gesture; pause/resume & tab-visibility recovery.
 */
export class AudioManager {
  private readonly engine = new EngineAudio();
  private readonly ghost = new GhostAudioController();
  private ctx: AudioContext | null = null;
  private status: AudioStatus = 'idle';
  private muted = false;
  private lastError: string | null = null;
  private volumes: AudioVolumes = { ...DEFAULT_AUDIO_VOLUMES };

  private masterGain: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private roadGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;

  private roadSource: AudioBufferSourceNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;
  private brakeSource: AudioBufferSourceNode | null = null;
  private brakeFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private boostSource: AudioBufferSourceNode | null = null;
  private boostFilter: BiquadFilterNode | null = null;
  private boostGain: GainNode | null = null;

  private lastWiperCycle = -1;
  private lastUpdatePerfMs = 0;
  private lastImpactMs = 0;
  private lastPassMs = 0;
  private wasBoosting = false;
  private ghostAttached = false;
  private suspendedBySystem = false;
  private disposed = false;

  getSnapshot(): AudioSnapshot {
    return {
      status: this.status,
      muted: this.muted,
      volumes: { ...this.volumes },
      lastError: this.lastError,
    };
  }

  unlock(): void {
    if (this.disposed) return;
    if (!this.ctx) {
      this.initContext();
    }
    if (!this.ctx) return;

    if (this.ctx.state === 'suspended' && !this.suspendedBySystem) {
      void this.ctx.resume().then(
        () => {
          if (!this.disposed && this.ctx) {
            this.status = this.ctx.state === 'running' ? 'running' : 'suspended';
          }
        },
        (err: unknown) => {
          this.lastError = err instanceof Error ? err.message : String(err);
          this.status = 'suspended';
        },
      );
    }
  }

  setVolume(layer: AudioLayer, value: number): void {
    this.volumes[layer] = clampVolume(value);
    this.applyVolumes();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumes();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyVolumes();
    return this.muted;
  }

  suspendForPause(): void {
    this.suspendedBySystem = true;
    if (!this.ctx || this.ctx.state !== 'running') return;
    void this.ctx.suspend().then(() => {
      if (!this.disposed) this.status = 'suspended';
    });
  }

  resumeFromPause(): void {
    this.suspendedBySystem = false;
    if (!this.ctx) return;
    void this.ctx.resume().then(() => {
      if (!this.disposed && this.ctx) {
        this.status = this.ctx.state === 'running' ? 'running' : 'suspended';
      }
    });
  }

  /**
   * Stereo Doppler pass-by / overtaking whoosh for nearby traffic:
   * - Filtered pink-noise tire/wind shear peaking as the car crosses your door.
   * - Soft Doppler pitch-dropping engine/tire hum (`approach -> recede`).
   * - Extra high-mid spray hiss on wet roads and subtle glass muffling in cockpit view.
   */
  playVehiclePass(
    event: VehiclePassEvent,
    opts: { isCockpit: boolean; wetness: number },
  ): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const nowMs = performance.now();
    if (nowMs - this.lastPassMs < 180) return;
    this.lastPassMs = nowMs;

    const now = ctx.currentTime;
    const relSpeed = Math.min(70, Math.max(5, event.relativeSpeedMs));
    const isOncoming = event.kind === 'oncoming';
    const duration = Math.min(1.85, Math.max(0.68, 26 / relSpeed));
    const peakOffset = duration * 0.42;
    const endOffset = duration;
    const amp =
      Math.min(1, Math.max(0.2, event.intensity)) *
      (opts.isCockpit ? 0.78 : 1.0) *
      (isOncoming ? 1.0 : 0.85);
    const wet = Math.min(1, Math.max(0, opts.wetness));

    // Optional stereo panner (falls back cleanly to mono if unavailable)
    const pan = Math.min(1, Math.max(-1, event.pan));
    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(pan * 0.72, now);
      panner.pan.linearRampToValueAtTime(pan, now + peakOffset);
      panner.pan.linearRampToValueAtTime(pan * 0.84, now + endOffset);
      panner.connect(this.sfxGain);
    }
    const dest: AudioNode = panner ?? this.sfxGain;

    // Layer 1: Tire & wind shear Doppler whoosh (+ wet-road spray lift)
    if (this.pinkBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.pinkBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const startHz = isOncoming ? 560 : 340;
      const peakHz = (isOncoming ? 980 : 590) + wet * 240;
      const endHz = isOncoming ? 250 : 200;
      bp.frequency.setValueAtTime(startHz * (opts.isCockpit ? 0.82 : 1), now);
      bp.frequency.exponentialRampToValueAtTime(
        peakHz * (opts.isCockpit ? 0.84 : 1),
        now + peakOffset,
      );
      bp.frequency.exponentialRampToValueAtTime(
        endHz * (opts.isCockpit ? 0.8 : 1),
        now + endOffset,
      );
      bp.Q.setValueAtTime(1.25, now);
      bp.Q.linearRampToValueAtTime(1.85, now + peakOffset);
      bp.Q.linearRampToValueAtTime(1.15, now + endOffset);

      const ng = ctx.createGain();
      const peakGain = amp * (0.34 + wet * 0.14);
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.exponentialRampToValueAtTime(peakGain, now + peakOffset);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + endOffset);

      noise.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      noise.start(now, Math.random() * 1.4, endOffset + 0.05);
      noise.stop(now + endOffset + 0.06);
    }

    // Layer 2: Low Doppler-shifted engine / tire rumble
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const fStart = isOncoming ? 148 : 108;
    const fPeak = isOncoming ? 132 : 96;
    const fEnd = isOncoming ? 72 : 66;
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.exponentialRampToValueAtTime(fPeak, now + peakOffset);
    osc.frequency.exponentialRampToValueAtTime(fEnd, now + endOffset);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(opts.isCockpit ? 280 : 420, now);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, now);
    og.gain.exponentialRampToValueAtTime(amp * 0.19, now + peakOffset);
    og.gain.exponentialRampToValueAtTime(0.0001, now + endOffset);

    osc.connect(lp);
    lp.connect(og);
    og.connect(dest);
    osc.start(now);
    osc.stop(now + endOffset + 0.04);

    if (panner) {
      osc.onended = () => panner.disconnect();
    }
  }

  /** Layered low thump + brief metallic guardrail scrape on collision (cooldown-gated). */
  playImpact(strength = 0.6): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const nowMs = performance.now();
    // Gate repeated bounces/scrapes so each collision plays one clean thump instead of looping.
    if (nowMs - this.lastImpactMs < 480) return;
    this.lastImpactMs = nowMs;

    const now = ctx.currentTime;
    const amp = Math.min(1, Math.max(0.15, strength));

    // Body thump
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(amp * 0.42, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
    osc.connect(thumpGain);
    thumpGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);

    // Metallic rail crunch/scrape burst
    if (this.pinkBuffer) {
      const n = ctx.createBufferSource();
      n.buffer = this.pinkBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1100, now);
      bp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(amp * 0.22, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now, Math.random() * 1.5, 0.26);
    }
  }

  /** Subtle unsettling low dissonant drone + distant cold wind sigh for the 2 km wrong-way warning. */
  playOminousCue(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    const dur = 4.6;

    const droneA = ctx.createOscillator();
    const droneB = ctx.createOscillator();
    droneA.type = 'sine';
    droneB.type = 'triangle';
    droneA.frequency.setValueAtTime(55, now);
    droneA.frequency.linearRampToValueAtTime(49, now + dur);
    droneB.frequency.setValueAtTime(58.4, now);
    droneB.frequency.linearRampToValueAtTime(51.8, now + dur);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(190, now);
    lp.frequency.linearRampToValueAtTime(120, now + dur);

    const dg = ctx.createGain();
    dg.gain.setValueAtTime(0.0001, now);
    dg.gain.exponentialRampToValueAtTime(0.24, now + 1.4);
    dg.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    droneA.connect(lp);
    droneB.connect(lp);
    lp.connect(dg);
    dg.connect(this.sfxGain);
    droneA.start(now);
    droneB.start(now);
    droneA.stop(now + dur + 0.05);
    droneB.stop(now + dur + 0.05);

    if (this.pinkBuffer) {
      const sigh = ctx.createBufferSource();
      sigh.buffer = this.pinkBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(340, now);
      bp.frequency.exponentialRampToValueAtTime(190, now + dur);
      bp.Q.value = 3.2;

      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.exponentialRampToValueAtTime(0.11, now + 1.2);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      sigh.connect(bp);
      bp.connect(sg);
      sg.connect(this.sfxGain);
      sigh.start(now, Math.random() * 1.4, dur + 0.05);
      sigh.stop(now + dur + 0.06);
    }
  }

  /** Subtle harmonic unlock chime respecting the SFX slider and global Mute. */
  playAchievementUnlock(isHidden = false): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    const notes = isHidden ? [293.66, 440.0] : [440.0, 659.25];
    const spacing = isHidden ? 0.14 : 0.095;
    const dur = isHidden ? 1.15 : 0.78;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = isHidden ? 1600 : 2400;
    lp.connect(this.sfxGain);

    notes.forEach((freq, i) => {
      const start = now + i * spacing;
      const osc = ctx.createOscillator();
      osc.type = isHidden ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(isHidden ? 0.11 : 0.09, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(g);
      g.connect(lp);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    });
  }

  /** Crisp mechanical switch click for headlights, camera, and weather toggles. */
  playUiClick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(820, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.025);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  update(input: AudioTelemetryInput): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const speedNorm = Math.min(1, Math.max(0, input.speedKmh / 125));

    // 1. Upgraded boxer engine synth
    this.engine.update(input, this.volumes.engine);

    // 2. Road / wet-tire hum
    if (this.roadFilter && this.roadGain) {
      const roadHz = 175 + speedNorm * 440 + input.wetness * 680;
      this.roadFilter.frequency.setTargetAtTime(roadHz, now, 0.12);
      const roadVol = Math.pow(speedNorm, 0.82) * (0.28 + input.wetness * 0.28);
      this.roadGain.gain.setTargetAtTime(roadVol * this.volumes.road, now, 0.1);
    }

    // 3. Subtle brake-pad whisper while decelerating firmly from speed
    if (this.brakeGain && this.brakeFilter) {
      const brakingHard = input.brake > 0.15 && input.speedKmh > 6 ? input.brake * speedNorm : 0;
      this.brakeFilter.frequency.setTargetAtTime(920 + speedNorm * 650, now, 0.08);
      this.brakeGain.gain.setTargetAtTime(brakingHard * 0.16, now, 0.08);
    }

    // 4. Rain patter & night forest breeze
    if (this.rainFilter && this.rainGain) {
      this.rainFilter.frequency.setTargetAtTime(
        input.isCockpit ? 760 + input.rainfall * 520 : 1950 + input.rainfall * 920,
        now,
        0.2,
      );
      this.rainGain.gain.setTargetAtTime(input.rainfall * (input.isCockpit ? 0.36 : 0.50), now, 0.25);
    }
    if (this.windFilter && this.windGain) {
      this.windFilter.frequency.setTargetAtTime(220 + speedNorm * 420, now, 0.25);
      this.windGain.gain.setTargetAtTime(0.09 + speedNorm * 0.20, now, 0.25);
    }

    // 5. Turbo spool / boost rush + blow-off valve release burst
    const isBoosting = Boolean(input.boostActive);
    if (this.boostFilter && this.boostGain) {
      this.boostFilter.frequency.setTargetAtTime(
        isBoosting ? 1950 + speedNorm * 650 : 720,
        now,
        isBoosting ? 0.16 : 0.2,
      );
      this.boostGain.gain.setTargetAtTime(
        isBoosting ? (input.isCockpit ? 0.20 : 0.28) : 0,
        now,
        isBoosting ? 0.08 : 0.12,
      );
    }
    if (this.wasBoosting && !isBoosting) {
      this.playBoostRelease();
    }
    this.wasBoosting = isBoosting;

    // 6. Dedicated horror soundscape controller — lazily attach only when approaching the encounter
    // so normal drives never spin 2 extra oscillators + 2 looping noise beds + 3 filters.
    const needsGhostAudio =
      (input.encounterAudioLevel ?? 0) > 0.001 ||
      input.encounterPhase === 'warning' ||
      input.encounterPhase === 'ominous_notice' ||
      input.encounterPhase === 'encounter';
    if (needsGhostAudio && !this.ghostAttached && this.sfxGain && this.pinkBuffer && this.brownBuffer) {
      this.ghost.attach(this.ctx, this.sfxGain, this.pinkBuffer, this.brownBuffer);
      this.ghostAttached = true;
    }
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : 0;
    const dtSec =
      this.lastUpdatePerfMs > 0
        ? Math.min(0.1, Math.max(0.001, (nowPerf - this.lastUpdatePerfMs) / 1000))
        : 1 / 60;
    this.lastUpdatePerfMs = nowPerf;
    if (this.ghostAttached) {
      this.ghost.update(input, dtSec);
    }

    // 7. Realistic filtered-noise rubber wiper swish synced to visual sweep
    if (input.isCockpit && input.wiperActive && input.rainfall > 0.06) {
      const cycle = Math.floor(input.wiperPhaseRad / Math.PI);
      if (cycle !== this.lastWiperCycle) {
        this.lastWiperCycle = cycle;
        this.playWiperSwish();
      }
    }
  }

  private playBoostRelease(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain || !this.pinkBuffer || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, now);
    bp.frequency.exponentialRampToValueAtTime(980, now + 0.28);
    bp.Q.value = 2.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random() * 1.4, 0.32);
  }

  private playWiperSwish(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxGain || !this.pinkBuffer || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(640, now);
    bp.frequency.exponentialRampToValueAtTime(360, now + 0.26);
    bp.Q.value = 1.9;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.085, now + 0.065);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random() * 1.4, 0.3);
  }

  private initContext(): void {
    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        this.status = 'unavailable';
        this.lastError = 'Web Audio API unavailable in this browser.';
        return;
      }

      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.masterGain = ctx.createGain();
      this.masterGain.connect(ctx.destination);

      this.engineBus = ctx.createGain();
      this.engineBus.connect(this.masterGain);

      this.roadGain = ctx.createGain();
      this.roadGain.gain.value = 0;
      this.roadGain.connect(this.masterGain);

      this.ambienceGain = ctx.createGain();
      this.ambienceGain.connect(this.masterGain);

      this.sfxGain = ctx.createGain();
      this.sfxGain.connect(this.masterGain);

      this.brownBuffer = createLoopingNoiseBuffer(ctx, 'brown', 3.0);
      this.pinkBuffer = createLoopingNoiseBuffer(ctx, 'pink', 3.0);

      // Attach upgraded Porsche flat-4/6 boxer engine synth
      this.engine.attach(ctx, this.engineBus, this.pinkBuffer);

      // Road noise loop
      this.roadSource = ctx.createBufferSource();
      this.roadSource.buffer = this.brownBuffer;
      this.roadSource.loop = true;
      this.roadFilter = ctx.createBiquadFilter();
      this.roadFilter.type = 'bandpass';
      this.roadFilter.Q.value = 0.72;
      this.roadFilter.frequency.value = 220;
      this.roadSource.connect(this.roadFilter);
      this.roadFilter.connect(this.roadGain);
      this.roadSource.start();

      // Brake pad hiss/whisper loop
      this.brakeSource = ctx.createBufferSource();
      this.brakeSource.buffer = this.pinkBuffer;
      this.brakeSource.loop = true;
      this.brakeFilter = ctx.createBiquadFilter();
      this.brakeFilter.type = 'bandpass';
      this.brakeFilter.Q.value = 2.4;
      this.brakeFilter.frequency.value = 1100;
      this.brakeGain = ctx.createGain();
      this.brakeGain.gain.value = 0;
      this.brakeSource.connect(this.brakeFilter);
      this.brakeFilter.connect(this.brakeGain);
      this.brakeGain.connect(this.sfxGain);
      this.brakeSource.start();

      // Rain & night wind ambience
      this.rainSource = ctx.createBufferSource();
      this.rainSource.buffer = this.pinkBuffer;
      this.rainSource.loop = true;
      this.rainFilter = ctx.createBiquadFilter();
      this.rainFilter.type = 'lowpass';
      this.rainFilter.frequency.value = 880;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      this.rainSource.connect(this.rainFilter);
      this.rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.ambienceGain);
      this.rainSource.start();

      this.windSource = ctx.createBufferSource();
      this.windSource.buffer = this.brownBuffer;
      this.windSource.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 260;
      this.windFilter.Q.value = 0.9;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.09;
      this.windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.ambienceGain);
      this.windSource.start();

      // Turbo spool / boost airflow loop
      this.boostSource = ctx.createBufferSource();
      this.boostSource.buffer = this.pinkBuffer;
      this.boostSource.loop = true;
      this.boostFilter = ctx.createBiquadFilter();
      this.boostFilter.type = 'bandpass';
      this.boostFilter.frequency.value = 820;
      this.boostFilter.Q.value = 2.2;
      this.boostGain = ctx.createGain();
      this.boostGain.gain.value = 0;
      this.boostSource.connect(this.boostFilter);
      this.boostFilter.connect(this.boostGain);
      this.boostGain.connect(this.sfxGain);
      this.boostSource.start();

      this.applyVolumes();
      this.status = ctx.state === 'running' ? 'running' : 'suspended';
    } catch (err) {
      this.status = 'error';
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.masterGain?.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, now, 0.05);
    this.ambienceGain?.gain.setTargetAtTime(this.volumes.ambience, now, 0.08);
    this.sfxGain?.gain.setTargetAtTime(this.volumes.sfx, now, 0.06);
  }

  resetGhostAudio(): void {
    this.ghost.resetState(false);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ghost.dispose();
    this.engine.dispose();
    const stopSafe = (node: AudioBufferSourceNode | null) => {
      try {
        node?.stop();
      } catch {
        // Already stopped
      }
      node?.disconnect();
    };
    stopSafe(this.roadSource);
    stopSafe(this.brakeSource);
    stopSafe(this.rainSource);
    stopSafe(this.windSource);
    stopSafe(this.boostSource);
    this.masterGain?.disconnect();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.status = 'idle';
  }
}
