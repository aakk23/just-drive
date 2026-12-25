import { createSeededRandom } from '../world/RoadSpline.ts';
import { DEFAULT_WORLD_SEED } from '../world/types.ts';

export type WeatherType = 'clear' | 'fog' | 'rain' | 'rain_fog';
export type WeatherMode = 'dynamic' | WeatherType;

export interface WeatherState {
  type: WeatherType;
  targetType: WeatherType;
  mode: WeatherMode;
  transitionProgress: number; // 0..1
  intensity: number; // 0..1
  fogDensity: number;
  rainfall: number; // 0..1
  cloudCoverage: number; // 0..1
  wetness: number; // 0..1
}

interface WeatherPreset {
  fogDensity: number;
  rainfall: number;
  cloudCoverage: number;
  wetness: number;
  intensity: number;
  weight: number;
}

const WEATHER_PRESETS: Record<WeatherType, WeatherPreset> = {
  clear: {
    fogDensity: 0.0046,
    rainfall: 0.0,
    cloudCoverage: 0.25,
    wetness: 0.18, // Subtle damp moonlit highway sheen
    intensity: 0.1,
    weight: 0.36,
  },
  fog: {
    fogDensity: 0.0112,
    rainfall: 0.0,
    cloudCoverage: 0.65,
    wetness: 0.35,
    intensity: 0.55,
    weight: 0.24,
  },
  rain: {
    fogDensity: 0.0078,
    rainfall: 0.78,
    cloudCoverage: 0.85,
    wetness: 0.96,
    intensity: 0.82,
    weight: 0.22,
  },
  rain_fog: {
    fogDensity: 0.0132,
    rainfall: 1.0,
    cloudCoverage: 0.95,
    wetness: 1.0,
    intensity: 1.0,
    weight: 0.18,
  },
};

const WEATHER_TYPES: readonly WeatherType[] = ['clear', 'fog', 'rain', 'rain_fog'];
export const WEATHER_MODE_CYCLE: readonly WeatherMode[] = [
  'dynamic',
  'clear',
  'fog',
  'rain',
  'rain_fog',
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Deterministic, gradually transitioning dynamic weather controller (PRD §5.4, §6.9).
 * Defaults to `dynamic` mode (locked baseline) with smooth 30–90 s transitions, while
 * exposing `setMode()` for player weather preference / instant preview.
 */
export class WeatherManager {
  private readonly rand: () => number;
  private mode: WeatherMode = 'dynamic';
  private fromType: WeatherType = 'clear';
  private targetType: WeatherType = 'clear';
  private transitionDurationS = 45;
  private transitionElapsedS = 45;
  private holdRemainingS = 55;
  private current: WeatherState;

  constructor(worldSeed: number = DEFAULT_WORLD_SEED) {
    this.rand = createSeededRandom(worldSeed ^ 0x4a129c71);
    const p = WEATHER_PRESETS.clear;
    this.current = {
      type: 'clear',
      targetType: 'clear',
      mode: 'dynamic',
      transitionProgress: 1,
      intensity: p.intensity,
      fogDensity: p.fogDensity,
      rainfall: p.rainfall,
      cloudCoverage: p.cloudCoverage,
      wetness: p.wetness,
    };
  }

  getState(): WeatherState {
    return { ...this.current };
  }

  getMode(): WeatherMode {
    return this.mode;
  }

  setMode(mode: WeatherMode, transitionSeconds = 4.5): void {
    this.mode = mode;
    this.current.mode = mode;
    if (mode === 'dynamic') {
      this.holdRemainingS = 18 + this.rand() * 25;
      return;
    }
    this.startTransition(mode, transitionSeconds);
  }

  cycleMode(): WeatherMode {
    const idx = WEATHER_MODE_CYCLE.indexOf(this.mode);
    const next = WEATHER_MODE_CYCLE[(idx + 1) % WEATHER_MODE_CYCLE.length]!;
    this.setMode(next, 1.2);
    return next;
  }

  /** Forces an immediate weather state (useful for tests/initialization). */
  setImmediate(type: WeatherType): void {
    this.fromType = type;
    this.targetType = type;
    this.transitionElapsedS = this.transitionDurationS;
    const p = WEATHER_PRESETS[type];
    this.current = {
      type,
      targetType: type,
      mode: this.mode,
      transitionProgress: 1,
      intensity: p.intensity,
      fogDensity: p.fogDensity,
      rainfall: p.rainfall,
      cloudCoverage: p.cloudCoverage,
      wetness: p.wetness,
    };
  }

  update(dt: number): WeatherState {
    if (!Number.isFinite(dt) || dt <= 0) {
      return this.getState();
    }

    if (this.transitionElapsedS < this.transitionDurationS) {
      this.transitionElapsedS = Math.min(
        this.transitionDurationS,
        this.transitionElapsedS + dt,
      );
      const rawT = this.transitionElapsedS / Math.max(0.001, this.transitionDurationS);
      const t = smoothstep(rawT);
      const a = WEATHER_PRESETS[this.fromType];
      const b = WEATHER_PRESETS[this.targetType];

      this.current.transitionProgress = rawT;
      this.current.type = rawT >= 0.5 ? this.targetType : this.fromType;
      this.current.targetType = this.targetType;
      this.current.intensity = lerp(a.intensity, b.intensity, t);
      this.current.fogDensity = lerp(a.fogDensity, b.fogDensity, t);
      this.current.rainfall = lerp(a.rainfall, b.rainfall, t);
      this.current.cloudCoverage = lerp(a.cloudCoverage, b.cloudCoverage, t);
      this.current.wetness = lerp(a.wetness, b.wetness, t);
    } else if (this.mode === 'dynamic') {
      this.holdRemainingS -= dt;
      if (this.holdRemainingS <= 0) {
        const nextType = this.pickNextWeather(this.targetType);
        const duration = 35 + this.rand() * 55; // PRD §5.4: ~30–120 s gradual transition
        this.startTransition(nextType, duration);
        this.holdRemainingS = 40 + this.rand() * 70;
      }
    }

    return this.getState();
  }

  private startTransition(nextType: WeatherType, durationS: number): void {
    this.fromType = this.current.type;
    this.targetType = nextType;
    this.transitionDurationS = Math.max(0.5, durationS);
    this.transitionElapsedS = 0;
    this.current.targetType = nextType;
    this.current.transitionProgress = 0;
  }

  private pickNextWeather(exclude: WeatherType): WeatherType {
    const candidates = WEATHER_TYPES.filter((w) => w !== exclude);
    const totalWeight = candidates.reduce((acc, w) => acc + WEATHER_PRESETS[w].weight, 0);
    let r = this.rand() * totalWeight;
    for (const w of candidates) {
      r -= WEATHER_PRESETS[w].weight;
      if (r <= 0) {
        return w;
      }
    }
    return candidates[0]!;
  }
}
