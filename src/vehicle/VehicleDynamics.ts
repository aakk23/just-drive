import type { Quat, Vec3, VehiclePhysicsAdapter, WheelContact } from '../physics/types.ts';
import { DEFAULT_VEHICLE_CONFIG, type VehicleConfig } from './VehicleConfig.ts';

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steering: number; // -1 (left) .. +1 (right)
  handbrake: number; // 0..1
  boost?: number; // 0..1
}

export interface WheelTelemetry {
  id: 'FL' | 'FR' | 'RL' | 'RR';
  grounded: boolean;
  compression: number; // meters
  compressionRatio: number; // 0..1
  rayLength: number; // meters from anchor to contact/max
  steerAngleRad: number; // +Y yaw (positive = left)
  spinAngleRad: number;
  normalLoadN: number;
  lateralForceN: number;
  longitudinalForceN: number;
}

export interface VehicleTelemetry {
  position: Vec3;
  rotation: Quat;
  speedMs: number;
  speedKmh: number;
  forwardSpeedMs: number;
  rpm: number;
  gear: number; // -1 = R, 1..6 = forward
  isReversing: boolean;
  steerNormalized: number; // -1 (left) .. +1 (right)
  centerSteerAngleRad: number; // +Y yaw (positive = left)
  pitchRad: number;
  rollRad: number;
  headingRad: number;
  throttleApplied: number;
  brakeApplied: number;
  absActive: boolean;
  tcsActive: boolean;
  boostActive: boolean;
  boostCharge: number; // 0..1
  groundedWheelCount: number;
  distanceMeters: number;
  wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];
}

const AIR_DENSITY = 1.225;

// Small allocation-free vector/quaternion helpers (no Three.js or Rapier imports needed).
function rotateVecByQuat(v: Vec3, q: Quat): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) {
    return { x: 0, y: 1, z: 0 };
  }
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Pure TypeScript 4-wheel force-based vehicle dynamics.
 *
 * Ownership rule:
 * - Does NOT import Rapier or maintain a second chassis simulation.
 * - Reads chassis kinematics and WheelContact[] from VehiclePhysicsAdapter.
 * - Calculates steering geometry (Ackermann), suspension spring/damper, anti-roll,
 *   tire slip/grip, drag, rolling resistance, ABS/TCS, and applies forces to the
 *   single Rapier-owned chassis body through the adapter.
 */
export class VehicleDynamics {
  readonly config: VehicleConfig;
  private steerNormalized = 0; // smoothed -1 (left) .. +1 (right)
  private gear = 1;
  private rpm = 800;
  private isReversing = false;
  private shiftCooldown = 0;
  private distanceMeters = 0;
  private boostCharge = 1;
  private boostActive = false;
  private boostRegenDelay = 0;
  private boostLockedOut = false;
  private readonly prevCompressions = [0, 0, 0, 0];
  private readonly filteredCompVel = [0, 0, 0, 0];
  private readonly wheelSpinAngles = [0, 0, 0, 0];
  private lastTelemetry: VehicleTelemetry | null = null;

  constructor(config: VehicleConfig = DEFAULT_VEHICLE_CONFIG) {
    this.config = config;
    this.rpm = config.idleRpm;
  }

  getTelemetry(): VehicleTelemetry | null {
    return this.lastTelemetry;
  }

  reset(preserveDistance = false): void {
    this.steerNormalized = 0;
    this.gear = 1;
    this.rpm = this.config.idleRpm;
    this.isReversing = false;
    this.shiftCooldown = 0;
    if (!preserveDistance) {
      this.distanceMeters = 0;
      this.boostCharge = 1;
    }
    this.boostActive = false;
    this.boostRegenDelay = 0;
    this.boostLockedOut = false;
    this.prevCompressions.fill(0);
    this.filteredCompVel.fill(0);
    this.wheelSpinAngles.fill(0);
    this.lastTelemetry = null;
  }

  computeSpeedSensitiveMaxSteerRad(speedMs: number): number {
    // Smooth progressive curve with a generous highway floor (no cliff/lockup above 50 km/h!):
    // ~30° standstill, ~12.3° @50 km/h, ~7.6° @80 km/h, ~6.3° @100 km/h, ~5.5° @125 km/h.
    // ESC sideslip control keeps these responsive angles planted and drift-free.
    const absSpeed = Math.abs(speedMs);
    const minRad = this.config.minHighwaySteerAngleRad;
    const taper = 1 / (1 + Math.pow(absSpeed / 8.5, 1.65));
    return minRad + (this.config.maxSteerAngleRad - minRad) * taper;
  }

  computeSpeedSensitiveTurnInRate(speedMs: number): number {
    const t = clamp(Math.abs(speedMs) / 28, 0, 1); // 0 -> 100 km/h
    return (
      this.config.steerSpeedTurnInLow +
      (this.config.steerSpeedTurnInHigh - this.config.steerSpeedTurnInLow) * t
    );
  }

  /**
   * Computes Ackermann left/right wheel yaw angles around +Y (positive = steer left)
   * using the bicycle model center angle as geometric reference.
   */
  computeAckermannAngles(centerYawRad: number): { left: number; right: number } {
    if (Math.abs(centerYawRad) < 1e-5) {
      return { left: 0, right: 0 };
    }
    const L = this.config.wheelbase;
    const halfT = this.config.trackWidth * 0.5;
    const tanA = Math.tan(centerYawRad);
    const R = L / tanA; // signed turning radius (+ = left turn)
    const left = Math.atan(L / (R - halfT));
    const right = Math.atan(L / (R + halfT));
    return { left, right };
  }

  update(fixedDt: number, rawInput: VehicleInput, adapter: VehiclePhysicsAdapter): VehicleTelemetry | null {
    const chassis = adapter.getChassisState();
    if (!chassis) {
      return null;
    }

    const input: VehicleInput = {
      throttle: clamp(rawInput.throttle, 0, 1),
      brake: clamp(rawInput.brake, 0, 1),
      steering: clamp(rawInput.steering, -1, 1),
      handbrake: clamp(rawInput.handbrake, 0, 1),
      boost: clamp(rawInput.boost ?? 0, 0, 1),
    };

    const q = chassis.rotation;
    const chassisRight = rotateVecByQuat({ x: 1, y: 0, z: 0 }, q);
    const chassisUp = rotateVecByQuat({ x: 0, y: 1, z: 0 }, q);
    const chassisForward = rotateVecByQuat({ x: 0, y: 0, z: -1 }, q); // -Z forward
    const rayDir = { x: -chassisUp.x, y: -chassisUp.y, z: -chassisUp.z };

    const forwardSpeedMs = dot(chassis.linearVelocity, chassisForward);
    const speedMs = Math.hypot(
      chassis.linearVelocity.x,
      chassis.linearVelocity.y,
      chassis.linearVelocity.z,
    );
    this.distanceMeters += Math.abs(forwardSpeedMs) * fixedDt;

    // 1. Speed-sensitive steering smoothing (weighted turn-in at speed, brisk return-to-center).
    const steerTarget = input.steering;
    const returning =
      Math.abs(steerTarget) < Math.abs(this.steerNormalized) ||
      Math.sign(steerTarget) !== Math.sign(this.steerNormalized);
    const steerRate = returning
      ? this.config.steerSpeedReturn
      : this.computeSpeedSensitiveTurnInRate(forwardSpeedMs);
    const maxDelta = steerRate * fixedDt;
    this.steerNormalized += clamp(steerTarget - this.steerNormalized, -maxDelta, maxDelta);

    // Steering positive (+1) means steer RIGHT -> negative yaw around +Y.
    const maxSteerRad = this.computeSpeedSensitiveMaxSteerRad(forwardSpeedMs);
    const centerSteerAngleRad = -this.steerNormalized * maxSteerRad;
    const ackermann = this.computeAckermannAngles(centerSteerAngleRad);

    // 2. Smooth automatic transmission & reverse transition.
    this.updateTransmission(fixedDt, forwardSpeedMs, input);

    // 3. Reset accumulated user forces for this step before applying fresh forces.
    adapter.resetForces();

    const maxRayLength = this.config.suspensionRestLength + this.config.wheelRadius;
    const contacts: WheelContact[] = [];
    const compressions: number[] = [0, 0, 0, 0];
    const normalLoads: number[] = [0, 0, 0, 0];
    const anchorsWorld: Vec3[] = [];
    const wheelSteerAngles: number[] = [0, 0, 0, 0];
    let groundedWheelCount = 0;

    // 4. First pass: raycast each wheel and compute suspension spring + damper normal load.
    for (let i = 0; i < 4; i += 1) {
      const spec = this.config.wheels[i]!;
      const worldOffset = rotateVecByQuat(spec.anchor, q);
      const anchorWorld: Vec3 = {
        x: chassis.position.x + worldOffset.x,
        y: chassis.position.y + worldOffset.y,
        z: chassis.position.z + worldOffset.z,
      };
      anchorsWorld.push(anchorWorld);

      const contact = adapter.castWheelRay(anchorWorld, rayDir, maxRayLength);
      contacts.push(contact);

      wheelSteerAngles[i] = spec.isFront
        ? spec.id === 'FL'
          ? ackermann.left
          : ackermann.right
        : 0;

      if (!contact.hit) {
        this.prevCompressions[i] = 0;
        this.filteredCompVel[i] = 0;
        continue;
      }

      groundedWheelCount += 1;
      const compression = clamp(
        maxRayLength - contact.distance,
        0,
        this.config.suspensionRestLength,
      );
      compressions[i] = compression;

      const rawCompVel = clamp(
        (compression - this.prevCompressions[i]!) / fixedDt,
        -this.config.maxCompressionVelocity,
        this.config.maxCompressionVelocity,
      );
      this.prevCompressions[i] = compression;
      // Gentle low-pass filter strips high-frequency trimesh chord-edge noise from damping force.
      const compVelocity = this.filteredCompVel[i]! + (rawCompVel - this.filteredCompVel[i]!) * 0.35;
      this.filteredCompVel[i] = compVelocity;

      const damping = compVelocity >= 0 ? spec.bumpDamping : spec.reboundDamping;
      const rawSpringForce = compression * spec.springStiffness + compVelocity * damping;
      // Scale slightly by normal alignment so glancing hits don't spike.
      const normalAlign = clamp(dot(contact.normal, chassisUp), 0.2, 1.0);
      normalLoads[i] = clamp(rawSpringForce * normalAlign, 0, this.config.maxSuspensionForce);
    }

    // 5. Anti-roll bars (left/right differential per axle keeps cornering flat & comfortable).
    const frontRollDiff = compressions[0]! - compressions[1]!;
    const frontAntiRoll = frontRollDiff * this.config.antiRollFront;
    if (contacts[0]!.hit && contacts[1]!.hit) {
      normalLoads[0] = clamp(normalLoads[0]! + frontAntiRoll, 0, this.config.maxSuspensionForce);
      normalLoads[1] = clamp(normalLoads[1]! - frontAntiRoll, 0, this.config.maxSuspensionForce);
    }
    const rearRollDiff = compressions[2]! - compressions[3]!;
    const rearAntiRoll = rearRollDiff * this.config.antiRollRear;
    if (contacts[2]!.hit && contacts[3]!.hit) {
      normalLoads[2] = clamp(normalLoads[2]! + rearAntiRoll, 0, this.config.maxSuspensionForce);
      normalLoads[3] = clamp(normalLoads[3]! - rearAntiRoll, 0, this.config.maxSuspensionForce);
    }

    // Determine effective drive/brake requests (reverse kicks in cleanly when stopped + holding S).
    const driveThrottle = this.isReversing ? input.brake : input.throttle;
    const serviceBrake = this.isReversing ? input.throttle : input.brake;

    // Update rechargeable boost tank (only engages forward with throttle & no brake/handbrake).
    const wantsBoost =
      (input.boost ?? 0) > 0.1 &&
      !this.isReversing &&
      driveThrottle > 0.1 &&
      serviceBrake < 0.1 &&
      input.handbrake < 0.1;
    if (wantsBoost && !this.boostLockedOut && this.boostCharge > 0.001) {
      this.boostActive = true;
      this.boostCharge = Math.max(0, this.boostCharge - this.config.boostDrainPerSec * fixedDt);
      this.boostRegenDelay = this.config.boostRegenDelaySec;
      if (this.boostCharge <= 0.001) {
        this.boostCharge = 0;
        this.boostLockedOut = true;
      }
    } else {
      this.boostActive = false;
      if (this.boostRegenDelay > 0) {
        this.boostRegenDelay = Math.max(0, this.boostRegenDelay - fixedDt);
      } else {
        this.boostCharge = Math.min(1, this.boostCharge + this.config.boostRegenPerSec * fixedDt);
      }
      if (this.boostLockedOut && this.boostCharge >= this.config.boostMinResumeCharge) {
        this.boostLockedOut = false;
      }
    }

    // Gentle torque taper & configurable max highway speed governor (125 km/h normal, 185 km/h boost).
    const gearRatio = this.isReversing ? 3.2 : this.config.gearRatios[this.gear - 1] ?? 1.0;
    const rpmNorm = clamp(
      (this.rpm - this.config.idleRpm) / (this.config.redlineRpm - this.config.idleRpm),
      0,
      1,
    );
    const torqueCurve = 0.75 + 0.32 * Math.sin(rpmNorm * Math.PI * 0.85);
    const drivenWheelCount = 2; // RWD
    const effectiveMaxKmh = this.boostActive
      ? this.config.boostMaxSpeedKmh
      : this.config.maxSpeedKmh;
    const maxSpeedMs = effectiveMaxKmh / 3.6;
    const fadeStartMs = maxSpeedMs * 0.84;
    const topSpeedFade =
      this.isReversing
        ? clamp(1 - Math.abs(forwardSpeedMs) / this.config.reverseMaxSpeedMs, 0, 1)
        : clamp(1 - Math.max(0, forwardSpeedMs - fadeStartMs) / Math.max(0.5, maxSpeedMs - fadeStartMs), 0, 1);
    const boostForceMult = this.boostActive ? this.config.boostForceMultiplier : 1.0;

    const perWheelDriveBase = this.isReversing
      ? (-driveThrottle * this.config.reverseForceN * topSpeedFade) / drivenWheelCount
      : (driveThrottle *
          this.config.maxEngineForceN *
          boostForceMult *
          torqueCurve *
          (0.65 + (gearRatio / 3.45) * 0.55) *
          topSpeedFade) /
        drivenWheelCount;

    let absActive = false;
    let tcsActive = false;

    const wheelTelemetryList: WheelTelemetry[] = [];

    // 6. Second pass: apply suspension + tire longitudinal/lateral forces at each wheel.
    for (let i = 0; i < 4; i += 1) {
      const spec = this.config.wheels[i]!;
      const contact = contacts[i]!;
      const anchorWorld = anchorsWorld[i]!;
      const steerYaw = wheelSteerAngles[i]!;
      const normalLoad = normalLoads[i]!;

      // Wheel forward/right axes projected onto contact plane.
      const localWheelForward: Vec3 = {
        x: -Math.sin(steerYaw),
        y: 0,
        z: -Math.cos(steerYaw),
      };
      const localWheelRight: Vec3 = {
        x: Math.cos(steerYaw),
        y: 0,
        z: -Math.sin(steerYaw),
      };

      const worldWheelForwardBase = rotateVecByQuat(localWheelForward, q);
      const worldWheelRightBase = rotateVecByQuat(localWheelRight, q);

      let latForceMag = 0;
      let longForceMag = 0;

      if (contact.hit && normalLoad > 0) {
        const n = normalize(contact.normal);
        // Project wheel axes onto the road tangent plane.
        const fDotN = dot(worldWheelForwardBase, n);
        const wForward = normalize({
          x: worldWheelForwardBase.x - n.x * fDotN,
          y: worldWheelForwardBase.y - n.y * fDotN,
          z: worldWheelForwardBase.z - n.z * fDotN,
        });
        const wRight = normalize(cross(wForward, n));

        // Velocity of chassis at wheel contact point relative to exact Center of Mass: v + ω × r_com
        const comWorldOffset = rotateVecByQuat(this.config.chassisSpec.centerOfMassOffset, q);
        const r = {
          x: contact.point.x - (chassis.position.x + comWorldOffset.x),
          y: contact.point.y - (chassis.position.y + comWorldOffset.y),
          z: contact.point.z - (chassis.position.z + comWorldOffset.z),
        };
        const pointVel = {
          x: chassis.linearVelocity.x + (chassis.angularVelocity.y * r.z - chassis.angularVelocity.z * r.y),
          y: chassis.linearVelocity.y + (chassis.angularVelocity.z * r.x - chassis.angularVelocity.x * r.z),
          z: chassis.linearVelocity.z + (chassis.angularVelocity.x * r.y - chassis.angularVelocity.y * r.x),
        };

        const vLong = dot(pointVel, wForward);
        const vLat = dot(pointVel, wRight);

        // Friction capacity for this wheel (handbrake relaxes rear lateral grip smoothly).
        const handbrakeFactor = !spec.isFront && input.handbrake > 0.1 ? 0.58 : 1.0;
        const maxGripForce = this.config.tireFrictionMu * spec.gripFactor * handbrakeFactor * normalLoad;

        // Lateral tire force: crisp linear tracking near zero slip, progressive tanh saturation.
        const vReg = 1.2;
        const slipAngle = Math.atan2(vLat, Math.hypot(vLong, vReg));
        latForceMag = -maxGripForce * Math.tanh(slipAngle * this.config.corneringStiffness * 0.55);

        // Longitudinal force: drive + progressive braking + rolling resistance + engine braking.
        let desiredLong = 0;

        if (spec.isDriven && driveThrottle > 0.01) {
          desiredLong += perWheelDriveBase;
        }

        // Rolling resistance always opposes velocity softly.
        const rollDir = Math.abs(vLong) > 0.05 ? Math.sign(vLong) : vLong / 0.05;
        desiredLong -= rollDir * this.config.rollingResistanceCoeff * normalLoad;

        // Engine braking when off throttle.
        if (spec.isDriven && driveThrottle < 0.05 && Math.abs(vLong) > 0.5) {
          desiredLong -= Math.sign(vLong) * this.config.engineBrakingCoeff * (1 + Math.abs(vLong) * 0.25);
        }

        // Service braking (60/40 front/rear bias for stable braking).
        const brakeBias = spec.isFront ? 0.62 : 0.38;
        let brakeForce = serviceBrake * this.config.maxBrakeForceN * 0.5 * brakeBias;
        if (!spec.isFront && input.handbrake > 0.01) {
          brakeForce += input.handbrake * this.config.handbrakeForceN * 0.5;
        }

        if (brakeForce > 0) {
          // Optional ABS keeps brake force safely inside peak grip while steering.
          if (this.config.absEnabled && Math.abs(vLong) > 2.5 && brakeForce > maxGripForce * 0.92) {
            brakeForce = maxGripForce * 0.92;
            absActive = true;
          }
          const brakeDir = Math.abs(vLong) > 0.25 ? Math.sign(vLong) : vLong / 0.25;
          desiredLong -= brakeDir * brakeForce;
        }

        // Optional TCS gently caps excessive wheel drive against grip limit.
        if (
          this.config.tcsEnabled &&
          spec.isDriven &&
          driveThrottle > 0.05 &&
          Math.abs(desiredLong) > maxGripForce * 0.9
        ) {
          desiredLong = Math.sign(desiredLong) * maxGripForce * 0.9;
          tcsActive = true;
        }

        longForceMag = desiredLong;

        // Combined-slip friction circle clamping.
        const totalHoriz = Math.hypot(latForceMag, longForceMag);
        if (totalHoriz > maxGripForce && totalHoriz > 1e-4) {
          const scale = maxGripForce / totalHoriz;
          latForceMag *= scale;
          longForceMag *= scale;
        }

        // Apply suspension force along road normal at wheel anchor (keeps ride level).
        adapter.applyForceAtPoint(
          { x: n.x * normalLoad, y: n.y * normalLoad, z: n.z * normalLoad },
          anchorWorld,
        );

        // Apply tire force blended partway toward contact patch for tactile yet safe body roll.
        const applyPoint: Vec3 = {
          x: anchorWorld.x + (contact.point.x - anchorWorld.x) * 0.55,
          y: anchorWorld.y + (contact.point.y - anchorWorld.y) * 0.55,
          z: anchorWorld.z + (contact.point.z - anchorWorld.z) * 0.55,
        };
        const tireForceWorld: Vec3 = {
          x: wForward.x * longForceMag + wRight.x * latForceMag,
          y: wForward.y * longForceMag + wRight.y * latForceMag,
          z: wForward.z * longForceMag + wRight.z * latForceMag,
        };
        adapter.applyForceAtPoint(tireForceWorld, applyPoint);

        // Track wheel spin visually from ground velocity.
        this.wheelSpinAngles[i] =
          (this.wheelSpinAngles[i]! - (vLong / this.config.wheelRadius) * fixedDt) % (Math.PI * 2);
      } else {
        // Gentle spin-down while airborne.
        this.wheelSpinAngles[i] =
          (this.wheelSpinAngles[i]! - (forwardSpeedMs / this.config.wheelRadius) * fixedDt * 0.5) %
          (Math.PI * 2);
      }

      // Compute unused parameter reference guard via wheel axis check.
      void worldWheelRightBase;

      wheelTelemetryList.push({
        id: spec.id,
        grounded: contact.hit,
        compression: compressions[i]!,
        compressionRatio: clamp(compressions[i]! / this.config.suspensionRestLength, 0, 1),
        rayLength: contact.hit ? contact.distance : maxRayLength,
        steerAngleRad: steerYaw,
        spinAngleRad: this.wheelSpinAngles[i]!,
        normalLoadN: normalLoad,
        lateralForceN: latForceMag,
        longitudinalForceN: longForceMag,
      });
    }

    // 7. Aerodynamic drag (0.5 * rho * CdA * v^2 opposing velocity).
    if (speedMs > 0.1) {
      const dragMag = 0.5 * AIR_DENSITY * this.config.aeroDragAreaCdA * speedMs * speedMs;
      adapter.applyCentralForce({
        x: -(chassis.linearVelocity.x / speedMs) * dragMag,
        y: -(chassis.linearVelocity.y / speedMs) * dragMag,
        z: -(chassis.linearVelocity.z / speedMs) * dragMag,
      });
    }

    // 7b. Electronic Stability Control (ESC) + asymmetric yaw damping.
    // Allows responsive turning at ALL highway speeds while killing unintended rear-end drift/slide.
    if (groundedWheelCount >= 3 && speedMs > 2.5) {
      const yawVel = dot(chassis.angularVelocity, chassisUp);
      const speedScale = clamp(speedMs / 20, 0.35, 1.6);
      const isReleased = Math.abs(input.steering) < 0.05;

      // Active yaw damping: gentle while steering, firm on release to straighten cleanly.
      const dampMult = isReleased ? 7.0 : 1.0;
      let totalYawTorque = -yawVel * this.config.yawDampingCoeff * speedScale * dampMult;

      // ESC: directly opposes sideways chassis velocity (vLat) whenever body tries to drift.
      const vLongBody = dot(chassis.linearVelocity, chassisForward);
      const vLatBody = dot(chassis.linearVelocity, chassisRight);
      const bodySlipRad = Math.atan2(vLatBody, Math.max(2.0, Math.abs(vLongBody)));
      const slipExcess =
        Math.abs(bodySlipRad) > 0.025
          ? bodySlipRad - Math.sign(bodySlipRad) * 0.025
          : 0;
      // Positive vLat (sliding right) -> apply negative Y torque? No! Wait:
      // Sliding right (+X) while nose points -Z means rear swung LEFT -> need RIGHT (+X) force
      // or counter-yaw rotating nose back toward velocity vector (clockwise = -Y!).
      // Check right-hand rule: thumb along +Y -> +yaw turns -Z toward -X (left).
      // So sliding RIGHT (+X velocity, vLat > 0) means velocity is RIGHT of nose -> turn nose RIGHT (-Y)!
      totalYawTorque -= slipExcess * this.config.escSideslipGain * speedScale;

      adapter.applyTorque({
        x: chassisUp.x * totalYawTorque,
        y: chassisUp.y * totalYawTorque,
        z: chassisUp.z * totalYawTorque,
      });

      // Gentle lateral scrub when body tries to slide sideways (> ~2° slip) — keeps car glued on rails.
      if (Math.abs(vLatBody) > 0.6 && input.handbrake < 0.1) {
        const scrubForce = -vLatBody * 900 * speedScale;
        adapter.applyCentralForce({
          x: chassisRight.x * scrubForce,
          y: chassisRight.y * scrubForce,
          z: chassisRight.z * scrubForce,
        });
      }
    }

    // 8. Low-speed static hold / resting damper so parked car sits dead-still on mild grades.
    if (
      groundedWheelCount >= 3 &&
      driveThrottle < 0.02 &&
      (serviceBrake > 0.05 || input.handbrake > 0.05 || speedMs < 0.25)
    ) {
      if (speedMs < 0.35) {
        adapter.dampRestingMotion();
      }
    }

    // 9. Compute orientation angles for telemetry & cockpit head damping.
    const headingRad = Math.atan2(-chassisForward.x, -chassisForward.z);
    const pitchRad = Math.asin(clamp(chassisForward.y, -1, 1));
    const rollRad = Math.asin(clamp(-chassisRight.y, -1, 1));

    const telemetry: VehicleTelemetry = {
      position: { ...chassis.position },
      rotation: { ...chassis.rotation },
      speedMs,
      speedKmh: speedMs * 3.6,
      forwardSpeedMs,
      rpm: this.rpm,
      gear: this.isReversing ? -1 : this.gear,
      isReversing: this.isReversing,
      steerNormalized: this.steerNormalized,
      centerSteerAngleRad,
      pitchRad,
      rollRad,
      headingRad,
      throttleApplied: driveThrottle,
      brakeApplied: serviceBrake,
      absActive,
      tcsActive,
      boostActive: this.boostActive,
      boostCharge: this.boostCharge,
      groundedWheelCount,
      distanceMeters: this.distanceMeters,
      wheels: wheelTelemetryList as [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry],
    };
    this.lastTelemetry = telemetry;
    return telemetry;
  }

  private updateTransmission(fixedDt: number, forwardSpeedMs: number, input: VehicleInput): void {
    this.shiftCooldown = Math.max(0, this.shiftCooldown - fixedDt);

    // Intuitive reverse transition when nearly stopped:
    if (Math.abs(forwardSpeedMs) < 0.8) {
      if (input.brake > 0.15 && input.throttle < 0.05) {
        this.isReversing = true;
      } else if (input.throttle > 0.15 && input.brake < 0.05) {
        this.isReversing = false;
      }
    } else if (forwardSpeedMs > 1.5) {
      this.isReversing = false;
    }

    if (this.isReversing) {
      const wheelRpm = (Math.abs(forwardSpeedMs) / (2 * Math.PI * this.config.wheelRadius)) * 60;
      const targetRpm = clamp(
        this.config.idleRpm + wheelRpm * 3.2 * this.config.finalDriveRatio + input.brake * 350,
        this.config.idleRpm,
        this.config.redlineRpm * 0.65,
      );
      this.rpm += (targetRpm - this.rpm) * clamp(fixedDt * 8, 0, 1);
      return;
    }

    const ratio = this.config.gearRatios[this.gear - 1] ?? 1.0;
    const wheelRpm = (Math.max(0, forwardSpeedMs) / (2 * Math.PI * this.config.wheelRadius)) * 60;
    const targetRpm = clamp(
      Math.max(this.config.idleRpm, wheelRpm * ratio * this.config.finalDriveRatio),
      this.config.idleRpm,
      this.config.redlineRpm,
    );
    this.rpm += (targetRpm - this.rpm) * clamp(fixedDt * 10, 0, 1);

    if (this.shiftCooldown > 0) {
      return;
    }

    const upshiftRpm = 3300 + input.throttle * 1450; // Calm early highway shifts (uses gears 4–6 comfortably)
    const downshiftRpm = 1550 + input.throttle * 350;

    if (this.rpm > upshiftRpm && this.gear < this.config.gearRatios.length) {
      this.gear += 1;
      this.shiftCooldown = 0.45;
    } else if (this.rpm < downshiftRpm && this.gear > 1 && forwardSpeedMs > 1.5) {
      this.gear -= 1;
      this.shiftCooldown = 0.35;
    }
  }
}
