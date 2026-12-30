import { describe, expect, it } from 'vitest';
import { ObjectPool } from '../../src/world/ObjectPool.ts';
import { OriginRebaser } from '../../src/world/OriginRebaser.ts';
import { buildRoadSegmentData } from '../../src/world/RoadGenerator.ts';
import { RoadSpline } from '../../src/world/RoadSpline.ts';
import {
  ROAD_WIDTH_M,
  SEGMENT_LENGTH_M,
  SHOULDER_WIDTH_M,
  TERRAIN_FLANK_WIDTH_M,
} from '../../src/world/types.ts';

describe('RoadSpline (endless deterministic C1/C2 highway)', () => {
  it('generates identical geometry from the same seed', () => {
    const a = new RoadSpline(123456);
    const b = new RoadSpline(123456);
    const fa = a.sampleSegmentFrames(4);
    const fb = b.sampleSegmentFrames(4);

    expect(fa.length).toBe(fb.length);
    for (let i = 0; i < fa.length; i += 1) {
      expect(fa[i]!.position.x).toBeCloseTo(fb[i]!.position.x, 10);
      expect(fa[i]!.position.y).toBeCloseTo(fb[i]!.position.y, 10);
      expect(fa[i]!.position.z).toBeCloseTo(fb[i]!.position.z, 10);
      expect(fa[i]!.yaw).toBeCloseTo(fb[i]!.yaw, 10);
    }
  });

  it('maintains seamless position, tangent, curvature, and grade continuity across 25 segments (5 km)', () => {
    const spline = new RoadSpline(20261225);
    let prevEnd = spline.sampleSegmentFrames(0).at(-1)!;

    for (let seg = 1; seg <= 25; seg += 1) {
      const frames = spline.sampleSegmentFrames(seg);
      const start = frames[0]!;

      const posGap = Math.hypot(
        start.position.x - prevEnd.position.x,
        start.position.y - prevEnd.position.y,
        start.position.z - prevEnd.position.z,
      );
      expect(posGap).toBeLessThan(1e-9);

      const dotTangent =
        start.tangent.x * prevEnd.tangent.x +
        start.tangent.y * prevEnd.tangent.y +
        start.tangent.z * prevEnd.tangent.z;
      expect(dotTangent).toBeGreaterThan(0.999999999);

      expect(Math.abs(start.curvature - prevEnd.curvature)).toBeLessThan(1e-9);
      expect(Math.abs(start.grade - prevEnd.grade)).toBeLessThan(1e-9);

      // Verify curvature stays bounded within comfortable highway radius (R >= 300 m).
      for (const f of frames) {
        expect(Math.abs(f.curvature)).toBeLessThanOrEqual(1 / 300 + 1e-6);
        expect(Math.abs(f.grade)).toBeLessThanOrEqual(0.025 + 1e-6);
      }

      prevEnd = frames.at(-1)!;
    }
    expect(prevEnd.s).toBeCloseTo(26 * SEGMENT_LENGTH_M, 6);
  });

  it('produces different layouts for different world seeds', () => {
    const a = new RoadSpline(101).sampleSegmentFrames(5).at(-1)!;
    const b = new RoadSpline(202).sampleSegmentFrames(5).at(-1)!;
    const dist = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
    expect(dist).toBeGreaterThan(50);
  });

  it('aligns frameToSpawnPoint forward (-Z) vector with road tangent on curves and slopes', () => {
    const spline = new RoadSpline(20261225);
    const frames = spline.sampleSegmentFrames(3);
    const testFrames = [frames[0]!, frames[25]!, frames[55]!, frames[80]!];
    for (const f of testFrames) {
      const sp = spline.frameToSpawnPoint(f, 1.8);
      const q = sp.rotation;
      // Rotate local forward (0, 0, -1) by unit quaternion q.
      const fx = -2 * (q.x * q.z + q.w * q.y);
      const fy = -2 * (q.y * q.z - q.w * q.x);
      const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
      const dot = fx * f.tangent.x + fy * f.tangent.y + fz * f.tangent.z;
      expect(dot).toBeGreaterThan(0.99999);
    }
  });
});

describe('ObjectPool', () => {
  it('reuses released items without unbounded creation', () => {
    let created = 0;
    const pool = new ObjectPool(() => ({ id: ++created }));
    const items = Array.from({ length: 8 }, () => pool.acquire());
    expect(pool.totalCreated).toBe(8);

    pool.release(items.pop()!);
    pool.release(items.pop()!);
    expect(pool.pooledCount).toBe(2);

    const reusedA = pool.acquire();
    const reusedB = pool.acquire();
    expect(pool.totalCreated).toBe(8);
    expect([reusedA.id, reusedB.id].sort()).toEqual([7, 8]);
  });
});

describe('OriginRebaser', () => {
  it('triggers shift cleanly past threshold and preserves relative coordinates', () => {
    const rebaser = new OriginRebaser(800, 180);
    expect(rebaser.checkAndComputeShift({ x: 100, y: 2, z: -600 })).toBeNull();
    expect(rebaser.count).toBe(0);

    const player = { x: 250, y: 12, z: -850 };
    const roadPoint = { x: 255, y: 12, z: -920 };
    const shift = rebaser.checkAndComputeShift(player);
    expect(shift).not.toBeNull();
    expect(rebaser.count).toBe(1);

    const newPlayer = { x: player.x + shift!.x, y: player.y + shift!.y, z: player.z + shift!.z };
    const newRoad = { x: roadPoint.x + shift!.x, y: roadPoint.y + shift!.y, z: roadPoint.z + shift!.z };
    expect(newPlayer.x).toBeCloseTo(0, 9);
    expect(newPlayer.y).toBeCloseTo(0, 9);
    expect(newPlayer.z).toBeCloseTo(0, 9);

    // Exact relative geometry preserved.
    expect(newRoad.x - newPlayer.x).toBeCloseTo(roadPoint.x - player.x, 9);
    expect(newRoad.z - newPlayer.z).toBeCloseTo(roadPoint.z - player.z, 9);
    expect(rebaser.toLocal(player).z).toBeCloseTo(0, 9);
  });
});

describe('RoadGenerator collision geometry', () => {
  it('generates full-width soil terrain collider and solid left/right guardrail barriers', () => {
    const spline = new RoadSpline(20261225);
    const frames = spline.sampleSegmentFrames(0);
    const data = buildRoadSegmentData(0, frames, spline.worldSeed);

    // Soil collider must span full visual terrain flanks (±(halfRoad + shoulder + 58 m)).
    const expectedHalfSpan = ROAD_WIDTH_M / 2 + SHOULDER_WIDTH_M + TERRAIN_FLANK_WIDTH_M;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < data.colliderVertices.length; i += 3) {
      const x = data.colliderVertices[i]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    expect(minX).toBeLessThanOrEqual(-expectedHalfSpan + 0.5);
    expect(maxX).toBeGreaterThanOrEqual(expectedHalfSpan - 0.5);

    // Guardrail barriers must exist along both sides with solid height overlapping chassis collider.
    expect(data.barrierIndices.length).toBeGreaterThan(0);
    let minBY = Infinity;
    let maxBY = -Infinity;
    for (let i = 0; i < data.barrierVertices.length; i += 3) {
      const y = data.barrierVertices[i + 1]!;
      if (y < minBY) minBY = y;
      if (y > maxBY) maxBY = y;
    }
    expect(minBY).toBeLessThanOrEqual(0);
    expect(maxBY).toBeGreaterThanOrEqual(1.2);

    data.asphaltGeometry.dispose();
    data.shoulderGeometry.dispose();
    data.terrainGeometry.dispose();
    data.edgeLineGeometry.dispose();
    data.centerDashGeometry.dispose();
    data.guardrailGeometry?.dispose();
  });
});
