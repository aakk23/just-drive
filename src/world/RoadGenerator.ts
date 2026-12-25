import * as THREE from 'three';
import {
  LANE_WIDTH_M,
  ROAD_WIDTH_M,
  SHOULDER_WIDTH_M,
  TERRAIN_FLANK_WIDTH_M,
  type RoadFrame,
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
}

const HALF_ROAD = ROAD_WIDTH_M / 2;
const HALF_TOTAL = HALF_ROAD + SHOULDER_WIDTH_M;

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
): number {
  const sSeed = side === -1 ? s : s + 37;
  const dMid = 18.0;
  const dOut = TERRAIN_FLANK_WIDTH_M;
  const y0 = -0.06;
  const yMid = sampleTerrainOffsetY(dMid, sSeed, worldSeed);
  const yOut = sampleTerrainOffsetY(dOut, sSeed, worldSeed);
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
  const terrainIdx: number[] = [];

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
    // so driving off-road rides solidly on top of the undulating soil instead of falling through.
    const yMidL = sampleTerrainOffsetY(flankMid - HALF_TOTAL, f.s, worldSeed);
    const yOutL = sampleTerrainOffsetY(flankOuter - HALF_TOTAL, f.s, worldSeed);
    const yMidR = sampleTerrainOffsetY(flankMid - HALF_TOTAL, f.s + 37, worldSeed);
    const yOutR = sampleTerrainOffsetY(flankOuter - HALF_TOTAL, f.s + 37, worldSeed);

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
    for (let k = 0; k < 6; k += 1) {
      terrainNorm.push(uVec.x, uVec.y, uVec.z);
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

      // Continuous sleek W-beam guardrails along both sides of the forest highway (matches reference!)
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

  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute('position', new THREE.Float32BufferAttribute(terrainPos, 3));
  terrainGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(terrainNorm, 3));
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
  };
}
