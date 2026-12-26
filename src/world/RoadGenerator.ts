import * as THREE from 'three';
import {
  DEFAULT_SCENERY,
  LANE_WIDTH_M,
  ROAD_WIDTH_M,
  SHOULDER_WIDTH_M,
  TERRAIN_FLANK_WIDTH_M,
  type RoadFrame,
  type SceneryId,
} from './types.ts';

export interface RoadSegmentBuildData {
  segmentIndex: number;
  frames: RoadFrame[];
  colliderVertices: Float32Array;
  colliderIndices: Uint32Array;
  barrierVertices: Float32Array;
  barrierIndices: Uint32Array;
  asphaltGeometry: THREE.BufferGeometry;
  shoulderGeometry: THREE.BufferGeometry;
  terrainGeometry: THREE.BufferGeometry;
  edgeLineGeometry: THREE.BufferGeometry;
  centerDashGeometry: THREE.BufferGeometry;
  guardrailGeometry: THREE.BufferGeometry | null;
  guardrailPostMatrices: THREE.Matrix4[];
  guardrailReflectorMatrices: THREE.Matrix4[];
  delineatorLeftMatrices: THREE.Matrix4[];
  delineatorRightMatrices: THREE.Matrix4[];
  chevronMatrices: THREE.Matrix4[];
}

const HALF_ROAD = ROAD_WIDTH_M / 2;
const HALF_TOTAL = HALF_ROAD + SHOULDER_WIDTH_M;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smooth01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/**
 * 0 = West city valley drop-off, 1 = East steep rocky mountain cliffside.
 * Wide smoothstep blend (~110 m arc) keeps hairpin transitions broad and natural
 * instead of pinching into a sharp vertical blade.
 */
export function sampleMountainCliffBlend(frameRightX: number, side: -1 | 1): number {
  const eastDot = frameRightX * side; // +1 on East (+X) mountain side, -1 on West (-X) city side
  return smooth01((eastDot + 0.55) / 1.15);
}

/**
 * Mountain pass terrain profile perpendicular to the road edge.
 * - East side (cliffBlend = 1): rises dramatically into stratified granite cliffside (+34 m).
 * - West side (cliffBlend = 0): plunges deep (-86 m) strictly BELOW the city floor (-68 m)
 *   so the mountain slope ALWAYS meets the valley floor solidly with zero floating edge!
 */
export function sampleMountainTerrainOffsetY(
  lateralDistFromEdge: number,
  s: number,
  worldSeed: number,
  cliffBlend: number,
): number {
  const d = Math.max(0, lateralDistFromEdge);
  if (d < 1.2) {
    return -0.06;
  }
  const t = clamp01((d - 1.2) / (TERRAIN_FLANK_WIDTH_M - 1.2));
  const seedPhase = (worldSeed & 0xffff) * 0.017;
  const rockNoise =
    Math.sin(s * 0.023 + d * 0.08 + seedPhase) * 2.8 +
    Math.cos(s * 0.051 - d * 0.11 + seedPhase * 0.6) * 1.4;

  // Dramatic rocky cliff rising uphill on East (+X)
  const cliffY = Math.pow(t, 0.88) * 34.0 + smooth01(t / 0.28) * rockNoise;
  // Deep continuous plunge straight into the valley floor below the city plane (-68 m)
  const dropY = -Math.pow(t, 0.84) * 86.0 + smooth01(t / 0.4) * (rockNoise * 0.35);

  return dropY + (cliffY - dropY) * cliffBlend;
}

/**
 * Deterministic terrain height offset perpendicular to the road edge.
 * Flat near the shoulder/runoff apron, rising/rolling gently into wooded hills.
 */
export function sampleTerrainOffsetY(
  lateralDistFromEdge: number,
  s: number,
  worldSeed: number,
): number {
  const d = Math.max(0, lateralDistFromEdge);
  if (d < 4.5) {
    return -0.05;
  }
  const t = Math.min(1, (d - 4.5) / 48);
  const smooth = t * t * (3 - 2 * t);
  const seedPhase = (worldSeed & 0xffff) * 0.013;
  const hillA = Math.sin(s * 0.0085 + seedPhase) * 2.8 + Math.cos(s * 0.019 + d * 0.05) * 1.4;
  const hillB = Math.sin(d * 0.09 + s * 0.012) * 1.6;
  return smooth * (3.2 + hillA + hillB);
}

/**
 * Exact piecewise-linear height of the rendered terrain mesh chords (-0.2 m, 18 m, flankOuter)
 * so trees, bushes, and boulders never float above convex hill curves between mesh vertices!
 */
export function sampleTerrainMeshY(
  distFromEdge: number,
  s: number,
  worldSeed: number,
  side: -1 | 1,
  scenery: SceneryId = DEFAULT_SCENERY,
  frameRightX: number = side,
): number {
  const sSeed = side === -1 ? s : s + 37;
  const dMid = 18.0;
  const dOut = TERRAIN_FLANK_WIDTH_M;
  const y0 = -0.06;
  let yMid: number;
  let yOut: number;
  if (scenery === 'mountain_pass') {
    const cliffBlend = sampleMountainCliffBlend(frameRightX, side);
    yMid = sampleMountainTerrainOffsetY(dMid, sSeed, worldSeed, cliffBlend);
    yOut = sampleMountainTerrainOffsetY(dOut, sSeed, worldSeed, cliffBlend);
  } else {
    yMid = sampleTerrainOffsetY(dMid, sSeed, worldSeed);
    yOut = sampleTerrainOffsetY(dOut, sSeed, worldSeed);
  }
  if (distFromEdge <= dMid) {
    const t = Math.max(0, Math.min(1, (distFromEdge + 0.2) / (dMid + 0.2)));
    return y0 + (yMid - y0) * t;
  }
  const t = Math.max(0, Math.min(1, (distFromEdge - dMid) / Math.max(0.001, dOut - dMid)));
  return yMid + (yOut - yMid) * t;
}

/**
 * Builds visual & exact matching physics trimesh buffers for a single 200 m highway segment
 * in local coordinates relative to `frames[0].position` (so rebasing simply translates the segment!).
 */
export function buildRoadSegmentData(
  segmentIndex: number,
  frames: RoadFrame[],
  worldSeed: number,
  scenery: SceneryId = DEFAULT_SCENERY,
): RoadSegmentBuildData {
  const origin = frames[0]!.position;
  const segOriginVec = new THREE.Vector3(origin.x, origin.y, origin.z);

  const asphaltPos: number[] = [];
  const asphaltNorm: number[] = [];
  const asphaltUv: number[] = [];
  const asphaltIdx: number[] = [];

  const shoulderPos: number[] = [];
  const shoulderNorm: number[] = [];
  const shoulderIdx: number[] = [];

  const terrainPos: number[] = [];
  const terrainNorm: number[] = [];
  const terrainCol: number[] = [];
  const terrainUv: number[] = [];
  const terrainIdx: number[] = [];

  // Deep rock skirt geometry closing outer mountain cliff undersides straight into the valley floor.
  const skirtPos: number[] = [];
  const skirtNorm: number[] = [];
  const skirtCol: number[] = [];
  const skirtUv: number[] = [];
  const skirtIdx: number[] = [];

  const isMountain = scenery === 'mountain_pass';

  const colliderPos: number[] = [];
  const colliderIdx: number[] = [];

  const barrierPos: number[] = [];
  const barrierIdx: number[] = [];

  const edgeLinePos: number[] = [];
  const edgeLineNorm: number[] = [];
  const edgeLineIdx: number[] = [];

  const centerDashPos: number[] = [];
  const centerDashNorm: number[] = [];
  const centerDashIdx: number[] = [];

  const railPos: number[] = [];
  const railNorm: number[] = [];
  const railIdx: number[] = [];

  const guardrailPostMatrices: THREE.Matrix4[] = [];
  const guardrailReflectorMatrices: THREE.Matrix4[] = [];
  const delineatorLeftMatrices: THREE.Matrix4[] = [];
  const delineatorRightMatrices: THREE.Matrix4[] = [];
  const chevronMatrices: THREE.Matrix4[] = [];

  const pushQuad = (
    posArr: number[],
    normArr: number[],
    idxArr: number[],
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    n: THREE.Vector3,
  ) => {
    const base = posArr.length / 3;
    posArr.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    normArr.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    idxArr.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const cVec = new THREE.Vector3();
  const rVec = new THREE.Vector3();
  const uVec = new THREE.Vector3();
  const nextC = new THREE.Vector3();
  const nextR = new THREE.Vector3();
  const nextU = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const dummy = new THREE.Object3D();

  const flankOuter = HALF_TOTAL + TERRAIN_FLANK_WIDTH_M;
  const flankMid = HALF_TOTAL + 18.0;

  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i]!;
    cVec.set(f.position.x, f.position.y, f.position.z).sub(segOriginVec);
    rVec.set(f.right.x, f.right.y, f.right.z);
    uVec.set(f.up.x, f.up.y, f.up.z);

    const vCoord = f.s / 10;

    // Asphalt strip
    const aL = tmp.copy(cVec).addScaledVector(rVec, -HALF_ROAD).clone();
    const aR = tmp.copy(cVec).addScaledVector(rVec, HALF_ROAD).clone();
    asphaltPos.push(aL.x, aL.y, aL.z, aR.x, aR.y, aR.z);
    asphaltNorm.push(uVec.x, uVec.y, uVec.z, uVec.x, uVec.y, uVec.z);
    asphaltUv.push(0, vCoord, 1, vCoord);

    // Physics collider: smooth inner road/shoulder apron PLUS full soil/terrain flanks out to ±67 m
    // so driving off-road rides solidly on top of the terrain instead of falling through.
    let yMidL: number;
    let yOutL: number;
    let yMidR: number;
    let yOutR: number;
    const cliffL = isMountain ? sampleMountainCliffBlend(f.right.x, -1) : 0;
    const cliffR = isMountain ? sampleMountainCliffBlend(f.right.x, 1) : 0;
    if (isMountain) {
      yMidL = sampleMountainTerrainOffsetY(flankMid - HALF_TOTAL, f.s, worldSeed, cliffL);
      yOutL = sampleMountainTerrainOffsetY(flankOuter - HALF_TOTAL, f.s, worldSeed, cliffL);
      yMidR = sampleMountainTerrainOffsetY(flankMid - HALF_TOTAL, f.s + 37, worldSeed, cliffR);
      yOutR = sampleMountainTerrainOffsetY(flankOuter - HALF_TOTAL, f.s + 37, worldSeed, cliffR);
    } else {
      yMidL = sampleTerrainOffsetY(flankMid - HALF_TOTAL, f.s, worldSeed);
      yOutL = sampleTerrainOffsetY(flankOuter - HALF_TOTAL, f.s, worldSeed);
      yMidR = sampleTerrainOffsetY(flankMid - HALF_TOTAL, f.s + 37, worldSeed);
      yOutR = sampleTerrainOffsetY(flankOuter - HALF_TOTAL, f.s + 37, worldSeed);
    }

    const cOutL = tmp.copy(cVec).addScaledVector(rVec, -flankOuter).addScaledVector(uVec, yOutL).clone();
    const cMidL = tmp.copy(cVec).addScaledVector(rVec, -flankMid).addScaledVector(uVec, yMidL).clone();
    const cLL = tmp.copy(cVec).addScaledVector(rVec, -(HALF_TOTAL + 4.0)).clone();
    const cRR = tmp.copy(cVec).addScaledVector(rVec, HALF_TOTAL + 4.0).clone();
    const cMidR = tmp.copy(cVec).addScaledVector(rVec, flankMid).addScaledVector(uVec, yMidR).clone();
    const cOutR = tmp.copy(cVec).addScaledVector(rVec, flankOuter).addScaledVector(uVec, yOutR).clone();
    colliderPos.push(
      cOutL.x, cOutL.y, cOutL.z,
      cMidL.x, cMidL.y, cMidL.z,
      cLL.x, cLL.y, cLL.z,
      cRR.x, cRR.y, cRR.z,
      cMidR.x, cMidR.y, cMidR.z,
      cOutR.x, cOutR.y, cOutR.z,
    );

    // Visual shoulders (slightly recessed 1.5–4 cm to avoid z-fighting)
    const sLL = tmp.copy(cVec).addScaledVector(rVec, -HALF_TOTAL).addScaledVector(uVec, -0.04).clone();
    const sLR = tmp.copy(cVec).addScaledVector(rVec, -HALF_ROAD).addScaledVector(uVec, -0.015).clone();
    const sRL = tmp.copy(cVec).addScaledVector(rVec, HALF_ROAD).addScaledVector(uVec, -0.015).clone();
    const sRR = tmp.copy(cVec).addScaledVector(rVec, HALF_TOTAL).addScaledVector(uVec, -0.04).clone();
    shoulderPos.push(
      sLL.x, sLL.y, sLL.z,
      sLR.x, sLR.y, sLR.z,
      sRL.x, sRL.y, sRL.z,
      sRR.x, sRR.y, sRR.z,
    );
    for (let k = 0; k < 4; k += 1) {
      shoulderNorm.push(uVec.x, uVec.y, uVec.z);
    }

    // Forest terrain flanks (3 points left, 3 points right)

    const tL0 = tmp.copy(cVec).addScaledVector(rVec, -flankOuter).addScaledVector(uVec, yOutL).clone();
    const tL1 = tmp.copy(cVec).addScaledVector(rVec, -flankMid).addScaledVector(uVec, yMidL).clone();
    const tL2 = tmp.copy(cVec).addScaledVector(rVec, -HALF_TOTAL + 0.2).addScaledVector(uVec, -0.06).clone();
    const tR0 = tmp.copy(cVec).addScaledVector(rVec, HALF_TOTAL - 0.2).addScaledVector(uVec, -0.06).clone();
    const tR1 = tmp.copy(cVec).addScaledVector(rVec, flankMid).addScaledVector(uVec, yMidR).clone();
    const tR2 = tmp.copy(cVec).addScaledVector(rVec, flankOuter).addScaledVector(uVec, yOutR).clone();
    terrainPos.push(
      tL0.x, tL0.y, tL0.z,
      tL1.x, tL1.y, tL1.z,
      tL2.x, tL2.y, tL2.z,
      tR0.x, tR0.y, tR0.z,
      tR1.x, tR1.y, tR1.z,
      tR2.x, tR2.y, tR2.z,
    );
    const tv = f.s / 28;
    terrainUv.push(0, tv, 0.45, tv, 1, tv, 1, tv, 0.45, tv, 0, tv);
    for (let k = 0; k < 6; k += 1) {
      terrainNorm.push(uVec.x, uVec.y, uVec.z);
    }

    if (isMountain) {
      // Rich dark wet granite/basalt rock strata catching cool moonlight cleanly (visible texture, not pitch-black!).
      const strataL = 0.78 + Math.sin(f.s * 0.11 + yMidL * 0.35) * 0.20;
      const strataR = 0.78 + Math.sin(f.s * 0.11 + yMidR * 0.35) * 0.20;
      const pushRockCol = (cliff: number, distT: number, strata: number) => {
        const r = (0.14 + cliff * 0.22 + distT * 0.10) * strata;
        const g = (0.16 + cliff * 0.25 + distT * 0.12) * strata;
        const b = (0.21 + cliff * 0.31 + distT * 0.16) * strata;
        terrainCol.push(r, g, b);
      };
      pushRockCol(cliffL, 1.0, strataL);
      pushRockCol(cliffL, 0.52, strataL * 0.94);
      pushRockCol(cliffL * 0.6, 0.1, 0.88);
      pushRockCol(cliffR * 0.6, 0.1, 0.88);
      pushRockCol(cliffR, 0.52, strataR * 0.94);
      pushRockCol(cliffR, 1.0, strataR);
    } else {
      // Forest uses un-tinted material color directly.
      for (let k = 0; k < 6; k += 1) {
        terrainCol.push(1, 1, 1);
      }
    }

    if (i < frames.length - 1) {
      const aBase = i * 2;
      asphaltIdx.push(aBase, aBase + 1, aBase + 2, aBase + 1, aBase + 3, aBase + 2);

      const cBase = i * 6;
      for (let strip = 0; strip < 5; strip += 1) {
        const b0 = cBase + strip;
        const b1 = cBase + strip + 1;
        const b2 = cBase + 6 + strip;
        const b3 = cBase + 6 + strip + 1;
        colliderIdx.push(b0, b1, b2, b1, b3, b2);
      }

      const sBase = i * 4;
      shoulderIdx.push(sBase, sBase + 1, sBase + 4, sBase + 1, sBase + 5, sBase + 4);
      shoulderIdx.push(sBase + 2, sBase + 3, sBase + 6, sBase + 3, sBase + 7, sBase + 6);

      const tBase = i * 6;
      // Left 2 quads
      terrainIdx.push(tBase, tBase + 1, tBase + 6, tBase + 1, tBase + 7, tBase + 6);
      terrainIdx.push(tBase + 1, tBase + 2, tBase + 7, tBase + 2, tBase + 8, tBase + 7);
      // Right 2 quads
      terrainIdx.push(tBase + 3, tBase + 4, tBase + 9, tBase + 4, tBase + 10, tBase + 9);
      terrainIdx.push(tBase + 4, tBase + 5, tBase + 10, tBase + 5, tBase + 11, tBase + 10);

      // Edge lines + global-arc-length-synced center dashes
      const fn = frames[i + 1]!;
      nextC.set(fn.position.x, fn.position.y, fn.position.z).sub(segOriginVec);
      nextR.set(fn.right.x, fn.right.y, fn.right.z);
      nextU.set(fn.up.x, fn.up.y, fn.up.z);

      const yOff = 0.022;
      const edgeOffset = LANE_WIDTH_M + 0.15;
      const lineHalf = 0.09;

      pushQuad(
        edgeLinePos, edgeLineNorm, edgeLineIdx,
        tmp.copy(cVec).addScaledVector(rVec, -edgeOffset - lineHalf).addScaledVector(uVec, yOff).clone(),
        tmp.copy(cVec).addScaledVector(rVec, -edgeOffset + lineHalf).addScaledVector(uVec, yOff).clone(),
        tmp.copy(nextC).addScaledVector(nextR, -edgeOffset - lineHalf).addScaledVector(nextU, yOff).clone(),
        tmp.copy(nextC).addScaledVector(nextR, -edgeOffset + lineHalf).addScaledVector(nextU, yOff).clone(),
        uVec,
      );
      pushQuad(
        edgeLinePos, edgeLineNorm, edgeLineIdx,
        tmp.copy(cVec).addScaledVector(rVec, edgeOffset - lineHalf).addScaledVector(uVec, yOff).clone(),
        tmp.copy(cVec).addScaledVector(rVec, edgeOffset + lineHalf).addScaledVector(uVec, yOff).clone(),
        tmp.copy(nextC).addScaledVector(nextR, edgeOffset - lineHalf).addScaledVector(nextU, yOff).clone(),
        tmp.copy(nextC).addScaledVector(nextR, edgeOffset + lineHalf).addScaledVector(nextU, yOff).clone(),
        uVec,
      );

      // Global modulo phase keeps center dashes seamless across segment boundaries!
      const sMod = ((f.s % 12) + 12) % 12;
      if (sMod < 4.2) {
        const dashHalf = 0.08;
        pushQuad(
          centerDashPos, centerDashNorm, centerDashIdx,
          tmp.copy(cVec).addScaledVector(rVec, -dashHalf).addScaledVector(uVec, yOff).clone(),
          tmp.copy(cVec).addScaledVector(rVec, dashHalf).addScaledVector(uVec, yOff).clone(),
          tmp.copy(nextC).addScaledVector(nextR, -dashHalf).addScaledVector(nextU, yOff).clone(),
          tmp.copy(nextC).addScaledVector(nextR, dashHalf).addScaledVector(nextU, yOff).clone(),
          uVec,
        );
      }

      // Continuous sleek W-beam guardrails along both sides of the highway
      for (const side of [-1, 1] as const) {
        const railOffset = side * (HALF_ROAD + 1.55);
        const railOutNorm = tmp.copy(rVec).multiplyScalar(-side).clone();
        pushQuad(
          railPos, railNorm, railIdx,
          tmp.copy(cVec).addScaledVector(rVec, railOffset).addScaledVector(uVec, 0.48).clone(),
          tmp.copy(nextC).addScaledVector(nextR, railOffset).addScaledVector(nextU, 0.48).clone(),
          tmp.copy(cVec).addScaledVector(rVec, railOffset).addScaledVector(uVec, 0.78).clone(),
          tmp.copy(nextC).addScaledVector(nextR, railOffset).addScaledVector(nextU, 0.78).clone(),
          railOutNorm,
        );

        // On Mountain Pass valley drop-off side, add a solid dark concrete retaining wall / embankment
        // skirt dropping beneath the road shoulder so guardrails & asphalt never appear floating!
        if (isMountain) {
          const edgeCliff = side === -1 ? cliffL : cliffR;
          if (edgeCliff < 0.72) {
            const skirtOff = side * HALF_TOTAL;
            const skirtOutNorm = tmp.copy(rVec).multiplyScalar(side).clone();
            const wallDepth = -28.0;
            pushQuad(
              railPos, railNorm, railIdx,
              tmp.copy(cVec).addScaledVector(rVec, skirtOff).addScaledVector(uVec, wallDepth).clone(),
              tmp.copy(nextC).addScaledVector(nextR, skirtOff).addScaledVector(nextU, wallDepth).clone(),
              tmp.copy(cVec).addScaledVector(rVec, skirtOff).addScaledVector(uVec, 0.05).clone(),
              tmp.copy(nextC).addScaledVector(nextR, skirtOff).addScaledVector(nextU, 0.05).clone(),
              skirtOutNorm,
            );
          }
        }

        // Solid barrier collider box ribbon (0.45 m thick, y = -0.25..+1.35 m) — prevents tunneling!
        const innerOff = railOffset;
        const outerOff = railOffset + side * 0.45;
        const yBot = -0.25;
        const yTop = 1.35;
        const bBase = barrierPos.length / 3;
        const pInB0 = tmp.copy(cVec).addScaledVector(rVec, innerOff).addScaledVector(uVec, yBot).clone();
        const pInT0 = tmp.copy(cVec).addScaledVector(rVec, innerOff).addScaledVector(uVec, yTop).clone();
        const pOutB0 = tmp.copy(cVec).addScaledVector(rVec, outerOff).addScaledVector(uVec, yBot).clone();
        const pOutT0 = tmp.copy(cVec).addScaledVector(rVec, outerOff).addScaledVector(uVec, yTop).clone();
        const pInB1 = tmp.copy(nextC).addScaledVector(nextR, innerOff).addScaledVector(nextU, yBot).clone();
        const pInT1 = tmp.copy(nextC).addScaledVector(nextR, innerOff).addScaledVector(nextU, yTop).clone();
        const pOutB1 = tmp.copy(nextC).addScaledVector(nextR, outerOff).addScaledVector(nextU, yBot).clone();
        const pOutT1 = tmp.copy(nextC).addScaledVector(nextR, outerOff).addScaledVector(nextU, yTop).clone();
        barrierPos.push(
          pInB0.x, pInB0.y, pInB0.z,
          pInT0.x, pInT0.y, pInT0.z,
          pOutB0.x, pOutB0.y, pOutB0.z,
          pOutT0.x, pOutT0.y, pOutT0.z,
          pInB1.x, pInB1.y, pInB1.z,
          pInT1.x, pInT1.y, pInT1.z,
          pOutB1.x, pOutB1.y, pOutB1.z,
          pOutT1.x, pOutT1.y, pOutT1.z,
        );
        // Inner face (roadside), outer face, top cap
        barrierIdx.push(
          bBase + 0, bBase + 4, bBase + 1, bBase + 4, bBase + 5, bBase + 1,
          bBase + 2, bBase + 3, bBase + 6, bBase + 3, bBase + 7, bBase + 6,
          bBase + 1, bBase + 5, bBase + 3, bBase + 5, bBase + 7, bBase + 3,
        );

        // Guardrail vertical steel support posts every ~10 m
        if (i % 4 === 0) {
          dummy.position
            .copy(cVec)
            .addScaledVector(rVec, railOffset + side * 0.12)
            .addScaledVector(uVec, 0.36);
          dummy.rotation.set(0, f.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          guardrailPostMatrices.push(dummy.matrix.clone());
        }

        // Glowing warm amber reflector tabs tucked into guardrail every ~20 m
        if (i % 8 === 4) {
          dummy.position
            .copy(cVec)
            .addScaledVector(rVec, railOffset - side * 0.04)
            .addScaledVector(uVec, 0.63);
          dummy.rotation.set(0, f.yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          guardrailReflectorMatrices.push(dummy.matrix.clone());
        }
      }

      // Roadside delineators every ~20 m (every 8 steps of 2.5 m).
      if (i % 8 === 0) {
        dummy.position
          .copy(cVec)
          .addScaledVector(rVec, -(HALF_ROAD + 0.9))
          .addScaledVector(uVec, 0.5);
        dummy.rotation.set(0, f.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        delineatorLeftMatrices.push(dummy.matrix.clone());

        dummy.position
          .copy(cVec)
          .addScaledVector(rVec, HALF_ROAD + 0.9)
          .addScaledVector(uVec, 0.5);
        dummy.updateMatrix();
        delineatorRightMatrices.push(dummy.matrix.clone());
      }

      // High-visibility amber hairpin chevron signs along the outer edge of sharp mountain curves.
      if (isMountain && Math.abs(f.curvature) > 0.0085 && i % 7 === 0) {
        const outerSide = f.curvature < 0 ? -1 : 1; // right turn (<0) -> outer edge is left (-1)
        const arrowDir = f.curvature < 0 ? 1 : -1;
        dummy.position
          .copy(cVec)
          .addScaledVector(rVec, outerSide * (HALF_ROAD + 1.85))
          .addScaledVector(uVec, 1.32);
        dummy.rotation.set(0, f.yaw, 0);
        dummy.scale.set(arrowDir, 1, 1);
        dummy.updateMatrix();
        chevronMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const asphaltGeometry = new THREE.BufferGeometry();
  asphaltGeometry.setAttribute('position', new THREE.Float32BufferAttribute(asphaltPos, 3));
  asphaltGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(asphaltNorm, 3));
  asphaltGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(asphaltUv, 2));
  asphaltGeometry.setIndex(asphaltIdx);

  const shoulderGeometry = new THREE.BufferGeometry();
  shoulderGeometry.setAttribute('position', new THREE.Float32BufferAttribute(shoulderPos, 3));
  shoulderGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(shoulderNorm, 3));
  shoulderGeometry.setIndex(shoulderIdx);

  // Solid rock backing skirts from BOTH outer terrain edges straight down below the city floor (-96 m).
  // Built after the frame loop so frame i+1 vertices already exist in terrainPos!
  if (isMountain) {
    const deepY = -96.0;
    const addSkirtWall = (
      i0: number,
      i1: number,
      nx: number,
      nz: number,
      refY0: number,
      refY1: number,
      tv0: number,
      tv1: number,
    ) => {
      const base = skirtPos.length / 3;
      const x0 = terrainPos[i0]!, y0 = terrainPos[i0 + 1]!, z0 = terrainPos[i0 + 2]!;
      const x1 = terrainPos[i1]!, y1 = terrainPos[i1 + 1]!, z1 = terrainPos[i1 + 2]!;
      const bottom0 = Math.min(y0 - 4, refY0 + deepY);
      const bottom1 = Math.min(y1 - 4, refY1 + deepY);
      skirtPos.push(x0, y0, z0, x1, y1, z1, x0, bottom0, z0, x1, bottom1, z1);
      for (let k = 0; k < 4; k += 1) {
        skirtNorm.push(nx, 0, nz);
      }
      skirtCol.push(0.18, 0.22, 0.29, 0.18, 0.22, 0.29, 0.05, 0.07, 0.11, 0.05, 0.07, 0.11);
      skirtUv.push(0, tv0, 0, tv1, 1, tv0, 1, tv1);
      skirtIdx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    };

    for (let i = 0; i < frames.length - 1; i += 1) {
      const f0 = frames[i]!;
      const f1 = frames[i + 1]!;
      const tBase = i * 6;
      const refY0 = f0.position.y - origin.y;
      const refY1 = f1.position.y - origin.y;
      const tv0 = f0.s / 28;
      const tv1 = f1.s / 28;
      addSkirtWall((tBase + 0) * 3, (tBase + 6) * 3, -f0.right.x, -f0.right.z, refY0, refY1, tv0, tv1);
      addSkirtWall((tBase + 5) * 3, (tBase + 11) * 3, f0.right.x, f0.right.z, refY0, refY1, tv0, tv1);
    }
  }

  // Append deep rock skirt quads into terrainGeometry so they share the exact double-sided granite material.
  if (skirtPos.length > 0) {
    const vOffset = terrainPos.length / 3;
    for (let k = 0; k < skirtPos.length; k += 1) terrainPos.push(skirtPos[k]!);
    for (let k = 0; k < skirtNorm.length; k += 1) terrainNorm.push(skirtNorm[k]!);
    for (let k = 0; k < skirtCol.length; k += 1) terrainCol.push(skirtCol[k]!);
    for (let k = 0; k < skirtUv.length; k += 1) terrainUv.push(skirtUv[k]!);
    for (let k = 0; k < skirtIdx.length; k += 1) terrainIdx.push(skirtIdx[k]! + vOffset);
  }

  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute('position', new THREE.Float32BufferAttribute(terrainPos, 3));
  terrainGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(terrainNorm, 3));
  terrainGeometry.setAttribute('color', new THREE.Float32BufferAttribute(terrainCol, 3));
  terrainGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(terrainUv, 2));
  terrainGeometry.setIndex(terrainIdx);
  terrainGeometry.computeVertexNormals();

  const edgeLineGeometry = new THREE.BufferGeometry();
  edgeLineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(edgeLinePos, 3));
  edgeLineGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(edgeLineNorm, 3));
  edgeLineGeometry.setIndex(edgeLineIdx);

  const centerDashGeometry = new THREE.BufferGeometry();
  centerDashGeometry.setAttribute('position', new THREE.Float32BufferAttribute(centerDashPos, 3));
  centerDashGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(centerDashNorm, 3));
  centerDashGeometry.setIndex(centerDashIdx);

  let guardrailGeometry: THREE.BufferGeometry | null = null;
  if (railIdx.length > 0) {
    guardrailGeometry = new THREE.BufferGeometry();
    guardrailGeometry.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
    guardrailGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(railNorm, 3));
    guardrailGeometry.setIndex(railIdx);
  }

  return {
    segmentIndex,
    frames,
    colliderVertices: new Float32Array(colliderPos),
    colliderIndices: new Uint32Array(colliderIdx),
    barrierVertices: new Float32Array(barrierPos),
    barrierIndices: new Uint32Array(barrierIdx),
    asphaltGeometry,
    shoulderGeometry,
    terrainGeometry,
    edgeLineGeometry,
    centerDashGeometry,
    guardrailGeometry,
    guardrailPostMatrices,
    guardrailReflectorMatrices,
    delineatorLeftMatrices,
    delineatorRightMatrices,
    chevronMatrices,
  };
}
