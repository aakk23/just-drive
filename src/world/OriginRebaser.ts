import type { Vec3 } from './types.ts';

/**
 * Tracks cumulative world origin shifts so local rendering & Rapier physics coordinates
 * always stay near `(0, 0, 0)` for floating-point precision over indefinitely long drives.
 *
 * When local position exceeds `thresholdM` in XZ (or `verticalThresholdM` in Y),
 * `checkAndComputeShift()` returns the shift `delta` to add atomically to ALL active
 * Rapier bodies, road colliders, scene meshes, camera state, and interpolation buffers.
 */
export class OriginRebaser {
  readonly thresholdM: number;
  readonly verticalThresholdM: number;
  private cumulativeOffset: Vec3 = { x: 0, y: 0, z: 0 };
  private rebaseCount = 0;

  constructor(thresholdM = 800, verticalThresholdM = 180) {
    this.thresholdM = thresholdM;
    this.verticalThresholdM = verticalThresholdM;
  }

  get count(): number {
    return this.rebaseCount;
  }

  get offset(): Vec3 {
    return { ...this.cumulativeOffset };
  }

  /** Converts a logical (pre-rebase) world position into current local coordinates. */
  toLocal(logicalPos: Vec3): Vec3 {
    return {
      x: logicalPos.x + this.cumulativeOffset.x,
      y: logicalPos.y + this.cumulativeOffset.y,
      z: logicalPos.z + this.cumulativeOffset.z,
    };
  }

  /**
   * Returns a rebase `delta` to add to all local coordinates if the player drifted beyond threshold,
   * or `null` if no rebase is needed this step.
   */
  checkAndComputeShift(localPlayerPos: Vec3): Vec3 | null {
    const horizDist = Math.hypot(localPlayerPos.x, localPlayerPos.z);
    if (horizDist < this.thresholdM && Math.abs(localPlayerPos.y) < this.verticalThresholdM) {
      return null;
    }

    const delta: Vec3 = {
      x: -localPlayerPos.x,
      y: -localPlayerPos.y,
      z: -localPlayerPos.z,
    };
    this.cumulativeOffset.x += delta.x;
    this.cumulativeOffset.y += delta.y;
    this.cumulativeOffset.z += delta.z;
    this.rebaseCount += 1;
    return delta;
  }

  reset(): void {
    this.cumulativeOffset = { x: 0, y: 0, z: 0 };
    this.rebaseCount = 0;
  }
}
