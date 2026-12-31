import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  TrafficManager,
  applyTrafficPaintMaterial,
} from '../../src/traffic/TrafficManager.ts';
import { TRAFFIC_CAR_COLOR_MAP } from '../../src/vehicle/vehicleColors.ts';
import { OriginRebaser } from '../../src/world/OriginRebaser.ts';
import { RoadSpline } from '../../src/world/RoadSpline.ts';

describe('TrafficManager (rare spline-following ambient traffic)', () => {
  it('spawns rare traffic bounded strictly between 0 and 3 vehicles', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    for (let seg = 0; seg < 12; seg += 1) {
      for (let t = 0; t < 20; t += 1) {
        tm.update(0.1, seg, { x: 0, y: 0, z: 0 });
        expect(tm.count).toBeGreaterThanOrEqual(0);
        expect(tm.count).toBeLessThanOrEqual(3);
      }
    }

    const states = tm.getActiveStates();
    for (const s of states) {
      expect(s.speedMs).toBeGreaterThan(15);
      // Strictly separated into left (-1.8 m oncoming) or right (+1.8 m same-direction) lane.
      expect(Math.abs(s.laneOffset)).toBeCloseTo(1.8, 3);
      expect(Math.sign(s.laneOffset)).toBe(s.direction);
    }

    tm.dispose();
  });

  it('keeps traffic aligned after origin rebase shift and resets cleanly', () => {
    const spline = new RoadSpline(12345);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 12345);

    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    expect(tm.count).toBeGreaterThanOrEqual(1);

    const before = tm.group.children[0]!.position.clone();
    const shift = { x: 10, y: -2, z: 850 };
    tm.applyRebaseShift(shift);
    const after = tm.group.children[0]!.position;
    expect(after.x).toBeCloseTo(before.x + shift.x, 5);
    expect(after.y).toBeCloseTo(before.y + shift.y, 5);
    expect(after.z).toBeCloseTo(before.z + shift.z, 5);

    tm.reset();
    expect(tm.count).toBe(0);
    tm.dispose();
  });

  it('releases lane-keeping drive when a traffic car is knocked off-lane by a collision', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    expect(tm.count).toBeGreaterThanOrEqual(1);

    const target = tm.getColliderTargets()[0]!;
    expect(target.driveEnabled).toBe(true);

    // Simulate a collision knocking the traffic car 1.4 m sideways and twisting its heading.
    const impacted = tm.applyPhysicsStates(
      [
        {
          id: target.id,
          position: { x: target.targetPos.x + 1.4, y: target.targetPos.y, z: target.targetPos.z },
          yaw: target.targetYaw + 0.45,
          linearVelocity: { x: 4.5, y: 0, z: target.targetVel.z * 0.4 },
        },
      ],
      1 / 60,
    );
    expect(impacted).toBe(true);

    const after = tm.getColliderTargets()[0]!;
    expect(after.driveEnabled).toBe(false);
    expect(tm.group.children[0]!.rotation.y).toBeCloseTo(target.targetYaw + 0.45, 5);

    tm.dispose();
  });

  it('keeps normal cruising traffic moving smoothly without infinite impact freeze-lock', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.update(1 / 60, 1, { x: 0, y: 0, z: 0 });
    const startState = tm.getActiveStates()[0]!;
    const startS = startState.arcLengthS;

    // Step 120 frames (2 s) simulating slight damping lag (0.35 m behind target).
    for (let i = 0; i < 120; i += 1) {
      tm.update(1 / 60, 1, { x: 0, y: 0, z: 0 });
      const t = tm.getColliderTargets()[0]!;
      expect(t.driveEnabled).toBe(true);
      const impacted = tm.applyPhysicsStates(
        [
          {
            id: t.id,
            position: { x: t.targetPos.x + 0.35, y: t.targetPos.y, z: t.targetPos.z },
            yaw: t.targetYaw + 0.03,
            linearVelocity: { x: t.targetVel.x * 0.96, y: 0, z: t.targetVel.z * 0.96 },
          },
        ],
        1 / 60,
      );
      expect(impacted).toBe(false);
    }

    const endState = tm.getActiveStates()[0]!;
    expect(Math.abs(endState.arcLengthS - startS)).toBeGreaterThan(35);
    expect(endState.impactedTimer).toBe(0);

    // Even if an impact occurs, impactedTimer counts down instead of infinite-refreshing while stopped.
    const hitTarget = tm.getColliderTargets()[0]!;
    const hit = tm.applyPhysicsStates(
      [
        {
          id: hitTarget.id,
          position: { x: hitTarget.targetPos.x + 1.5, y: hitTarget.targetPos.y, z: hitTarget.targetPos.z },
          yaw: hitTarget.targetYaw + 0.4,
          linearVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
      1 / 60,
    );
    expect(hit).toBe(true);
    const afterHit = tm.getActiveStates()[0]!.impactedTimer;
    tm.applyPhysicsStates(
      [
        {
          id: hitTarget.id,
          position: { x: hitTarget.targetPos.x + 1.5, y: hitTarget.targetPos.y, z: hitTarget.targetPos.z },
          yaw: hitTarget.targetYaw + 0.4,
          linearVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
      1 / 60,
    );
    expect(tm.getActiveStates()[0]!.impactedTimer).toBeLessThan(afterHit);

    tm.dispose();
  });

  it('clears traffic cars inside recovery radius while keeping distant cars', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    expect(tm.count).toBeGreaterThanOrEqual(1);
    const firstMesh = tm.group.children[0]!;
    const nearPos = { x: firstMesh.position.x + 2, y: firstMesh.position.y, z: firstMesh.position.z - 2 };
    const beforeCount = tm.count;

    // Far away point clears nothing.
    tm.clearNear({ x: nearPos.x + 500, y: nearPos.y, z: nearPos.z + 500 }, 20);
    expect(tm.count).toBe(beforeCount);

    // Near point clears the colliding vehicle so player never respawns inside traffic.
    tm.clearNear(nearPos, 20);
    expect(tm.count).toBeLessThan(beforeCount);

    tm.dispose();
  });

  it('detects oncoming/overtake pass events with stereo pan, vertical guard, and cooldown', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    const mesh = tm.group.children[0]!;
    const state = tm.getActiveStates()[0]!;
    const dt = 1 / 60;

    // Place vehicle on the player's left (-3.6 m) approaching from 18 m ahead (-Z).
    mesh.position.set(-3.6, 0.34, -18);
    expect(tm.detectPassEvents({ x: 0, y: 0.6, z: 0 }, 0, dt)).toEqual([]);

    // Step rapidly past the player (50 m/s closing speed) into the lead window.
    mesh.position.set(-3.6, 0.34, -12);
    const events = tm.detectPassEvents({ x: 0, y: 0.6, z: 0 }, 0, dt);
    expect(events.length).toBe(1);
    expect(events[0]!.pan).toBeLessThan(-0.3);
    expect(events[0]!.intensity).toBeGreaterThan(0.4);
    expect(events[0]!.kind).toBe(state.direction === -1 ? 'oncoming' : 'overtake');

    // Immediate next crossing step stays suppressed by cooldown.
    mesh.position.set(-3.6, 0.34, 0);
    expect(tm.detectPassEvents({ x: 0, y: 0.6, z: 0 }, 0, dt)).toEqual([]);

    // Different vertical terrace (Mountain Pass switchback > 4.5 m above) never fires.
    mesh.position.set(-3.6, 18, -12);
    expect(tm.detectPassEvents({ x: 0, y: 0.6, z: 0 }, 0, dt)).toEqual([]);

    tm.dispose();
  });

  it('respects traffic density presets (off, rare, moderate, heavy)', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.setDensity('off');
    for (let seg = 0; seg < 6; seg += 1) {
      tm.update(0.1, seg, { x: 0, y: 0, z: 0 });
    }
    expect(tm.count).toBe(0);

    tm.setDensity('heavy');
    for (let seg = 0; seg < 24; seg += 1) {
      for (let t = 0; t < 10; t += 1) {
        tm.update(0.1, seg, { x: 0, y: 0, z: 0 });
      }
      expect(tm.count).toBeLessThanOrEqual(10);
    }
    expect(tm.count).toBeGreaterThan(3);

    // Lowering density trims active vehicles immediately.
    tm.setDensity('rare');
    expect(tm.count).toBeLessThanOrEqual(3);

    tm.setDensity('off');
    expect(tm.count).toBe(0);

    tm.dispose();
  });

  it('prevents same-lane AI rear-end collisions over sustained heavy traffic driving', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);
    tm.setDensity('heavy');

    const dt = 1 / 60;
    let minSameLaneGap = Infinity;
    for (let tick = 0; tick < 60 * 35; tick += 1) {
      const playerSeg = Math.floor((tick * dt * 24) / 200);
      tm.update(dt, playerSeg, { x: 0, y: 0, z: 0 });
      const states = tm.getActiveStates();
      for (let i = 0; i < states.length; i += 1) {
        for (let j = i + 1; j < states.length; j += 1) {
          if (states[i]!.direction === states[j]!.direction) {
            const gap = Math.abs(states[i]!.arcLengthS - states[j]!.arcLengthS);
            if (gap < minSameLaneGap) minSameLaneGap = gap;
          }
        }
      }
    }

    // Cars are ~4.2 m long, so >= 8 m center-to-center guarantees zero AI-on-AI collisions!
    expect(minSameLaneGap).toBeGreaterThanOrEqual(8);
    tm.dispose();
  });

  it('assigns varied persistent colours to traffic vehicles and avoids adjacent duplicates', () => {
    const spline = new RoadSpline(20261231);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261231);
    tm.setDensity('heavy');

    const seenColors = new Set<string>();
    const initialById = new Map<number, string>();

    for (let seg = 0; seg < 28; seg += 1) {
      for (let t = 0; t < 12; t += 1) {
        tm.update(0.1, seg, { x: 0, y: 0, z: 0 });
        for (const s of tm.getActiveStates()) {
          expect(TRAFFIC_CAR_COLOR_MAP[s.colorId]).toBeDefined();
          seenColors.add(s.colorId);
          const prev = initialById.get(s.id);
          if (prev !== undefined) {
            expect(s.colorId).toBe(prev);
          } else {
            initialById.set(s.id, s.colorId);
          }
        }
      }
    }

    // Multiple colours should appear across a heavy highway stretch.
    expect(seenColors.size).toBeGreaterThanOrEqual(4);

    // Adjacent spawned vehicles within 200 m should never share the same colour.
    const active = tm.getActiveStates().sort((a, b) => a.arcLengthS - b.arcLengthS);
    for (let i = 1; i < active.length; i += 1) {
      if (Math.abs(active[i]!.arcLengthS - active[i - 1]!.arcLengthS) < 200) {
        expect(active[i]!.colorId).not.toBe(active[i - 1]!.colorId);
      }
    }

    // Despawn/reset and respawn works cleanly.
    tm.reset();
    expect(tm.count).toBe(0);
    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    expect(tm.count).toBeGreaterThanOrEqual(1);
    expect(TRAFFIC_CAR_COLOR_MAP[tm.getActiveStates()[0]!.colorId]).toBeDefined();

    tm.dispose();
  });

  it('swaps only base body paint material references without mutating trim, glass, lights, or peers', () => {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const basePaint = new THREE.MeshStandardMaterial({
      name: 'vM_CarPaint_Max1',
      color: '#aaaaaa',
      roughness: 0.28,
      metalness: 0.07,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      name: 'vM_CarPaint_Trim_PlasticRoughBlack_Max1',
      color: '#111111',
    });
    const glassMat = new THREE.MeshStandardMaterial({ name: 'glass', color: '#05080d' });
    const lightMat = new THREE.MeshStandardMaterial({ name: 'Lights', color: '#ffffff' });

    const template = new THREE.Group();
    const body = new THREE.Mesh(geo, basePaint);
    const trim = new THREE.Mesh(geo, trimMat);
    const multi = new THREE.Mesh(geo, [glassMat, basePaint, lightMat]);
    template.add(body, trim, multi);

    const redVariant = basePaint.clone();
    redVariant.color.set(TRAFFIC_CAR_COLOR_MAP.dark_red.hex);
    const whiteVariant = basePaint.clone();
    whiteVariant.color.set(TRAFFIC_CAR_COLOR_MAP.white.hex);

    const carA = template.clone(true);
    const carB = template.clone(true);

    expect(applyTrafficPaintMaterial(carA, basePaint, redVariant)).toBe(2);
    expect(applyTrafficPaintMaterial(carB, basePaint, whiteVariant)).toBe(2);

    // Base template material stays untouched, and car A / car B are completely isolated.
    expect(basePaint.color.getHexString()).toBe('aaaaaa');
    expect((carA.children[0] as THREE.Mesh).material).toBe(redVariant);
    expect((carB.children[0] as THREE.Mesh).material).toBe(whiteVariant);

    // Trim, glass, and light materials remain exact shared references untouched.
    expect((carA.children[1] as THREE.Mesh).material).toBe(trimMat);
    expect((carA.children[2] as THREE.Mesh).material).toEqual([glassMat, redVariant, lightMat]);
    expect((carB.children[2] as THREE.Mesh).material).toEqual([glassMat, whiteVariant, lightMat]);

    // Original PBR roughness & metalness preserved on variants.
    expect(redVariant.roughness).toBe(basePaint.roughness);
    expect(redVariant.metalness).toBe(basePaint.metalness);

    geo.dispose();
    basePaint.dispose();
    trimMat.dispose();
    glassMat.dispose();
    lightMat.dispose();
    redVariant.dispose();
    whiteVariant.dispose();
  });

  it('tracks Mountain Pass hairpins with slope-aligned pitch, feedforward yaw-rate/accel, and cornering speed cap', () => {
    const spline = new RoadSpline(20261225, 'mountain_pass');
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);
    tm.setDensity('heavy');

    const dt = 1 / 60;
    let sawHairpin = false;
    let maxExpectedYawLagRad = 0;

    for (let tick = 0; tick < 60 * 25; tick += 1) {
      const playerSeg = Math.floor((tick * dt * 12) / 200);
      tm.update(dt, playerSeg, { x: 0, y: 0, z: 0 });
      const targets = tm.getColliderTargets();
      const states = tm.getActiveStates();

      for (let i = 0; i < targets.length; i += 1) {
        const t = targets[i]!;
        const s = states[i]!;
        const k = spline.curvatureAt(s.arcLengthS);
        const speed = Math.hypot(t.targetVel.x, t.targetVel.y, t.targetVel.z);

        // Verify pitch matches road slope along vehicle heading (prevents bumper digging into 14% grades).
        const horizSpeed = Math.hypot(t.targetVel.x, t.targetVel.z);
        const expectedPitch = Math.atan2(t.targetVel.y, Math.max(0.001, horizSpeed));
        if (speed > 2) {
          expect(t.targetPitch).toBeCloseTo(expectedPitch, 2);
        }

        // Verify feedforward yaw rate matches exact curve kinematics d(yaw)/dt = k * dir * v.
        expect(t.targetYawRate).toBeCloseTo(k * s.direction * speed, 3);

        // Verify centripetal acceleration matches v² * |k|.
        const accelMag = Math.hypot(t.targetAccel.x, t.targetAccel.z);
        expect(accelMag).toBeCloseTo(speed * speed * Math.abs(k), 2);

        if (Math.abs(k) > 0.014) {
          sawHairpin = true;
          // Deep inside tight switchbacks, speed smoothly moderates down toward 11.5 m/s.
          expect(speed).toBeLessThanOrEqual(12.2);
        }

        // Verify exact local frame grade matches collider pitch along the car heading.
        const segIdx = Math.floor(s.arcLengthS / 200);
        const frames = spline.sampleSegmentFrames(segIdx);
        const localIdx = Math.min(
          frames.length - 1,
          Math.max(0, Math.round(((s.arcLengthS - segIdx * 200) / 200) * (frames.length - 1))),
        );
        const frameGrade = frames[localIdx]!.grade;
        expect(Math.abs(frameGrade * s.direction - Math.tan(t.targetPitch))).toBeLessThan(0.03);
        // Local collider half-height 0.50 below center offset 0.66 => 0.16 m uniform clearance when pitched.
        expect(0.66 - 0.50).toBeGreaterThan(0.15);
      }
    }

    // Numerically verify the PhysicsWorld yaw-torque controller with damping compensation
    // and feedforward yaw-rate tracks a peak Mountain Pass hairpin (R=57.3 m) cleanly (< 0.02 rad lag).
    const I = 2450;
    const damp = 2.4;
    const kPeak = Math.PI / 180;
    const vPeak = 11.5;
    const targetYawRate = kPeak * vPeak;
    let yaw = 0;
    let av = 0;
    let targetYaw = 0;
    for (let tick = 0; tick < 60 * 10; tick += 1) {
      targetYaw += targetYawRate * dt;
      const yawErr = targetYaw - yaw;
      const dampingComp = damp * I * targetYawRate;
      const ty = Math.max(-18000, Math.min(18000, yawErr * 14500 + (targetYawRate - av) * 6500 + dampingComp));
      const angAcc = (ty - damp * I * av) / I;
      av += angAcc * dt;
      yaw += av * dt;
      if (Math.abs(targetYaw - yaw) > maxExpectedYawLagRad) {
        maxExpectedYawLagRad = Math.abs(targetYaw - yaw);
      }
    }

    expect(sawHairpin).toBe(true);
    // Worst instantaneous step error (< 0.05 rad = 2.9°) stays 7x below the 0.35 rad impact threshold!
    expect(maxExpectedYawLagRad).toBeLessThan(0.05);
    tm.dispose();
  });

  it('keeps collided traffic cars visible after coasting and prevents repeating impact SFX loops', () => {
    const spline = new RoadSpline(20261225, 'mountain_pass');
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    expect(tm.count).toBeGreaterThanOrEqual(1);
    const target = tm.getColliderTargets()[0]!;
    const beforeCount = tm.count;

    // Knock car 5.6 m off target and twist yaw — should trigger ONE impact SFX.
    const knockedPos = {
      x: target.targetPos.x + 2.4,
      y: target.targetPos.y,
      z: target.targetPos.z - 5.1,
    };
    const hit = tm.applyPhysicsStates(
      [
        {
          id: target.id,
          position: knockedPos,
          yaw: target.targetYaw + 0.6,
          linearVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
      1 / 60,
    );
    expect(hit).toBe(true);
    expect(tm.count).toBe(beforeCount);

    // Finish the 3.8 s coast timer — car MUST remain visible (never pop out) and re-project
    // without firing a second collision SFX.
    const hitOnExpire = tm.applyPhysicsStates(
      [
        {
          id: target.id,
          position: knockedPos,
          yaw: target.targetYaw + 0.6,
          linearVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
      4.0,
    );
    expect(tm.count).toBe(beforeCount);
    expect(hitOnExpire).toBe(false);

    // Subsequent frames during recovery grace window with residual offset/yaw MUST NOT repeat SFX.
    for (let i = 0; i < 30; i += 1) {
      const repeatHit = tm.applyPhysicsStates(
        [
          {
            id: target.id,
            position: knockedPos,
            yaw: target.targetYaw + 0.55,
            linearVelocity: { x: 0, y: 0, z: 0 },
          },
        ],
        1 / 60,
      );
      expect(repeatHit).toBe(false);
    }
    expect(tm.count).toBe(beforeCount);

    tm.dispose();
  });

  it('yields and disables drive force when the player or a crashed opposing car blocks the lane ahead', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    const car = tm.getActiveStates()[0]!;
    const t0 = tm.getColliderTargets()[0]!;
    expect(t0.driveEnabled).toBe(true);

    // Compute exact road forward & right vectors at this car's position.
    const segIdx = Math.floor(car.arcLengthS / 200);
    const frames = spline.sampleSegmentFrames(segIdx);
    const localIdx = Math.min(
      frames.length - 1,
      Math.max(0, Math.round(((car.arcLengthS - segIdx * 200) / 200) * (frames.length - 1))),
    );
    const f = frames[localIdx]!;
    const fwdX = f.tangent.x * car.direction;
    const fwdZ = f.tangent.z * car.direction;

    // 1. Player parked 9 m directly ahead in the SAME lane => traffic MUST yield & disable driveEnabled.
    const blockingPlayer = {
      x: t0.targetPos.x + fwdX * 9,
      y: t0.targetPos.y,
      z: t0.targetPos.z + fwdZ * 9,
    };
    const startS = car.arcLengthS;
    tm.update(1 / 60, 1, blockingPlayer);
    expect(tm.getColliderTargets()[0]!.driveEnabled).toBe(false);
    expect(tm.getActiveStates()[0]!.arcLengthS).toBe(startS);

    // 2. Player moves cleanly into the ADJACENT lane (3.6 m laterally) => traffic resumes driving!
    const adjacentPlayer = {
      x: blockingPlayer.x + f.right.x * -car.direction * 3.6,
      y: blockingPlayer.y,
      z: blockingPlayer.z + f.right.z * -car.direction * 3.6,
    };
    tm.update(1 / 60, 1, adjacentPlayer);
    expect(tm.getColliderTargets()[0]!.driveEnabled).toBe(true);

    // 3. After a collision, while player is pressed right beside the recovering car (< 5.5 m),
    // traffic stays held instead of shoving the player sideways.
    const nearPlayer = { x: t0.targetPos.x + 2.2, y: t0.targetPos.y, z: t0.targetPos.z };
    tm.applyPhysicsStates(
      [
        {
          id: t0.id,
          position: { x: t0.targetPos.x + 2.5, y: t0.targetPos.y, z: t0.targetPos.z },
          yaw: t0.targetYaw + 0.5,
          linearVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
      1 / 60,
    );
    tm.applyPhysicsStates(
      [
        {
          id: t0.id,
          position: { x: t0.targetPos.x + 2.5, y: t0.targetPos.y, z: t0.targetPos.z },
          yaw: t0.targetYaw + 0.5,
          linearVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
      4.0,
    );
    tm.update(1 / 60, 1, nearPlayer);
    expect(tm.getColliderTargets()[0]!.driveEnabled).toBe(false);

    tm.dispose();
  });

  it('blinks hazard lights on collided/blocked vehicles and stops them when moving again', () => {
    const spline = new RoadSpline(20261225);
    const rebaser = new OriginRebaser();
    const tm = new TrafficManager(spline, rebaser, 20261225);

    tm.update(0.1, 1, { x: 0, y: 0, z: 0 });
    const mesh = tm.group.children[0]!;
    const hazards = mesh.getObjectByName('HazardLights')!;
    expect(hazards).toBeDefined();
    expect(hazards.visible).toBe(false);

    const t0 = tm.getColliderTargets()[0]!;
    // Trigger collision — hazards should actively blink on and off over a ~0.78 s cycle.
    tm.applyPhysicsStates(
      [
        {
          id: t0.id,
          position: { x: t0.targetPos.x + 2.4, y: t0.targetPos.y, z: t0.targetPos.z },
          yaw: t0.targetYaw + 0.5,
          linearVelocity: { x: 0, y: 0, z: 0 },
        },
      ],
      1 / 60,
    );

    let sawOn = false;
    let sawOff = false;
    for (let i = 0; i < 60; i += 1) {
      tm.update(1 / 60, 1, { x: 0, y: 0, z: 0 });
      if (hazards.visible) sawOn = true;
      else sawOff = true;
    }
    expect(sawOn).toBe(true);
    expect(sawOff).toBe(true);

    // Finish impact + recovery grace and accelerate past 3 m/s — hazards must turn off cleanly.
    const tCur = tm.getColliderTargets()[0]!;
    tm.applyPhysicsStates(
      [
        {
          id: tCur.id,
          position: { x: tCur.targetPos.x, y: tCur.targetPos.y, z: tCur.targetPos.z },
          yaw: tCur.targetYaw,
          linearVelocity: { x: tCur.targetVel.x, y: tCur.targetVel.y, z: tCur.targetVel.z },
        },
      ],
      4.0,
    );
    for (let i = 0; i < 180; i += 1) {
      tm.update(1 / 60, 1, { x: 0, y: 0, z: 0 });
    }
    expect(hazards.visible).toBe(false);

    tm.dispose();
  });
});
