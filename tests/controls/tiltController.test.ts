import { describe, expect, it } from 'vitest';
import { TiltController } from '../../src/controls/TiltController.ts';

describe('TiltController steering mapping & smoothing', () => {
  it('suppresses tiny hand jitter inside deadzone', () => {
    expect(TiltController.mapTiltToSteering(0, 0)).toBe(0);
    expect(TiltController.mapTiltToSteering(3.4, 0)).toBe(0);
    expect(TiltController.mapTiltToSteering(-3.4, 0)).toBe(0);
  });

  it('maps left/right phone tilt smoothly and clamps at full lock', () => {
    const rightSmall = TiltController.mapTiltToSteering(10, 0);
    const rightFull = TiltController.mapTiltToSteering(45, 0);
    const leftFull = TiltController.mapTiltToSteering(-45, 0);

    expect(rightSmall).toBeLessThan(0);
    expect(rightSmall).toBeGreaterThan(-0.5);
    expect(rightFull).toBe(-1);
    expect(leftFull).toBe(1);
  });

  it('supports calibration zero offset', () => {
    expect(TiltController.mapTiltToSteering(12, 12)).toBe(0);
    expect(TiltController.mapTiltToSteering(14, 12)).toBe(0);
    expect(TiltController.mapTiltToSteering(-12, 12)).toBe(1);
  });
});
