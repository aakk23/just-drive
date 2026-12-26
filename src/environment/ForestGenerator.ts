import * as THREE from 'three';
import { createSeededRandom, hashSegmentSeed } from '../world/RoadSpline.ts';
import { sampleMountainCliffBlend, sampleTerrainMeshY } from '../world/RoadGenerator.ts';
import {
  DEFAULT_SCENERY,
  ROAD_WIDTH_M,
  SHOULDER_WIDTH_M,
  TERRAIN_FLANK_WIDTH_M,
  type RoadFrame,
  type SceneryId,
} from '../world/types.ts';

export interface ForestPlacementData {
  pineAMatrices: THREE.Matrix4[];
  pineAColors: THREE.Color[];
  pineBMatrices: THREE.Matrix4[];
  pineBColors: THREE.Color[];
  pineCMatrices: THREE.Matrix4[];
  pineCColors: THREE.Color[];
  pineDMatrices: THREE.Matrix4[];
  pineDColors: THREE.Color[];
  bushMatrices: THREE.Matrix4[];
  rockMatrices: THREE.Matrix4[];
}

const HALF_ROAD = ROAD_WIDTH_M / 2;
const HALF_TOTAL = HALF_ROAD + SHOULDER_WIDTH_M;
const MIN_CLEARANCE_FROM_EDGE_M = 4.2;

// Subtle cool/warm forest tint palette multiplied against vertex colors (zero extra draw calls!)
const TREE_TINTS = [
  new THREE.Color('#c6e2f0'), // cool blue-spruce
  new THREE.Color('#b0dec6'), // deep emerald fir
  new THREE.Color('#ccd8b6'), // muted olive pine
  new THREE.Color('#9db5ae'), // shadowed cedar
  new THREE.Color('#d2e4dc'), // moonlit frosted crown
] as const;

/**
 * Deterministic lush Pacific-Northwest forest corridor scatter per 200 m segment.
 * Uses 4 distinct conifer silhouettes + per-instance color variation + lean/scale spread.
 */
export function generateForestPlacements(
  segmentIndex: number,
  frames: RoadFrame[],
  worldSeed: number,
  scenery: SceneryId = DEFAULT_SCENERY,
): ForestPlacementData {
  const rand = createSeededRandom(hashSegmentSeed(worldSeed ^ 0x5f3759df, segmentIndex));
  const origin = frames[0]!.position;
  const isMountain = scenery === 'mountain_pass';

  const pineAMatrices: THREE.Matrix4[] = [];
  const pineAColors: THREE.Color[] = [];
  const pineBMatrices: THREE.Matrix4[] = [];
  const pineBColors: THREE.Color[] = [];
  const pineCMatrices: THREE.Matrix4[] = [];
  const pineCColors: THREE.Color[] = [];
  const pineDMatrices: THREE.Matrix4[] = [];
  const pineDColors: THREE.Color[] = [];
  const bushMatrices: THREE.Matrix4[] = [];
  const rockMatrices: THREE.Matrix4[] = [];

  const dummy = new THREE.Object3D();
  const maxFlankOffset = TERRAIN_FLANK_WIDTH_M - 3.0;

  const clearingLeft = segmentIndex > 0 && rand() < 0.12;
  const clearingRight = segmentIndex > 0 && !clearingLeft && rand() < 0.12;

  for (let i = 0; i < frames.length - 1; i += 2) {
    const f = frames[i]!;
    const lx = f.position.x - origin.x;
    const ly = f.position.y - origin.y;
    const lz = f.position.z - origin.z;

    for (const side of [-1, 1] as const) {
      const cliffBlend = isMountain ? sampleMountainCliffBlend(f.right.x, side) : 1;
      // Keep the glowing Night City Valley overlook & outer hairpin transition 100% open (no floating trees!).
      if (isMountain && cliffBlend < 0.78) {
        continue;
      }

      const isClearing = side === -1 ? clearingLeft : clearingRight;
      const candidates = isMountain ? 1 : isClearing ? 1 : 3;

      for (let c = 0; c < candidates; c += 1) {
        if (rand() < (isMountain ? 0.52 : isClearing ? 0.55 : 0.16)) {
          continue;
        }

        const baseMin = isMountain ? 9.0 : c === 0 ? MIN_CLEARANCE_FROM_EDGE_M : c === 1 ? 13.0 : 27.0;
        const baseMax = isMountain ? 34.0 : c === 0 ? 12.5 : c === 1 ? 26.5 : maxFlankOffset;
        const distFromEdge = baseMin + rand() * (baseMax - baseMin);
        const lateralOffset = side * (HALF_TOTAL + distFromEdge);

        // Snap exactly to the rendered terrain chord height + embed roots firmly into slopes.
        const groundY = sampleTerrainMeshY(distFromEdge, f.s, worldSeed, side, scenery, f.right.x);

        const px = lx + f.right.x * lateralOffset;
        const py = ly + groundY - (isMountain ? 0.85 : 0.55);
        const pz = lz + f.right.z * lateralOffset;

        const scaleH = isMountain ? 0.56 + rand() * 0.52 : 0.72 + rand() * 0.96 + (c === 2 ? 0.22 : 0);
        const scaleW = isMountain ? 0.62 + rand() * 0.36 : 0.74 + rand() * 0.58;
        dummy.position.set(px, py, pz);
        dummy.rotation.set(
          (rand() - 0.5) * 0.08,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.08,
        );
        dummy.scale.set(scaleW, scaleH, scaleW);
        dummy.updateMatrix();

        const baseTint = TREE_TINTS[Math.floor(rand() * TREE_TINTS.length)]!;
        const lum = 0.8 + rand() * 0.42;
        const color = baseTint.clone().multiplyScalar(lum);

        const pick = rand();
        if (pick < 0.27) {
          pineAMatrices.push(dummy.matrix.clone());
          pineAColors.push(color);
        } else if (pick < 0.54) {
          pineBMatrices.push(dummy.matrix.clone());
          pineBColors.push(color);
        } else if (pick < 0.78) {
          pineCMatrices.push(dummy.matrix.clone());
          pineCColors.push(color);
        } else {
          pineDMatrices.push(dummy.matrix.clone());
          pineDColors.push(color);
        }
      }

      if (!isMountain && rand() < 0.58) {
        const bushDist = 1.6 + rand() * 9.0;
        const lat = side * (HALF_TOTAL + bushDist);
        const gy = sampleTerrainMeshY(bushDist, f.s, worldSeed, side, scenery, f.right.x);
        dummy.position.set(
          lx + f.right.x * lat,
          ly + gy - 0.24,
          lz + f.right.z * lat,
        );
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        const bs = 0.82 + rand() * 0.95;
        dummy.scale.set(bs, bs * (0.78 + rand() * 0.45), bs);
        dummy.updateMatrix();
        bushMatrices.push(dummy.matrix.clone());
      }

      if (i % (isMountain ? 5 : 6) === 0 && rand() < (isMountain ? 0.45 : 0.40) && (!isMountain || cliffBlend >= 0.78)) {
        const rockDist = isMountain ? 2.6 + rand() * 12.0 : 3.0 + rand() * 8.5;
        const lat = side * (HALF_TOTAL + rockDist);
        const gy = sampleTerrainMeshY(rockDist, f.s, worldSeed, side, scenery, f.right.x);
        dummy.position.set(
          lx + f.right.x * lat,
          ly + gy - (isMountain ? 0.62 : 0.34),
          lz + f.right.z * lat,
        );
        dummy.rotation.set(rand() * 0.25, rand() * Math.PI * 2, rand() * 0.25);
        const rs = isMountain ? 0.72 + rand() * 0.65 : 0.88 + rand() * 1.4;
        dummy.scale.set(rs * (1.0 + rand() * 0.35), rs * (isMountain ? 0.62 : 0.8), rs);
        dummy.updateMatrix();
        rockMatrices.push(dummy.matrix.clone());
      }
    }
  }

  return {
    pineAMatrices,
    pineAColors,
    pineBMatrices,
    pineBColors,
    pineCMatrices,
    pineCColors,
    pineDMatrices,
    pineDColors,
    bushMatrices,
    rockMatrices,
  };
}
