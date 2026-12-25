import * as THREE from 'three';

/**
 * Single-draw-call player-centered falling rain (`THREE.LineSegments`).
 * Uses short, delicate, wind-slanted rain streaks (not long vertical bars)
 * with subtle misty opacity tuned for moonlit night visibility.
 */
export class RainSystem {
  readonly mesh: THREE.LineSegments;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.LineBasicMaterial;
  private readonly count: number;
  private activeCount: number;
  private readonly positions: Float32Array;
  private readonly offsets: Float32Array; // local x, y, z per drop
  private readonly speeds: Float32Array;
  private readonly lens: Float32Array;

  private readonly spanX = 30;
  private readonly spanY = 16;
  private readonly spanZ = 38;

  constructor(isMobile = false) {
    this.count = isMobile ? 420 : 900;
    this.activeCount = this.count;
    this.positions = new Float32Array(this.count * 2 * 3);
    this.offsets = new Float32Array(this.count * 3);
    this.speeds = new Float32Array(this.count);
    this.lens = new Float32Array(this.count);

    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    for (let i = 0; i < this.activeCount; i += 1) {
      this.offsets[i * 3] = (rand() - 0.5) * this.spanX;
      this.offsets[i * 3 + 1] = rand() * this.spanY;
      this.offsets[i * 3 + 2] = (rand() - 0.5) * this.spanZ;
      this.speeds[i] = 14 + rand() * 7;
      this.lens[i] = 0.72 + rand() * 0.56;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    this.material = new THREE.LineBasicMaterial({
      color: '#a8c2e6',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  setDensityScale(scale: number): void {
    const clamped = Math.max(0.25, Math.min(1, scale));
    this.activeCount = Math.max(1, Math.round(this.count * clamped));
    this.geometry.setDrawRange(0, this.activeCount * 2);
  }

  update(
    dt: number,
    rainfall: number,
    anchorPos: THREE.Vector3,
    headingRad: number,
    forwardSpeedMs: number,
  ): void {
    const active = rainfall > 0.03;
    this.mesh.visible = active;
    if (!active) {
      return;
    }

    // Soft misty opacity so streaks blend naturally into moonlit fog.
    this.material.opacity = Math.min(0.28, 0.08 + rainfall * 0.22);
    this.mesh.position.set(anchorPos.x, anchorPos.y, anchorPos.z);
    this.mesh.rotation.y = headingRad;

    // Short, crisp falling drops (~16–32 cm) instead of long vertical bars.
    const baseStreakLen = 0.16 + rainfall * 0.15;
    const windSlantX = 0.045;
    const speedTiltZ = Math.min(0.55, 0.06 + forwardSpeedMs * 0.016);

    const halfX = this.spanX * 0.5;
    const halfZ = this.spanZ * 0.5;

    for (let i = 0; i < this.activeCount; i += 1) {
      const oi = i * 3;
      let x = this.offsets[oi]! - 0.65 * dt;
      let y = this.offsets[oi + 1]! - this.speeds[i]! * dt;
      let z = this.offsets[oi + 2]! + forwardSpeedMs * 0.35 * dt;

      if (x < -halfX) x += this.spanX;
      if (y < -2) y += this.spanY;
      if (z > halfZ) z -= this.spanZ;
      else if (z < -halfZ) z += this.spanZ;

      this.offsets[oi] = x;
      this.offsets[oi + 1] = y;
      this.offsets[oi + 2] = z;

      const len = baseStreakLen * this.lens[i]!;
      const pi = i * 6;
      // Top tail of raindrop
      this.positions[pi] = x;
      this.positions[pi + 1] = y;
      this.positions[pi + 2] = z;
      // Bottom head of raindrop (subtle diagonal wind + motion slant)
      this.positions[pi + 3] = x - windSlantX;
      this.positions[pi + 4] = y - len;
      this.positions[pi + 5] = z + speedTiltZ;
    }

    this.geometry.attributes.position!.needsUpdate = true;
  }

  handleContextRestored(): void {
    this.material.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
