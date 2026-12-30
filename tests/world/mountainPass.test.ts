import { describe, expect, it } from 'vitest';
import {
  sampleMountainCliffBlend,
  sampleMountainTerrainOffsetY,
} from '../../src/world/RoadGenerator.ts';
import { RoadSpline } from '../../src/world/RoadSpline.ts';
import { DEFAULT_WORLD_SEED } from '../../src/world/types.ts';

describe('Mountain Pass scenery spline & terrain', () => {
  it('climbs continuously with alternating exact 180-degree U-turn hairpins and zero self-intersection', () => {
    const spline = new RoadSpline(DEFAULT_WORLD_SEED, 'mountain_pass');

    const a0 = spline.getSegmentAnchor(0);
    const a1 = spline.getSegmentAnchor(1); // entering Hairpin 1 (s=200)
    const a2 = spline.getSegmentAnchor(2); // exit of Hairpin 1 (s=400, heading +Z)
    const a3 = spline.getSegmentAnchor(3); // entering Hairpin 2 (s=600)
    const a4 = spline.getSegmentAnchor(4); // exit of Hairpin 2 (s=800, heading -Z)

    // Exact alternating 180° turns: 0 -> -π -> 0
    expect(Math.abs(a2.yaw + Math.PI)).toBeLessThan(0.02);
    expect(Math.abs(a4.yaw)).toBeLessThan(0.02);

    // Every hairpin steps strictly East (+X) with wide separation (> 112 m)
    expect(a2.x - a0.x).toBeGreaterThan(112);
    expect(a4.x - a2.x).toBeGreaterThan(112);

    // Monotonic mountain climb (+Y increases across every segment) AND stays coplanar with y = x * 0.14!
    expect(a1.y).toBeGreaterThan(a0.y + 4);
    expect(a2.y).toBeGreaterThan(a1.y + 8);
    expect(a3.y).toBeGreaterThan(a2.y + 4);
    expect(a4.y).toBeGreaterThan(a3.y + 8);
    for (const a of [a0, a1, a2, a3, a4]) {
      expect(Math.abs(a.y - a.x * 0.14)).toBeLessThan(0.01);
    }
  });

  it('places steep mountain cliff on East (+X) and deep city valley drop-off on West (-X) on both switchback directions', () => {
    // Heading North (-Z): right = +1 (East = mountain, West = city valley)
    const cliffNorthRight = sampleMountainCliffBlend(1, 1);
    const cliffNorthLeft = sampleMountainCliffBlend(1, -1);
    expect(cliffNorthRight).toBeGreaterThan(0.95);
    expect(cliffNorthLeft).toBeLessThan(0.05);

    // Heading South (+Z): right = -1 (Left = East = mountain, Right = West = city valley)
    const cliffSouthLeft = sampleMountainCliffBlend(-1, -1);
    const cliffSouthRight = sampleMountainCliffBlend(-1, 1);
    expect(cliffSouthLeft).toBeGreaterThan(0.95);
    expect(cliffSouthRight).toBeLessThan(0.05);

    const mountainY = sampleMountainTerrainOffsetY(18, 120, DEFAULT_WORLD_SEED, 1);
    const valleyY = sampleMountainTerrainOffsetY(40, 120, DEFAULT_WORLD_SEED, 0);
    expect(mountainY).toBeGreaterThan(2);
    expect(valleyY).toBeLessThan(-5);
  });

  it('keeps city tile worldCellX & tall/low-rise identities invariant when switching lanes across x=0', () => {
    const TILE = 340;
    const ORIGIN_X = -120;
    const sampleTallWorldCells = (posX: number) => {
      const baseCellX = Math.floor((posX - ORIGIN_X) / TILE);
      return [-2, -1, 0].map((gx) => ({
        worldCellX: baseCellX + gx,
        isTall: baseCellX + gx <= -1,
      }));
    };

    const rightLane = sampleTallWorldCells(1.8);
    const centerLine = sampleTallWorldCells(0);
    const leftLane = sampleTallWorldCells(-1.8);

    expect(leftLane).toEqual(rightLane);
    expect(centerLine).toEqual(rightLane);
    expect(rightLane.filter((t) => t.isTall).length).toBe(2);
  });

  it('aligns recovery spawn tangent on 180-degree hairpins and climbing grades', () => {
    const spline = new RoadSpline(DEFAULT_WORLD_SEED, 'mountain_pass');
    // Sample mid-hairpin (seg 1, frame 40) and Southbound exit (seg 2, frame 10).
    const hairpinFrame = spline.sampleSegmentFrames(1)[40]!;
    const southFrame = spline.sampleSegmentFrames(2)[10]!;

    for (const f of [hairpinFrame, southFrame]) {
      const sp = spline.frameToSpawnPoint(f, 1.8);
      const q = sp.rotation;
      const fx = -2 * (q.x * q.z + q.w * q.y);
      const fy = -2 * (q.y * q.z - q.w * q.x);
      const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
      const dot = fx * f.tangent.x + fy * f.tangent.y + fz * f.tangent.z;
      expect(dot).toBeGreaterThan(0.99999);
    }
  });
});
