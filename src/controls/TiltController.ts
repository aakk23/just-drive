type OrientationPermissionEvent = {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export interface TiltEnableResult {
  enabled: boolean;
  reason?: string;
}

const DEADZONE_DEG = 3.5;
const MAX_TILT_DEG = 24;
const SMOOTH_ALPHA = 0.22;

/**
 * Pure-TS optional device-orientation tilt steering controller.
 * - Supports portrait (`gamma`) and landscape (`±beta`) screen orientations.
 * - Deadzone + exponential smoothing prevent hand jitter on straight highways.
 * - Supports iOS 13+ `DeviceOrientationEvent.requestPermission()` strictly inside user gestures.
 */
export class TiltController {
  private enabled = false;
  private attached = false;
  private calibratedZeroDeg = 0;
  private hasRawSample = false;
  private lastRawDeg = 0;
  private smoothedSteering = 0;

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async enable(): Promise<TiltEnableResult> {
    if (!this.isSupported()) {
      return { enabled: false, reason: 'Motion sensor not available on this device.' };
    }

    const ctor = (window as unknown as { DeviceOrientationEvent?: OrientationPermissionEvent })
      .DeviceOrientationEvent;
    if (typeof ctor?.requestPermission === 'function') {
      try {
        const res = await ctor.requestPermission();
        if (res !== 'granted') {
          return { enabled: false, reason: 'Motion sensor permission was denied.' };
        }
      } catch {
        return { enabled: false, reason: 'Motion sensor permission failed.' };
      }
    }

    this.enabled = true;
    this.smoothedSteering = 0;
    this.hasRawSample = false;
    this.attach();
    return { enabled: true };
  }

  disable(): void {
    this.enabled = false;
    this.smoothedSteering = 0;
    this.hasRawSample = false;
    this.detach();
  }

  calibrate(): void {
    if (this.hasRawSample) {
      this.calibratedZeroDeg = this.lastRawDeg;
      this.smoothedSteering = 0;
    }
  }

  clear(): void {
    this.smoothedSteering = 0;
  }

  readSteering(): number {
    return this.enabled ? this.smoothedSteering : 0;
  }

  /** Pure mapping helper (exported for unit tests). */
  static mapTiltToSteering(rawDeg: number, zeroDeg = 0): number {
    const rel = rawDeg - zeroDeg;
    const abs = Math.abs(rel);
    if (abs <= DEADZONE_DEG) {
      return 0;
    }
    const norm = Math.min(1, (abs - DEADZONE_DEG) / (MAX_TILT_DEG - DEADZONE_DEG));
    // Gentle quadratic response near center makes highway lane-keeping calm.
    const curved = norm * (0.45 + 0.55 * norm);
    // Negative sign aligns physical phone tilt left (+left steer) / right (-right steer) with VehicleInput.
    return rel > 0 ? -curved : curved;
  }

  processSample(rawDeg: number): void {
    if (!Number.isFinite(rawDeg)) return;
    if (!this.hasRawSample) {
      this.calibratedZeroDeg = rawDeg;
      this.hasRawSample = true;
    }
    this.lastRawDeg = rawDeg;
    const target = TiltController.mapTiltToSteering(rawDeg, this.calibratedZeroDeg);
    this.smoothedSteering += (target - this.smoothedSteering) * SMOOTH_ALPHA;
  }

  attach(): void {
    if (this.attached || typeof window === 'undefined' || !this.enabled) return;
    this.attached = true;
    window.addEventListener('deviceorientation', this.handleOrientation, true);
  }

  detach(): void {
    if (!this.attached || typeof window === 'undefined') return;
    this.attached = false;
    window.removeEventListener('deviceorientation', this.handleOrientation, true);
  }

  private readonly handleOrientation = (event: DeviceOrientationEvent): void => {
    if (!this.enabled) return;
    const angle = this.getScreenAngle();
    let raw: number | null;
    if (angle === 90) {
      raw = event.beta;
    } else if (angle === -90 || angle === 270) {
      raw = event.beta !== null ? -event.beta : null;
    } else {
      raw = event.gamma;
    }
    if (raw !== null && Number.isFinite(raw)) {
      this.processSample(raw);
    }
  };

  private getScreenAngle(): number {
    if (typeof screen !== 'undefined' && typeof screen.orientation?.angle === 'number') {
      return screen.orientation.angle;
    }
    if (typeof window !== 'undefined' && typeof (window as { orientation?: number }).orientation === 'number') {
      return (window as { orientation?: number }).orientation ?? 0;
    }
    return 0;
  }
}
