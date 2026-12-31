import * as THREE from 'three';

function createRng(seedInit: number): () => number {
  let seed = seedInit >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function mergeColoredParts(
  parts: Array<{ geometry: THREE.BufferGeometry; color: THREE.Color }>,
  vertexColorsOverride?: Array<Float32Array | null>,
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of parts) {
    totalVerts += p.geometry.attributes.position!.count;
    totalIdx += p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position!.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;

  for (let pIdx = 0; pIdx < parts.length; pIdx += 1) {
    const { geometry, color } = parts[pIdx]!;
    const vCols = vertexColorsOverride?.[pIdx] ?? null;
    const posAttr = geometry.attributes.position!;
    const normAttr = geometry.attributes.normal!;
    const count = posAttr.count;

    for (let i = 0; i < count; i += 1) {
      const dst = (vOffset + i) * 3;
      positions[dst] = posAttr.getX(i);
      positions[dst + 1] = posAttr.getY(i);
      positions[dst + 2] = posAttr.getZ(i);
      normals[dst] = normAttr.getX(i);
      normals[dst + 1] = normAttr.getY(i);
      normals[dst + 2] = normAttr.getZ(i);
      if (vCols) {
        colors[dst] = vCols[i * 3]!;
        colors[dst + 1] = vCols[i * 3 + 1]!;
        colors[dst + 2] = vCols[i * 3 + 2]!;
      } else {
        colors[dst] = color.r;
        colors[dst + 1] = color.g;
        colors[dst + 2] = color.b;
      }
    }

    if (geometry.index) {
      const idx = geometry.index;
      for (let i = 0; i < idx.count; i += 1) {
        indices[iOffset + i] = idx.getX(i) + vOffset;
      }
      iOffset += idx.count;
    } else {
      for (let i = 0; i < count; i += 1) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }

    vOffset += count;
    geometry.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Builds an organic, irregular fluted bark trunk with gentle root flare,
 * subtle lean/twist, and baked base-to-crown shading.
 */
function buildOrganicTrunk(
  rTop: number,
  rBot: number,
  height: number,
  segments: number,
  rings: number,
  leanX: number,
  leanZ: number,
  baseHex: string,
  rand: () => number,
): { geometry: THREE.BufferGeometry; colors: Float32Array } {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const colorList: number[] = [];
  const baseCol = new THREE.Color(baseHex);

  for (let iy = 0; iy <= rings; iy += 1) {
    const t = iy / rings;
    const y = t * height;
    const flare = t < 0.16 ? 1 + (1 - t / 0.16) * (1 - t / 0.16) * 0.42 : 1;
    const r = (rBot + (rTop - rBot) * t) * flare;
    const cx = leanX * t * t;
    const cz = leanZ * t * t;

    for (let ix = 0; ix <= segments; ix += 1) {
      const a = (ix / segments) * Math.PI * 2;
      const barkBump = 0.88 + 0.16 * Math.sin(a * 3 + y * 0.9) + (rand() - 0.5) * 0.08;
      const rr = r * barkBump;
      positions.push(cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr);
      uvs.push(ix / segments, t);

      // Subtle darker crevices near base and inside lower canopy.
      const ao = 0.52 + 0.48 * Math.min(1, t * 1.4) + (barkBump - 0.95) * 0.7;
      colorList.push(baseCol.r * ao, baseCol.g * ao, baseCol.b * ao);
    }
  }

  const row = segments + 1;
  for (let iy = 0; iy < rings; iy += 1) {
    for (let ix = 0; ix < segments; ix += 1) {
      const a = iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return { geometry: geo, colors: new Float32Array(colorList) };
}

/**
 * Builds an organic multi-lobed drooping evergreen bough whorl (replaces rigid stacked cones!).
 * Features:
 * - Alternating long drooping branch fronds + tucked inner notches.
 * - Curved concave downward droop and per-branch asymmetry.
 * - Baked vertex AO: deep shadowed inner trunk core vs bright moonlit outer branch tips.
 */
function buildBoughWhorl(
  radius: number,
  height: number,
  yBase: number,
  lobes: number,
  droop: number,
  tipHex: string,
  coreHex: string,
  offsetX: number,
  offsetZ: number,
  rand: () => number,
): { geometry: THREE.BufferGeometry; colors: Float32Array } {
  const segs = lobes * 2;
  const tipCol = new THREE.Color(tipHex);
  const coreCol = new THREE.Color(coreHex);

  const positions: number[] = [];
  const indices: number[] = [];
  const colorList: number[] = [];

  // Apex slightly offset for natural asymmetrical growth
  const apexX = offsetX + (rand() - 0.5) * radius * 0.14;
  const apexY = yBase + height;
  const apexZ = offsetZ + (rand() - 0.5) * radius * 0.14;
  positions.push(apexX, apexY, apexZ);
  colorList.push(tipCol.r * 1.12, tipCol.g * 1.14, tipCol.b * 1.18);

  const rotPhase = rand() * Math.PI * 2;
  const midRingStart = 1;
  const outerRingStart = 1 + segs;

  // Mid-skirt ring (creates curved natural fir bough drape instead of straight rigid cone edge!)
  for (let i = 0; i < segs; i += 1) {
    const a = rotPhase + (i / segs) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    const isFrond = i % 2 === 0;
    const frondFactor = isFrond ? 1.0 + rand() * 0.24 : 0.62 + rand() * 0.22;
    const r = radius * 0.56 * frondFactor;
    const y = yBase + height * (isFrond ? 0.42 : 0.50) + (rand() - 0.5) * height * 0.10;
    positions.push(offsetX + Math.cos(a) * r, y, offsetZ + Math.sin(a) * r);
    const mixT = isFrond ? 0.62 : 0.28;
    colorList.push(
      coreCol.r + (tipCol.r - coreCol.r) * mixT,
      coreCol.g + (tipCol.g - coreCol.g) * mixT,
      coreCol.b + (tipCol.b - coreCol.b) * mixT,
    );
  }

  // Outer scalloped drooping tips
  for (let i = 0; i < segs; i += 1) {
    const a = rotPhase + (i / segs) * Math.PI * 2 + (rand() - 0.5) * 0.18;
    const isFrond = i % 2 === 0;
    const frondFactor = isFrond ? 0.94 + rand() * 0.34 : 0.48 + rand() * 0.24;
    const r = radius * frondFactor;
    const tipDroop = isFrond ? droop * (0.75 + rand() * 0.65) : -height * 0.12;
    const y = yBase - tipDroop + (rand() - 0.5) * height * 0.14;
    positions.push(offsetX + Math.cos(a) * r, y, offsetZ + Math.sin(a) * r);
    // Baked AO: outer tips catch moonlight while tucked inner notches fall dark.
    const ao = isFrond ? 1.04 + rand() * 0.18 : 0.44 + rand() * 0.14;
    colorList.push(tipCol.r * ao, tipCol.g * ao, tipCol.b * ao);
  }

  // Under-center anchor closes silhouette softly from below
  const underIdx = positions.length / 3;
  positions.push(offsetX, yBase + height * 0.18, offsetZ);
  colorList.push(coreCol.r * 0.38, coreCol.g * 0.38, coreCol.b * 0.38);

  for (let i = 0; i < segs; i += 1) {
    const n = (i + 1) % segs;
    const m0 = midRingStart + i;
    const m1 = midRingStart + n;
    const o0 = outerRingStart + i;
    const o1 = outerRingStart + n;
    // Upper crown triangles
    indices.push(0, m1, m0);
    // Curved drooping skirt
    indices.push(m0, m1, o0, m1, o1, o0);
    // Shadowed underside closing the whorl volume
    indices.push(o0, o1, underIdx);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return { geometry: geo, colors: new Float32Array(colorList) };
}

function buildEvergreenSpecies(
  seed: number,
  trunkSpec: { rTop: number; rBot: number; height: number; leanX: number; leanZ: number; color: string },
  whorls: ReadonlyArray<{ r: number; h: number; y: number; lobes: number; droop: number; tip: string; core: string; ox?: number; oz?: number }>,
): THREE.BufferGeometry {
  const rand = createRng(seed);
  const parts: Array<{ geometry: THREE.BufferGeometry; color: THREE.Color }> = [];
  const overrides: Array<Float32Array | null> = [];

  const trunk = buildOrganicTrunk(
    trunkSpec.rTop,
    trunkSpec.rBot,
    trunkSpec.height,
    7,
    4,
    trunkSpec.leanX,
    trunkSpec.leanZ,
    trunkSpec.color,
    rand,
  );
  parts.push({ geometry: trunk.geometry, color: new THREE.Color('#ffffff') });
  overrides.push(trunk.colors);

  for (const w of whorls) {
    const t = Math.min(1, Math.max(0, w.y / trunkSpec.height));
    const leanOx = trunkSpec.leanX * t * t;
    const leanOz = trunkSpec.leanZ * t * t;
    const whorl = buildBoughWhorl(
      w.r,
      w.h,
      w.y,
      w.lobes,
      w.droop,
      w.tip,
      w.core,
      leanOx + (w.ox ?? 0),
      leanOz + (w.oz ?? 0),
      rand,
    );
    parts.push({ geometry: whorl.geometry, color: new THREE.Color('#ffffff') });
    overrides.push(whorl.colors);
  }

  return mergeColoredParts(parts, overrides);
}

/**
 * Adds ultra-lightweight foliage shader enhancements onto MeshLambertMaterial:
 * - World-space high-frequency needle/bark micro-breakup (kills flat smooth faces!).
 * - Subtle cool moonlit rim sheen strictly on upper & moon-facing branch tips.
 * - Gentle quiet wind sway on upper tree crowns (zero extra draw calls / zero loops).
 */
function enhanceForestMaterial(
  mat: THREE.MeshLambertMaterial,
  moonDir: THREE.Vector3,
  uniformsRef: { uTime: { value: number } },
  isTree: boolean,
): void {
  const moonLitDir = moonDir.clone().normalize();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniformsRef.uTime;
    shader.uniforms.uMoonDir = { value: moonLitDir };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        varying vec3 vFoliageWorldPos;
        varying vec3 vFoliageWorldNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        isTree
          ? `#include <begin_vertex>
          float hFactor = smoothstep(2.5, 19.0, position.y);
          float instSeed = 0.0;
          #ifdef USE_INSTANCING
            instSeed = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
          #endif
          transformed.x += sin(uTime * 0.85 + instSeed) * 0.16 * hFactor;
          transformed.z += cos(uTime * 0.68 + instSeed * 1.3) * 0.11 * hFactor;`
          : '#include <begin_vertex>',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 fwp = vec4(transformed, 1.0);
        vec3 fwn = objectNormal;
        #ifdef USE_INSTANCING
          fwp = instanceMatrix * fwp;
          fwn = mat3(instanceMatrix) * fwn;
        #endif
        vFoliageWorldPos = (modelMatrix * fwp).xyz;
        vFoliageWorldNorm = normalize(mat3(modelMatrix) * fwn);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uMoonDir;
        varying vec3 vFoliageWorldPos;
        varying vec3 vFoliageWorldNorm;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Procedural needle/bark breakup avoids flat uniform polygon triangles.
        float grain = sin(vFoliageWorldPos.x * 2.7 + vFoliageWorldPos.z * 2.3)
                    * cos(vFoliageWorldPos.y * 3.9 - vFoliageWorldPos.x * 1.9);
        diffuseColor.rgb *= (0.88 + grain * 0.16);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `// Subtle moonlit silver-pine sheen strictly on upward / moon-facing branch crests.
        float moonTop = smoothstep(0.18, 0.92, vFoliageWorldNorm.y);
        float moonFace = pow(max(dot(vFoliageWorldNorm, uMoonDir), 0.0), 2.5);
        gl_FragColor.rgb += vec3(0.055, 0.088, 0.118) * moonTop * (0.35 + moonFace * 0.95);
        #include <dithering_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => (isTree ? 'night-drive-tree-v1' : 'night-drive-shrub-v1');
}

export interface SharedForestAssets {
  pineAGeometry: THREE.BufferGeometry;
  pineBGeometry: THREE.BufferGeometry;
  pineCGeometry: THREE.BufferGeometry;
  pineDGeometry: THREE.BufferGeometry;
  pineFarGeometry: THREE.BufferGeometry;
  bushGeometry: THREE.BufferGeometry;
  rockGeometry: THREE.BufferGeometry;
  treeMaterial: THREE.MeshLambertMaterial;
  bushMaterial: THREE.MeshLambertMaterial;
  rockMaterial: THREE.MeshLambertMaterial;
  update(dt: number): void;
  dispose(): void;
}

/**
 * Rich Pacific-Northwest evergreens with scalloped drooping bough whorls,
 * baked inner-crown ambient occlusion, fluted bark trunks, wind sway, and moonlit edge sheen.
 */
export function createSharedForestAssets(moonDir: THREE.Vector3 = new THREE.Vector3(0.2, 0.3, -0.93)): SharedForestAssets {
  // Variant A: tall cathedral Douglas fir (7 overlapping drooping scalloped bough whorls)
  const pineAGeometry = buildEvergreenSpecies(
    1103,
    { rTop: 0.16, rBot: 0.44, height: 15.5, leanX: 0.25, leanZ: -0.12, color: '#33251b' },
    [
      { r: 3.7, h: 3.6, y: 5.2, lobes: 7, droop: 0.95, tip: '#163026', core: '#07120e' },
      { r: 3.3, h: 3.4, y: 7.5, lobes: 6, droop: 0.85, tip: '#19352b', core: '#081510' },
      { r: 2.9, h: 3.3, y: 9.7, lobes: 6, droop: 0.78, tip: '#1c3b30', core: '#0a1813' },
      { r: 2.45, h: 3.2, y: 11.9, lobes: 6, droop: 0.65, tip: '#204237', core: '#0c1d17' },
      { r: 1.95, h: 3.0, y: 14.0, lobes: 5, droop: 0.52, tip: '#254b3f', core: '#0f231d' },
      { r: 1.40, h: 2.9, y: 16.0, lobes: 5, droop: 0.42, tip: '#2b5549', core: '#122a23' },
      { r: 0.82, h: 2.7, y: 17.9, lobes: 5, droop: 0.26, tip: '#346158', core: '#17342c' },
    ],
  );

  // Variant B: dense shaggy lower spruce (reaches low to close visual ground gaps between trunks!)
  const pineBGeometry = buildEvergreenSpecies(
    2207,
    { rTop: 0.14, rBot: 0.38, height: 12.8, leanX: -0.18, leanZ: 0.20, color: '#2b2017' },
    [
      { r: 3.6, h: 3.2, y: 2.4, lobes: 7, droop: 1.05, tip: '#13281f', core: '#060f0c' },
      { r: 3.2, h: 3.1, y: 4.5, lobes: 7, droop: 0.92, tip: '#162f25', core: '#07130e' },
      { r: 2.75, h: 3.0, y: 6.7, lobes: 6, droop: 0.80, tip: '#1a362b', core: '#091712' },
      { r: 2.25, h: 2.9, y: 8.8, lobes: 6, droop: 0.66, tip: '#1f3f34', core: '#0c1c16' },
      { r: 1.72, h: 2.7, y: 10.9, lobes: 5, droop: 0.50, tip: '#254a3f', core: '#0f231c' },
      { r: 1.05, h: 2.7, y: 12.8, lobes: 5, droop: 0.34, tip: '#2f594f', core: '#152e27' },
    ],
  );

  // Variant C: wide ancient Pacific cedar / pine (asymmetrical broad boughs)
  const pineCGeometry = buildEvergreenSpecies(
    3319,
    { rTop: 0.22, rBot: 0.52, height: 16.0, leanX: 0.15, leanZ: 0.28, color: '#35261b' },
    [
      { r: 4.3, h: 3.8, y: 6.4, lobes: 8, droop: 1.15, tip: '#152d24', core: '#06110d', ox: 0.28 },
      { r: 3.7, h: 3.5, y: 9.0, lobes: 7, droop: 0.95, tip: '#1a372c', core: '#081611', oz: -0.22 },
      { r: 3.0, h: 3.3, y: 11.6, lobes: 7, droop: 0.82, tip: '#204136', core: '#0b1b15', ox: -0.18 },
      { r: 2.25, h: 3.1, y: 14.1, lobes: 6, droop: 0.62, tip: '#274c41', core: '#0e221b', oz: 0.15 },
      { r: 1.35, h: 3.0, y: 16.3, lobes: 5, droop: 0.42, tip: '#305a50', core: '#142d26' },
    ],
  );

  // Variant D: tall windswept alpine fir (feathery asymmetric tufts breaking skyline rhythm)
  const pineDGeometry = buildEvergreenSpecies(
    4423,
    { rTop: 0.12, rBot: 0.36, height: 18.0, leanX: -0.32, leanZ: -0.22, color: '#2a1f16' },
    [
      { r: 2.9, h: 3.1, y: 6.8, lobes: 6, droop: 0.88, tip: '#152f26', core: '#07120e', ox: 0.30, oz: -0.16 },
      { r: 2.4, h: 3.0, y: 9.7, lobes: 6, droop: 0.76, tip: '#1a372d', core: '#091712', ox: -0.24, oz: 0.20 },
      { r: 1.95, h: 2.8, y: 12.4, lobes: 5, droop: 0.64, tip: '#1f4137', core: '#0c1c16', ox: 0.18, oz: 0.12 },
      { r: 1.50, h: 2.7, y: 15.0, lobes: 5, droop: 0.48, tip: '#264d42', core: '#10241d', ox: -0.12, oz: -0.08 },
      { r: 1.00, h: 2.6, y: 17.4, lobes: 5, droop: 0.34, tip: '#2f5a50', core: '#152f28' },
      { r: 0.58, h: 2.5, y: 19.6, lobes: 4, droop: 0.20, tip: '#38685e', core: '#1a3931' },
    ],
  );

  // Lightweight far-distance pine silhouette (~80% fewer triangles) for segments > 200 m away.
  const pineFarGeometry = buildEvergreenSpecies(
    9013,
    { rTop: 0.14, rBot: 0.42, height: 11.5, leanX: 0, leanZ: 0, color: '#1b1613' },
    [
      { r: 3.1, h: 4.8, y: 4.6, lobes: 4, droop: 0.1, tip: '#18362e', core: '#091812' },
      { r: 2.25, h: 4.6, y: 8.6, lobes: 4, droop: 0.08, tip: '#1d4036', core: '#0b1e17' },
      { r: 1.3, h: 4.2, y: 12.2, lobes: 3, droop: 0.05, tip: '#244c40', core: '#0e241c' },
    ],
  );

  // Organic multi-lobed roadside fern/shrub cluster with baked bottom-to-top AO
  const bushRand = createRng(5501);
  const bushParts: Array<{ geometry: THREE.BufferGeometry; color: THREE.Color }> = [];
  const bushOverrides: Array<Float32Array | null> = [];
  const bushClusters = [
    [0, 0.52, 0, 1.05, '#193528'],
    [-0.68, 0.38, 0.34, 0.78, '#1e3e2f'],
    [0.64, 0.40, -0.28, 0.82, '#142b20'],
    [0.12, 0.36, 0.62, 0.68, '#1c392b'],
  ] as const;
  for (const [ox, oy, oz, rad, colHex] of bushClusters) {
    const s = new THREE.IcosahedronGeometry(rad, 1);
    const pos = s.attributes.position!;
    const vCols = new Float32Array(pos.count * 3);
    const c = new THREE.Color(colHex);
    for (let i = 0; i < pos.count; i += 1) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const jitter = 0.76 + bushRand() * 0.46;
      pos.setXYZ(i, vx * 1.18 * jitter + ox, Math.max(0.02, vy * 0.72 * jitter + oy), vz * 1.08 * jitter + oz);
      const ao = 0.45 + 0.68 * Math.min(1, Math.max(0, (vy / rad + 1) * 0.5));
      vCols[i * 3] = c.r * ao;
      vCols[i * 3 + 1] = c.g * ao;
      vCols[i * 3 + 2] = c.b * ao;
    }
    s.computeVertexNormals();
    bushParts.push({ geometry: s, color: new THREE.Color('#ffffff') });
    bushOverrides.push(vCols);
  }
  const bushGeometry = mergeColoredParts(bushParts, bushOverrides);

  // Weathered low angular mossy boulder
  const rockRand = createRng(6607);
  const rockGeometry = new THREE.IcosahedronGeometry(1.1, 1);
  const rPos = rockGeometry.attributes.position!;
  for (let i = 0; i < rPos.count; i += 1) {
    const j = 0.78 + rockRand() * 0.38;
    rPos.setXYZ(i, rPos.getX(i) * 1.25 * j, rPos.getY(i) * 0.65 * j, rPos.getZ(i) * 1.05 * j);
  }
  rockGeometry.computeVertexNormals();

  const sharedUniforms = { uTime: { value: 0 } };
  const treeMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  const bushMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  const rockMaterial = new THREE.MeshLambertMaterial({ color: '#2b3442' });

  enhanceForestMaterial(treeMaterial, moonDir, sharedUniforms, true);
  enhanceForestMaterial(bushMaterial, moonDir, sharedUniforms, false);

  return {
    pineAGeometry,
    pineBGeometry,
    pineCGeometry,
    pineDGeometry,
    pineFarGeometry,
    bushGeometry,
    rockGeometry,
    treeMaterial,
    bushMaterial,
    rockMaterial,
    update(dt: number) {
      sharedUniforms.uTime.value += dt;
    },
    dispose() {
      pineAGeometry.dispose();
      pineBGeometry.dispose();
      pineCGeometry.dispose();
      pineDGeometry.dispose();
      pineFarGeometry.dispose();
      bushGeometry.dispose();
      rockGeometry.dispose();
      treeMaterial.dispose();
      bushMaterial.dispose();
      rockMaterial.dispose();
    },
  };
}
