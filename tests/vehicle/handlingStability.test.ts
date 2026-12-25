import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../src/physics/PhysicsConfig.ts';
import type { Quat, Vec3, VehiclePhysicsAdapter } from '../../src/physics/types.ts';
import { DEFAULT_VEHICLE_CONFIG } from '../../src/vehicle/VehicleConfig.ts';
import { VehicleDynamics } from '../../src/vehicle/VehicleDynamics.ts';

function qMul(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

function rotV(v: Vec3, q: Quat): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w - iw * q.x - iy * q.z + iz * q.y,
    y: iy * q.w - iw * q.y - iz * q.x + ix * q.z,
    z: iz * q.w - iw * q.z - ix * q.y + iy * q.x,
  };
}

function createRigidBodyHarness() {
  const cfg = DEFAULT_VEHICLE_CONFIG;
  const m = cfg.chassisSpec.massKg;
  const I = cfg.chassisSpec.principalInertia;
  const pos: Vec3 = { x: 0, y: 0.61, z: 0 };
  const q: Quat = { x: 0, y: 0, z: 0, w: 1 };
  const lv: Vec3 = { x: 0, y: 0, z: 0 };
  const av: Vec3 = { x: 0, y: 0, z: 0 };
  let sumF: Vec3 = { x: 0, y: 0, z: 0 };
  let sumT: Vec3 = { x: 0, y: 0, z: 0 };

  const adapter: VehiclePhysicsAdapter = {
    getChassisState: () => ({
      position: { ...pos },
      rotation: { ...q },
      linearVelocity: { ...lv },
      angularVelocity: { ...av },
    }),
    castWheelRay: (o, d, maxD) => {
      if (d.y >= -1e-4) {
        return { hit: false, distance: maxD, point: o, normal: { x: 0, y: 1, z: 0 }, surfaceId: 0, colliderHandle: null };
      }
      const t = -o.y / d.y;
      if (t < 0 || t > maxD) {
        return { hit: false, distance: maxD, point: o, normal: { x: 0, y: 1, z: 0 }, surfaceId: 0, colliderHandle: null };
      }
      return {
        hit: true,
        distance: t,
        point: { x: o.x + d.x * t, y: 0, z: o.z + d.z * t },
        normal: { x: 0, y: 1, z: 0 },
        surfaceId: 1,
        colliderHandle: 1,
      };
    },
    applyForceAtPoint: (f, p) => {
      sumF.x += f.x;
      sumF.y += f.y;
      sumF.z += f.z;
      const com = rotV(cfg.chassisSpec.centerOfMassOffset, q);
      const rx = p.x - (pos.x + com.x);
      const ry = p.y - (pos.y + com.y);
      const rz = p.z - (pos.z + com.z);
      sumT.x += ry * f.z - rz * f.y;
      sumT.y += rz * f.x - rx * f.z;
      sumT.z += rx * f.y - ry * f.x;
    },
    applyCentralForce: (f) => {
      sumF.x += f.x;
      sumF.y += f.y;
      sumF.z += f.z;
    },
    applyTorque: (t) => {
      sumT.x += t.x;
      sumT.y += t.y;
      sumT.z += t.z;
    },
    resetForces: () => {
      sumF = { x: 0, y: 0, z: 0 };
      sumT = { x: 0, y: 0, z: 0 };
    },
    dampRestingMotion: () => {
      lv.x *= 0.85;
      lv.z *= 0.85;
      av.x *= 0.9;
      av.y *= 0.7;
      av.z *= 0.9;
    },
  };

  function step(dt: number) {
    lv.x += (sumF.x / m) * dt;
    lv.y += (sumF.y / m - 9.81) * dt;
    lv.z += (sumF.z / m) * dt;
    const qi: Quat = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
    const tLocal = rotV(sumT, qi);
    const avLocal = rotV(av, qi);
    avLocal.x = (avLocal.x + (tLocal.x / I.x) * dt) * Math.max(0, 1 - 0.05 * dt);
    avLocal.y = (avLocal.y + (tLocal.y / I.y) * dt) * Math.max(0, 1 - 0.05 * dt);
    avLocal.z = (avLocal.z + (tLocal.z / I.z) * dt) * Math.max(0, 1 - 0.05 * dt);
    const avW = rotV(avLocal, q);
    av.x = avW.x;
    av.y = avW.y;
    av.z = avW.z;
    pos.x += lv.x * dt;
    pos.y += lv.y * dt;
    pos.z += lv.z * dt;
    const dq = qMul({ x: av.x * 0.5, y: av.y * 0.5, z: av.z * 0.5, w: 0 }, q);
    q.x += dq.x * dt;
    q.y += dq.y * dt;
    q.z += dq.z * dt;
    q.w += dq.w * dt;
    const n = Math.hypot(q.x, q.y, q.z, q.w);
    q.x /= n;
    q.y /= n;
    q.z /= n;
    q.w /= n;
  }

  return { adapter, pos, lv, av, step };
}

describe('Closed-loop 6-DOF highway handling & stability', () => {
  it('settles smoothly at idle with negligible vertical bounce', () => {
    const h = createRigidBodyHarness();
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < 120; i += 1) {
      dyn.update(FIXED_DT, { throttle: 0, brake: 0, steering: 0, handbrake: 0 }, h.adapter);
      h.step(FIXED_DT);
      if (i >= 30) {
        minY = Math.min(minY, h.pos.y);
        maxY = Math.max(maxY, h.pos.y);
      }
    }

    expect((maxY - minY) * 1000).toBeLessThan(10); // < 10 mm idle bounce
  });

  it('caps highway top speed smoothly inside the 120–130 km/h target range with zero bounce', () => {
    const h = createRigidBodyHarness();
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    let maxSpeedKmh = 0;
    let maxAbsVy = 0;

    for (let i = 0; i < 1500; i += 1) {
      const tel = dyn.update(FIXED_DT, { throttle: 1, brake: 0, steering: 0, handbrake: 0 }, h.adapter)!;
      h.step(FIXED_DT);
      maxSpeedKmh = Math.max(maxSpeedKmh, tel.speedKmh);
      if (i > 60) {
        maxAbsVy = Math.max(maxAbsVy, Math.abs(h.lv.y));
      }
    }

    expect(maxSpeedKmh).toBeGreaterThanOrEqual(118);
    expect(maxSpeedKmh).toBeLessThanOrEqual(130);
    expect(maxAbsVy).toBeLessThan(0.05);
  });

  it('stays calm, grounded, and quickly recovers yaw after full steering input at top highway speed', () => {
    const h = createRigidBodyHarness();
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);

    // Accelerate to highway top speed (~120–125 km/h).
    for (let i = 0; i < 960; i += 1) {
      dyn.update(FIXED_DT, { throttle: 1, brake: 0, steering: 0, handbrake: 0 }, h.adapter);
      h.step(FIXED_DT);
    }

    let maxWheelDeg = 0;
    let maxYawRateDegS = 0;
    let maxRollDeg = 0;
    let minGrounded = 4;

    // 0.5 s full right steering tap, then release for 1.5 s.
    for (let i = 0; i < 120; i += 1) {
      const steer = i < 30 ? 1 : 0;
      const tel = dyn.update(FIXED_DT, { throttle: 0.6, brake: 0, steering: steer, handbrake: 0 }, h.adapter)!;
      h.step(FIXED_DT);
      maxWheelDeg = Math.max(maxWheelDeg, Math.abs((tel.centerSteerAngleRad * 180) / Math.PI));
      maxYawRateDegS = Math.max(maxYawRateDegS, Math.abs((h.av.y * 180) / Math.PI));
      maxRollDeg = Math.max(maxRollDeg, Math.abs((tel.rollRad * 180) / Math.PI));
      minGrounded = Math.min(minGrounded, tel.groundedWheelCount);
    }

    const residualYawDegS = Math.abs((h.av.y * 180) / Math.PI);
    console.log(
      `[STABILITY] maxWheel=${maxWheelDeg.toFixed(2)}° maxYawRate=${maxYawRateDegS.toFixed(1)}°/s residualYaw=${residualYawDegS.toFixed(2)}°/s maxRoll=${maxRollDeg.toFixed(2)}° minGrnd=${minGrounded}`,
    );

    expect(maxWheelDeg).toBeGreaterThan(2.8); // Responsive highway wheel angle (no lockup!)
    expect(maxWheelDeg).toBeLessThanOrEqual(6.0);
    expect(maxYawRateDegS).toBeGreaterThan(10.0);
    expect(maxYawRateDegS).toBeLessThan(30.0);
    expect(residualYawDegS).toBeLessThan(1.0);
    expect(maxRollDeg).toBeLessThan(2.5);
    expect(minGrounded).toBe(4);
  });

  it('completes responsive lane changes without drifting at 70, 100, and 125 km/h', () => {
    for (const targetKmh of [70, 100, 125]) {
      const h = createRigidBodyHarness();
      const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
      for (let i = 0; i < 1400; i += 1) {
        const tel = dyn.update(FIXED_DT, { throttle: 1, brake: 0, steering: 0, handbrake: 0 }, h.adapter)!;
        h.step(FIXED_DT);
        if (tel.speedKmh >= targetKmh - 2) break;
      }

      const startX = h.pos.x;
      let maxSlipDeg = 0;
      let maxYawRateDegS = 0;
      let maxHeadingDeg = 0;
      // Hold right steer for 1.0 s (sustained turn / lane change), then release for 1.0 s.
      for (let i = 0; i < 120; i += 1) {
        const steer = i < 60 ? 1 : 0;
        const tel = dyn.update(FIXED_DT, { throttle: 0.4, brake: 0, steering: steer, handbrake: 0 }, h.adapter)!;
        h.step(FIXED_DT);
        const heading = tel.headingRad;
        const fwdX = -Math.sin(heading);
        const fwdZ = -Math.cos(heading);
        const rightX = Math.cos(heading);
        const rightZ = -Math.sin(heading);
        const vFwd = h.lv.x * fwdX + h.lv.z * fwdZ;
        const vLat = h.lv.x * rightX + h.lv.z * rightZ;
        const slipDeg = Math.abs((Math.atan2(vLat, Math.max(1, Math.abs(vFwd))) * 180) / Math.PI);
        maxSlipDeg = Math.max(maxSlipDeg, slipDeg);
        maxYawRateDegS = Math.max(maxYawRateDegS, Math.abs((h.av.y * 180) / Math.PI));
        maxHeadingDeg = Math.max(maxHeadingDeg, Math.abs((heading * 180) / Math.PI));
      }

      const lateralMovedM = Math.abs(h.pos.x - startX);
      console.log(
        `[LANE @${targetKmh}km/h] latMoved=${lateralMovedM.toFixed(1)}m hdg=${maxHeadingDeg.toFixed(1)}° maxSlip=${maxSlipDeg.toFixed(2)}° maxYawRate=${maxYawRateDegS.toFixed(1)}°/s`,
      );
      expect(lateralMovedM).toBeGreaterThan(5.0);
      expect(maxSlipDeg).toBeLessThan(8.5); // ESC keeps slide tightly controlled
    }
  });
});
