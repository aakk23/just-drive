export type AudioStatus = 'idle' | 'running' | 'suspended' | 'unavailable' | 'error';

export type AudioLayer = 'master' | 'engine' | 'road' | 'ambience' | 'sfx';

export interface AudioVolumes {
  master: number; // 0..1
  engine: number; // 0..1
  road: number; // 0..1
  ambience: number; // 0..1
  sfx: number; // 0..1 (wipers, impacts, brake hiss, UI switches)
}

export interface AudioTelemetryInput {
  speedKmh: number;
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  rainfall: number;
  wetness: number;
  isCockpit: boolean;
  wiperActive: boolean;
  wiperPhaseRad: number;
  boostActive?: boolean;
  boostCharge?: number;
  encounterAudioLevel?: number; // 0..1 continuous supernatural drone/wind bed
  encounterPhase?: 'normal' | 'warning' | 'ominous_notice' | 'encounter' | 'blackout' | 'blackout_fade_in';
  encounterStopped?: boolean;
}

export interface AudioSnapshot {
  status: AudioStatus;
  muted: boolean;
  volumes: AudioVolumes;
  lastError: string | null;
}

export interface VehiclePassEvent {
  /** Stereo pan: -1 = left side of player, +1 = right side of player. */
  pan: number;
  /** Normalized strength (0..1) scaled by lateral closeness & relative speed. */
  intensity: number;
  /** Relative longitudinal closing speed in m/s. */
  relativeSpeedMs: number;
  /** Oncoming pass (opposite lane) vs same-direction overtake. */
  kind: 'oncoming' | 'overtake';
}

export const DEFAULT_AUDIO_VOLUMES: AudioVolumes = {
  master: 0.78,
  engine: 0.46,
  road: 0.36,
  ambience: 0.50,
  sfx: 0.62,
};

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
