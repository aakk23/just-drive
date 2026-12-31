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

    // Cars are ~4.2 m long, so >= 12 m center-to-center guarantees zero AI-on-AI collisions!
    expect(minSameLaneGap).toBeGreaterThanOrEqual(12);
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
});
