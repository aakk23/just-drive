import { describe, expect, it } from 'vitest';
import type { ChassisState, Vec3, VehiclePhysicsAdapter, WheelContact } from '../../src/physics/types.ts';
import { DEFAULT_VEHICLE_CONFIG } from '../../src/vehicle/VehicleConfig.ts';
import { VehicleDynamics } from '../../src/vehicle/VehicleDynamics.ts';

function createMockAdapter(
  overrides: Partial<ChassisState> = {},
  groundDistance = 0.61,
) {
  const forces: Array<{ force: Vec3; point: Vec3 }> = [];
  const centralForces: Vec3[] = [];
  let resetCalled = 0;
  let dampedCalled = 0;

  const state: ChassisState = {
    position: { x: 0, y: 0.61, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    linearVelocity: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    ...overrides,
  };

  const adapter: VehiclePhysicsAdapter = {
    getChassisState: () => state,
    castWheelRay: (origin: Vec3, _direction: Vec3, _maxDistance: number): WheelContact => ({
      hit: true,
      distance: groundDistance,
      point: { x: origin.x, y: origin.y - groundDistance, z: origin.z },
      normal: { x: 0, y: 1, z: 0 },
      surfaceId: 1,
      colliderHandle: 1,
    }),
    applyForceAtPoint: (force, point) => {
      forces.push({ force, point });
    },
    applyCentralForce: (force) => {
      centralForces.push(force);
    },
    applyTorque: () => {},
    resetForces: () => {
      resetCalled += 1;
    },
    dampRestingMotion: () => {
      dampedCalled += 1;
    },
  };

  return { adapter, state, forces, centralForces, getResetCount: () => resetCalled, getDampCount: () => dampedCalled };
}

describe('VehicleDynamics (pure TS adapter-isolated simulation)', () => {
  it('tapers maximum steering angle smoothly as highway speed rises', () => {
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    const low = dyn.computeSpeedSensitiveMaxSteerRad(0);
    const city = dyn.computeSpeedSensitiveMaxSteerRad(14); // ~50 km/h
    const highway = dyn.computeSpeedSensitiveMaxSteerRad(30); // ~108 km/h
    const fast = dyn.computeSpeedSensitiveMaxSteerRad(42); // ~151 km/h

    expect(low).toBeCloseTo(DEFAULT_VEHICLE_CONFIG.maxSteerAngleRad, 4);
    expect(city).toBeLessThan(low);
    expect(highway).toBeLessThan(city);
    expect(fast).toBeLessThan(highway);
    // Responsive highway steering floor (never locks up above 50 km/h!).
    expect((city * 180) / Math.PI).toBeGreaterThan(8.0);
    expect((highway * 180) / Math.PI).toBeGreaterThan(3.5);
    expect((fast * 180) / Math.PI).toBeGreaterThan(2.8);
  });

  it('computes Ackermann angles with tighter inside wheel angle', () => {
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    // Turning left (+Y positive yaw)
    const leftTurn = dyn.computeAckermannAngles(0.35);
    expect(leftTurn.left).toBeGreaterThan(leftTurn.right);
    expect(leftTurn.left).toBeGreaterThan(0);
    expect(leftTurn.right).toBeGreaterThan(0);

    // Turning right (+Y negative yaw)
    const rightTurn = dyn.computeAckermannAngles(-0.35);
    expect(Math.abs(rightTurn.right)).toBeGreaterThan(Math.abs(rightTurn.left));
    expect(rightTurn.left).toBeLessThan(0);
    expect(rightTurn.right).toBeLessThan(0);
  });

  it('produces upward suspension support matching 4-wheel static ride height and resets forces each tick', () => {
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    // groundDistance = 0.61 vs maxRay = 0.75 -> compression = 0.14 m
    const mock = createMockAdapter({}, 0.61);
    const tel = dyn.update(1 / 60, { throttle: 0, brake: 0, steering: 0, handbrake: 0 }, mock.adapter);

    expect(tel).not.toBeNull();
    expect(mock.getResetCount()).toBe(1);
    expect(tel!.groundedWheelCount).toBe(4);
    expect(mock.getDampCount()).toBe(1); // Idle parked car invokes resting damper

    const totalUpForce = mock.forces.reduce((acc, f) => acc + f.force.y, 0);
    expect(totalUpForce).toBeGreaterThan(10_000);
    expect(Number.isFinite(totalUpForce)).toBe(true);
  });

  it('applies forward (-Z) drive force only on rear wheels (RWD) and aerodynamic drag at speed', () => {
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    const mock = createMockAdapter({ linearVelocity: { x: 0, y: 0, z: -20 } }, 0.61);

    const tel = dyn.update(1 / 60, { throttle: 1, brake: 0, steering: 0, handbrake: 0 }, mock.adapter);
    expect(tel).not.toBeNull();

    // Along wForward (-Z), driven rear wheels (RL=2, RR=3) produce positive drive force.
    expect(tel!.wheels[2].longitudinalForceN).toBeGreaterThan(500);
    expect(tel!.wheels[3].longitudinalForceN).toBeGreaterThan(500);
    // Front wheels (FL=0, FR=1) are non-driven: only rolling resistance opposing motion.
    expect(tel!.wheels[0].longitudinalForceN).toBeCloseTo(
      -DEFAULT_VEHICLE_CONFIG.rollingResistanceCoeff * tel!.wheels[0].normalLoadN,
      2,
    );
    expect(tel!.wheels[1].longitudinalForceN).toBeCloseTo(
      -DEFAULT_VEHICLE_CONFIG.rollingResistanceCoeff * tel!.wheels[1].normalLoadN,
      2,
    );

    // Total world force applied on rear tires points forward along -Z.
    const totalWorldZ = mock.forces.reduce((acc, f) => acc + f.force.z, 0);
    expect(totalWorldZ).toBeLessThan(-1000);

    // Aerodynamic drag opposes -Z motion -> positive Z central force.
    expect(mock.centralForces.length).toBe(1);
    expect(mock.centralForces[0]!.z).toBeGreaterThan(100);
  });

  it('applies positive-Z braking force opposing forward (-Z) motion without NaNs', () => {
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    const mock = createMockAdapter({ linearVelocity: { x: 0, y: 0, z: -25 } }, 0.61);

    const tel = dyn.update(1 / 60, { throttle: 0, brake: 1, steering: 0, handbrake: 0 }, mock.adapter);
    expect(tel).not.toBeNull();
    // Braking opposes forward (-Z) motion, so forward-axis force is negative along wForward (-Z) => decelerating.
    expect(tel!.wheels[0].longitudinalForceN).toBeLessThan(-1000);
    expect(tel!.wheels[1].longitudinalForceN).toBeLessThan(-1000);
    expect(tel!.wheels[0].longitudinalForceN).toBeLessThan(tel!.wheels[2].longitudinalForceN); // 62/38 front bias
    for (const w of tel!.wheels) {
      expect(Number.isFinite(w.lateralForceN)).toBe(true);
      expect(Number.isFinite(w.longitudinalForceN)).toBe(true);
    }
  });

  it('smoothly returns steering toward center faster than turn-in', () => {
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    const mock = createMockAdapter({ linearVelocity: { x: 0, y: 0, z: -15 } }, 0.61);

    // Turn right (+1) for 10 ticks
    let tel = null;
    for (let i = 0; i < 10; i += 1) {
      tel = dyn.update(1 / 60, { throttle: 0.4, brake: 0, steering: 1, handbrake: 0 }, mock.adapter);
    }
    const turnedAmount = tel!.steerNormalized;
    expect(turnedAmount).toBeGreaterThan(0.3);

    // Release steering for 10 ticks -> should return further than turnedAmount grew
    for (let i = 0; i < 10; i += 1) {
      tel = dyn.update(1 / 60, { throttle: 0.4, brake: 0, steering: 0, handbrake: 0 }, mock.adapter);
    }
    expect(Math.abs(tel!.steerNormalized)).toBeLessThan(turnedAmount * 0.25);
  });

  it('transitions into reverse smoothly when stopped and holding brake', () => {
    const dyn = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    const mock = createMockAdapter({ linearVelocity: { x: 0, y: 0, z: 0 } }, 0.61);

    const tel = dyn.update(1 / 60, { throttle: 0, brake: 1, steering: 0, handbrake: 0 }, mock.adapter);
    expect(tel!.isReversing).toBe(true);
    expect(tel!.gear).toBe(-1);
    // Driven rear wheels push backward (+Z, i.e., negative along local -Z forward).
    expect(tel!.wheels[2].longitudinalForceN).toBeLessThan(-500);
    expect(tel!.wheels[3].longitudinalForceN).toBeLessThan(-500);
  });

  it('boost lifts top-speed drive force, drains charge, locks out at empty, and recharges', () => {
    const dynNormal = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    const dynBoost = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
    // At 125 km/h (34.72 m/s), normal drive force tapers to zero while boost keeps pulling hard!
    const mock = createMockAdapter({ linearVelocity: { x: 0, y: 0, z: -34.7 } }, 0.61);

    const normalTel = dynNormal.update(
      1 / 60,
      { throttle: 1, brake: 0, steering: 0, handbrake: 0, boost: 0 },
      mock.adapter,
    )!;
    const boostTel = dynBoost.update(
      1 / 60,
      { throttle: 1, brake: 0, steering: 0, handbrake: 0, boost: 1 },
      mock.adapter,
    )!;

    expect(boostTel.boostActive).toBe(true);
    expect(boostTel.boostCharge).toBeLessThan(1);
    expect(boostTel.wheels[2].longitudinalForceN).toBeGreaterThan(
      normalTel.wheels[2].longitudinalForceN + 1500,
    );

    // Drain completely -> enters lockout and stops boosting.
    let tel = boostTel;
    for (let i = 0; i < 240; i += 1) {
      tel = dynBoost.update(
        1 / 60,
        { throttle: 1, brake: 0, steering: 0, handbrake: 0, boost: 1 },
        mock.adapter,
      )!;
    }
    expect(tel.boostCharge).toBe(0);
    expect(tel.boostActive).toBe(false);

    // Release boost -> waits delay then recharges above resume threshold.
    for (let i = 0; i < 160; i += 1) {
      tel = dynBoost.update(
        1 / 60,
        { throttle: 1, brake: 0, steering: 0, handbrake: 0, boost: 0 },
        mock.adapter,
      )!;
    }
    expect(tel.boostCharge).toBeGreaterThan(DEFAULT_VEHICLE_CONFIG.boostMinResumeCharge);
    const resumed = dynBoost.update(
      1 / 60,
      { throttle: 1, brake: 0, steering: 0, handbrake: 0, boost: 1 },
      mock.adapter,
    )!;
    expect(resumed.boostActive).toBe(true);
  });
});
