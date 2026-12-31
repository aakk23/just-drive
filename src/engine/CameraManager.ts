import * as THREE from 'three';
import type { VehicleTelemetry } from '../vehicle/VehicleDynamics.ts';

export type CameraMode = 'cockpit' | 'chase';

function shortestAngleDiff(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2);
  if (diff < 0) diff += Math.PI * 2;
  return diff - Math.PI;
}

/**
 * Manages the default first-person cockpit camera (attached to the interpolated
 * cockpit anchor, never chassis center) and a rigid-distance, heading-damped chase camera.
 *
 * Locking the chase camera's longitudinal distance to the interpolated vehicle eliminates
 * the speed-dependent lag / frame-drop rubber-banding that makes a moving car appear to
 * jump or jerk forward and backward in chase view.
 */
export class CameraManager {
  readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'chase';
  private swayX = 0;
  private swayY = 0;
  private lookYaw = 0;
  private chaseYaw = 0;
  private chaseY = 0;
  private chaseInitialized = false;
  private currentFov = 72;
  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpWorldQuat = new THREE.Quaternion();
  private readonly tmpOffset = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly chaseDistance = 5.65;
  private readonly chaseHeightOffset = 1.92;
  private readonly chaseLookAhead = 12.0;

  constructor(aspect: number) {
    // PRD §6.11: FOV range 70–80 degrees; near 0.05 prevents steering-wheel clipping;
    // far 1800 keeps extended road streaming (1.8 km ahead), sky dome (r=760), starfield (r=710),
    // moon (d=620), and full city valley unclipped with zero visible cutoff edge.
    this.camera = new THREE.PerspectiveCamera(72, Math.max(aspect, 0.1), 0.05, 1800);
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    if (mode === 'chase') {
      this.chaseInitialized = false;
    }
  }

  toggleMode(): CameraMode {
    const next: CameraMode = this.mode === 'cockpit' ? 'chase' : 'cockpit';
    this.setMode(next);
    return next;
  }

  updateAspect(aspect: number): void {
    this.camera.aspect = Math.max(aspect, 0.1);
    this.camera.updateProjectionMatrix();
  }

  reset(): void {
    this.swayX = 0;
    this.swayY = 0;
    this.lookYaw = 0;
    this.chaseInitialized = false;
    this.currentFov = 72;
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();
  }

  shiftBy(delta: { x: number; y: number; z: number }): void {
    this.chaseY += delta.y;
    this.camera.position.x += delta.x;
    this.camera.position.y += delta.y;
    this.camera.position.z += delta.z;
  }

  update(
    dt: number,
    cockpitAnchor: THREE.Object3D,
    vehicleRoot: THREE.Object3D,
    telemetry: VehicleTelemetry,
  ): void {
    const clampedDt = Math.min(Math.max(dt, 1 / 240), 0.1);
    const smooth = 1 - Math.exp(-8 * clampedDt);

    // Subtle speed-rush FOV punch within PRD §6.11 range (72° cruising -> 80° boosting).
    const targetFov = telemetry.boostActive ? 80 : 72;
    const fovSmooth = 1 - Math.exp(-(telemetry.boostActive ? 4.5 : 3.2) * clampedDt);
    const nextFov = this.currentFov + (targetFov - this.currentFov) * fovSmooth;
    if (Math.abs(nextFov - this.currentFov) > 0.02) {
      this.currentFov = nextFov;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.mode === 'cockpit') {
      const speedNorm = Math.min(1, telemetry.speedMs / 30);
      const targetSwayX = -telemetry.steerNormalized * 0.025 * speedNorm;
      const targetSwayY = -telemetry.pitchRad * 0.04;
      const targetLookYaw = -telemetry.steerNormalized * 0.035 * speedNorm;

      this.swayX += (targetSwayX - this.swayX) * smooth;
      this.swayY += (targetSwayY - this.swayY) * smooth;
      this.lookYaw += (targetLookYaw - this.lookYaw) * smooth;

      cockpitAnchor.getWorldPosition(this.tmpWorldPos);
      cockpitAnchor.getWorldQuaternion(this.tmpWorldQuat);

      this.tmpOffset.set(this.swayX, this.swayY, 0).applyQuaternion(this.tmpWorldQuat);
      this.camera.position.copy(this.tmpWorldPos).add(this.tmpOffset);

      this.camera.quaternion.copy(this.tmpWorldQuat);
      this.camera.rotateY(this.lookYaw);
      this.camera.rotateX(-0.056);
    } else {
      vehicleRoot.getWorldPosition(this.tmpWorldPos);
      vehicleRoot.getWorldQuaternion(this.tmpWorldQuat);
      this.tmpEuler.setFromQuaternion(this.tmpWorldQuat, 'YXZ');
      const targetYaw = this.tmpEuler.y;
      const targetY = this.tmpWorldPos.y + this.chaseHeightOffset;

      if (!this.chaseInitialized) {
        this.chaseYaw = targetYaw;
        this.chaseY = targetY;
        this.chaseInitialized = true;
      } else {
        const yawSmooth = 1 - Math.exp(-7.5 * clampedDt);
        const ySmooth = 1 - Math.exp(-6.5 * clampedDt);
        this.chaseYaw += shortestAngleDiff(this.chaseYaw, targetYaw) * yawSmooth;
        this.chaseY += (targetY - this.chaseY) * ySmooth;
      }

      // Fixed trailing distance along smoothed heading -> zero longitudinal rubber-banding/jumping!
      const sinY = Math.sin(this.chaseYaw);
      const cosY = Math.cos(this.chaseYaw);
      this.camera.position.set(
        this.tmpWorldPos.x + sinY * this.chaseDistance,
        this.chaseY,
        this.tmpWorldPos.z + cosY * this.chaseDistance,
      );

      this.tmpLookTarget.set(
        this.tmpWorldPos.x - sinY * this.chaseLookAhead,
        this.tmpWorldPos.y + 0.95,
        this.tmpWorldPos.z - cosY * this.chaseLookAhead,
      );

      this.camera.up.copy(this.tmpUp);
      this.camera.lookAt(this.tmpLookTarget);
    }
  }
}
