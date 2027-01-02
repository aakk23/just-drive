import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  DEFAULT_PLAYER_CAR_COLOR,
  PLAYER_CAR_COLOR_MAP,
  hexToRgbBytes,
  isExactPlayerPaintMaterialName,
  type PlayerCarColorId,
} from './vehicleColors.ts';

export interface LoadedGlbVehicle {
  root: THREE.Group;
  /** True when the GLB ships a full cockpit interior (hides procedural dashboard/hood). */
  hasInterior: boolean;
  /** Driver-eye cockpit anchor relative to VehicleVisuals.root (only used when hasInterior is true). */
  cockpitAnchorPos: THREE.Vector3 | null;
  /** Dedicated front-wheel steering pivot nodes [FL, FR, null, null]. */
  steerPivots: Array<THREE.Object3D | null>;
  /** Rolling wheel nodes [FL, FR, RL, RR]. */
  wheelNodes: Array<THREE.Object3D | null>;
  /** Nodes translated vertically for live suspension travel (includes calipers on Porsche rig). */
  suspensionGroups: Array<THREE.Object3D[]>;
  suspensionBaseYs: Array<number[]>;
  /** Runtime pivot wrapping the interior steering wheel mesh (if detected). */
  steeringWheelPivot: THREE.Object3D | null;
  /** Mirror glass meshes (`center`, `left`, `right`) prepared with clean rear-reflection UVs. */
  mirrorMeshes: THREE.Mesh[];
  /** Multiplier for wheel X-axis spin (+1 for -Z-forward rigs, -1 for rotated +Z-forward rigs). */
  spinSign: 1 | -1;
  /** Uniform scale applied to the loaded GLB model. */
  modelScale: number;
  setEnvMap(envMap: THREE.Texture | null): void;
  setMirrorTexture(texture: THREE.Texture | null): void;
  setBodyColor(colorId: PlayerCarColorId): void;
  setBrakeActive(braking: boolean, headlightsOn: boolean): void;
  handleContextRestored(): void;
  dispose(): void;
}

const DEFAULT_MODEL_URL = '/models/porsche_718.v2.glb';
const TARGET_VEHICLE_LENGTH_M = 4.45;
const EQUILIBRIUM_GROUND_OFFSET_M = -0.61; // Matches VehicleConfig equilibrium rayLength (tire bottom touches road).

const GENERIC_WHEEL_NAMES = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;
const MINT_WHEEL_NAMES = [
  'frontleftwheel',
  'frontrightwheel',
  'rearleftwheel',
  'rearrightwheel',
] as const;
const MINT_STEER_NAMES = ['frontleftsteer', 'frontrightsteer'] as const;

// Material names that receive the scoped moonlit PMREM envMap (avoiding heavy shaders on matte interior).
const REFLECTIVE_MAT_PATTERN = /^(carpaint|mirror|rims|breaks|material|realistic modern car)$/i;

/**
 * Generates a recoloured copy of the Porsche `CarPaint` UV atlas texture, replacing only
 * the body-paint red pixels while preserving every non-red swatch (black, grey, silver,
 * gold, blue, green, amber) pixel-for-pixel intact.
 */
function createRecoloredCarPaintTexture(
  origTex: THREE.Texture,
  targetHex: string,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const img = origTex.image as
    | HTMLImageElement
    | HTMLCanvasElement
    | ImageBitmap
    | { width?: number; height?: number }
    | null;
  const w = img && 'width' in img && typeof img.width === 'number' ? img.width : 0;
  const h = img && 'height' in img && typeof img.height === 'number' ? img.height : 0;
  if (!img || w <= 0 || h <= 0) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return null;
  }

  try {
    ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;
    const [tr, tg, tb] = hexToRgbBytes(targetHex);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      // Verified against porsche_718.glb PLTE: body reds are r>=120, g<=40, b<=40, r>3*g, r>3*b.
      // Excludes amber (161,84,1), muted grey-red (132,71,71), purple (135,4,185), yellow, green, silver.
      if (r >= 120 && g <= 40 && b <= 40 && r > g * 3 && r > b * 3) {
        const shade = Math.min(1.08, Math.max(0.65, r / 182));
        data[i] = Math.min(255, Math.round(tr * shade));
        data[i + 1] = Math.min(255, Math.round(tg * shade));
        data[i + 2] = Math.min(255, Math.round(tb * shade));
      }
    }

    ctx.putImageData(imageData, 0, 0);
  } catch {
    return null;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = origTex.flipY;
  tex.colorSpace = origTex.colorSpace;
  tex.wrapS = origTex.wrapS;
  tex.wrapT = origTex.wrapT;
  tex.minFilter = origTex.minFilter;
  tex.magFilter = origTex.magFilter;
  tex.anisotropy = origTex.anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads the primary vehicle GLB (`public/models/porsche_718.glb`) asynchronously without blocking
 * boot or failing the app if absent (PRD §3 Principle 8).
 *
 * Supports:
 * 1. 2019 Porsche 718 Boxster T (`_Ani_Wheel_*`, calipers, full interior + steering wheel + gauges).
 * 2. Mint.gg `+Z`-forward rigs (`FrontLeftSteer`..`RearRightWheel`).
 * 3. Generic `-Z`-forward rigs (`wheel_fl`..`wheel_rr`).
 */
export async function loadOptionalGlbVehicle(
  url: string = DEFAULT_MODEL_URL,
): Promise<LoadedGlbVehicle | null> {
  // Single GET fetch avoids an extra HEAD round-trip while still skipping SPA HTML fallbacks.
  let buffer: ArrayBuffer;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      return null;
    }
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('text/html')) {
      return null;
    }
    buffer = await res.arrayBuffer();
  } catch {
    return null;
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  try {
    await MeshoptDecoder.ready;
    const gltf = await loader.parseAsync(buffer, '');
    const model = gltf.scene;
    const wrapper = new THREE.Group();

    const steerPivots: Array<THREE.Object3D | null> = [null, null, null, null];
    const wheelNodes: Array<THREE.Object3D | null> = [null, null, null, null];
    const caliperNodes: Array<THREE.Object3D | null> = [null, null, null, null];
    const steeringParts: THREE.Object3D[] = [];
    const mirrorMeshes: THREE.Mesh[] = [];
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const envMaterials: THREE.MeshStandardMaterial[] = [];
    const lightMaterials: THREE.MeshStandardMaterial[] = [];
    const bodyPaintMaterials: Array<{
      mat: THREE.MeshStandardMaterial;
      origMap: THREE.Texture | null;
      origColor: THREE.Color;
      recoloredMaps: Map<PlayerCarColorId, THREE.CanvasTexture>;
    }> = [];
    let mirrorLiveMat: THREE.MeshBasicMaterial | null = null;

    let detectedPorscheRig = false;
    let detectedMintRig = false;

    const allObjects: THREE.Object3D[] = [];
    model.traverse((obj) => allObjects.push(obj));

    for (const obj of allObjects) {
      const lower = obj.name.toLowerCase();

      // Detect 2019 Porsche 718 Boxster T wheel & caliper nodes
      if (lower === '_ani_wheel_fl117') {
        wheelNodes[0] = obj;
        detectedPorscheRig = true;
      } else if (lower === '_ani_wheel_fr118') {
        wheelNodes[1] = obj;
        detectedPorscheRig = true;
      } else if (lower === '_ani_wheel_bl118') {
        wheelNodes[2] = obj;
        detectedPorscheRig = true;
      } else if (lower === '_sk_tyre_101_001_sk_tyre_101_dummy_material_0_011') {
        wheelNodes[3] = obj;
        detectedPorscheRig = true;
      } else if (lower === '_ani_wheel_caliper_fl18') {
        caliperNodes[0] = obj;
      } else if (lower === '_ani_wheel_caliper_fr19') {
        caliperNodes[1] = obj;
      } else if (lower === '_ani_wheel_caliper_bl18') {
        caliperNodes[2] = obj;
      } else if (lower === '_ani_wheel_caliper_br17') {
        caliperNodes[3] = obj;
      }

      // Collect Porsche interior steering wheel sub-nodes (excludes _dummy_material_6 cowl/wipers).
      if (
        lower.startsWith('_sk_body_bones_101_001_sk_body_bones_101_dummy_material_') &&
        !lower.includes('dummy_material_6') &&
        !lower.endsWith('_0') &&
        !lower.endsWith('_int_a_0') &&
        !lower.endsWith('_int_soft_0') &&
        !lower.endsWith('_int_plastic_0') &&
        !lower.endsWith('_int_mat_0') &&
        !lower.endsWith('_int_lether_0')
      ) {
        steeringParts.push(obj);
      }

      // Check Mint.gg rig naming
      if (!detectedPorscheRig) {
        for (let i = 0; i < MINT_STEER_NAMES.length; i += 1) {
          if (!steerPivots[i] && lower === MINT_STEER_NAMES[i]) {
            steerPivots[i] = obj;
            detectedMintRig = true;
          }
        }
        for (let i = 0; i < MINT_WHEEL_NAMES.length; i += 1) {
          if (!wheelNodes[i] && lower === MINT_WHEEL_NAMES[i]) {
            wheelNodes[i] = obj;
            detectedMintRig = true;
          }
        }
      }

      // Fallback generic naming
      if (!detectedPorscheRig && !detectedMintRig) {
        for (let i = 0; i < GENERIC_WHEEL_NAMES.length; i += 1) {
          if (!wheelNodes[i] && lower.includes(GENERIC_WHEEL_NAMES[i]!)) {
            wheelNodes[i] = obj;
          }
        }
      }

      if (obj instanceof THREE.Mesh) {
        geometries.push(obj.geometry);
        if (
          lower === '_sm_body_101_sm_body_101_dummy_material_0_027_mirror_0' ||
          lower === '_sm_sidemirror_l_101_sm_sidemirror_l_101_dummy_material_0_020_mirror_0' ||
          lower === '_sm_sidemirror_r_101_sm_sidemirror_r_101_dummy_material_0_021_mirror_0'
        ) {
          mirrorMeshes.push(obj);
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (materials.includes(m)) continue;
          materials.push(m);

          if (m instanceof THREE.MeshStandardMaterial) {
            const matName = m.name.trim();
            const isMatteGlass = matName === 'dummy_material_13' || matName === 'dummy_material_1_028';

            // CRITICAL PERF FIX: disable KHR_materials_transmission full-scene render pass!
            if (m instanceof THREE.MeshPhysicalMaterial && m.transmission > 0) {
              m.transmission = 0;
              m.transparent = true;
              m.opacity = 0.22;
              m.depthWrite = false;
              m.roughness = 0.14;
              m.metalness = 0.1;
            } else if (matName === 'dummy_material_1_028') {
              // Outer headlamp/taillight glass covers: keep clear so glowing LEDs shine through.
              m.transparent = true;
              m.opacity = 0.26;
              m.depthWrite = false;
            } else if (matName === 'dummy_material_13') {
              m.transparent = true;
              m.opacity = 0.22;
              m.depthWrite = false;
            } else if (isExactPlayerPaintMaterialName(matName)) {
              // Restrain ultra-mirror roughness (0.047) so moonlit highway stays silky, not blown out.
              m.roughness = Math.max(0.22, m.roughness);
              m.metalness = Math.max(0.35, m.metalness);
              bodyPaintMaterials.push({
                mat: m,
                origMap: m.map,
                origColor: m.color.clone(),
                recoloredMaps: new Map(),
              });
            } else if (matName === 'Light') {
              // Night-time illuminated Porsche LED headlights + taillight bar
              m.emissiveIntensity = 2.4;
              lightMaterials.push(m);
            } else if (matName === 'display') {
              // Crisp illuminated night-time Porsche gauge cluster & center screen
              m.emissiveIntensity = 1.65;
            } else if (matName === 'Eng_A') {
              m.emissiveIntensity = 0.15;
            }

            if (!isMatteGlass && REFLECTIVE_MAT_PATTERN.test(matName)) {
              envMaterials.push(m);
            }
          }
        }
      }
    }

    // For Porsche rig: wrap front wheels + calipers in dedicated runtime steer pivots so
    // brake calipers steer with the wheel assembly without spinning with the tire!
    if (detectedPorscheRig) {
      model.updateMatrixWorld(true);
      for (const i of [0, 1] as const) {
        const w = wheelNodes[i];
        const c = caliperNodes[i];
        if (!w || !w.parent) continue;
        const parent = w.parent;
        const pivot = new THREE.Group();
        pivot.name = i === 0 ? 'RuntimeSteerFL' : 'RuntimeSteerFR';
        pivot.position.copy(w.position);
        parent.add(pivot);

        // Move wheel & caliper into pivot centered at (0,0,0).
        w.position.set(0, 0, 0);
        pivot.add(w);
        if (c) {
          c.position.set(0, 0, 0);
          pivot.add(c);
        }
        steerPivots[i] = pivot;
      }
    }

    // Wrap Porsche steering wheel sub-parts in a centered pivot along steering-column angle.
    let steeringWheelPivot: THREE.Object3D | null = null;
    if (detectedPorscheRig && steeringParts.length > 0 && steeringParts[0]?.parent) {
      model.updateMatrixWorld(true);
      const swBox = new THREE.Box3();
      for (const sp of steeringParts) {
        swBox.expandByObject(sp);
      }
      const swCenter = new THREE.Vector3();
      swBox.getCenter(swCenter);
      const parent = steeringParts[0].parent;
      const localCenter = parent.worldToLocal(swCenter.clone());

      const pivot = new THREE.Group();
      pivot.name = 'RuntimeSteeringWheelPivot';
      pivot.position.copy(localCenter);
      parent.add(pivot);
      for (const sp of steeringParts) {
        sp.position.sub(localCenter);
        pivot.add(sp);
      }
      steeringWheelPivot = pivot;
    }

    const isPlusZForward = detectedPorscheRig || detectedMintRig;
    if (isPlusZForward) {
      model.rotation.y = Math.PI;
    }
    model.updateMatrixWorld(true);

    // Auto-scale to match physical chassis length (does NOT alter physics).
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const dominantLength = Math.max(size.z, size.x, 0.001);
    const modelScale = TARGET_VEHICLE_LENGTH_M / dominantLength;
    model.scale.setScalar(modelScale);
    model.updateMatrixWorld(true);

    // Center XZ and seat tire bottoms exactly on equilibrium road contact height (-0.61 m).
    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    model.position.set(
      -scaledCenter.x,
      -scaledBox.min.y + EQUILIBRIUM_GROUND_OFFSET_M,
      -scaledCenter.z,
    );
    model.updateMatrixWorld(true);

    // Record vertical suspension node lists (wheels + matching rear calipers).
    const suspensionGroups: Array<THREE.Object3D[]> = [[], [], [], []];
    const suspensionBaseYs: Array<number[]> = [[], [], [], []];
    for (let i = 0; i < 4; i += 1) {
      const list = suspensionGroups[i]!;
      const bases = suspensionBaseYs[i]!;
      if (i < 2 && steerPivots[i]) {
        list.push(steerPivots[i]!);
        bases.push(steerPivots[i]!.position.y);
      } else {
        if (wheelNodes[i]) {
          list.push(wheelNodes[i]!);
          bases.push(wheelNodes[i]!.position.y);
        }
        if (i >= 2 && caliperNodes[i]) {
          list.push(caliperNodes[i]!);
          bases.push(caliperNodes[i]!.position.y);
        }
      }
    }

    // Calibrated driver-eye anchor inside the Porsche 718 Boxster T cabin (wide road view, full gauges, clear of roof).
    let cockpitAnchorPos: THREE.Vector3 | null = null;
    if (detectedPorscheRig) {
      cockpitAnchorPos = new THREE.Vector3(-0.345, 0.41, 0.025);
    }

    wrapper.add(model);
    wrapper.updateMatrixWorld(true);

    // Remap Porsche mirror glass UVs cleanly onto the 1 shared rear-facing render target
    // (horizontal flip matches real mirrors; custom sub-crops avoid squashed aspect ratios!).
    if (detectedPorscheRig && mirrorMeshes.length > 0) {
      mirrorLiveMat = new THREE.MeshBasicMaterial({
        color: '#0e141f', // Dark night glass until live mirror texture is bound
        toneMapped: true,
      });
      materials.push(mirrorLiveMat);

      const tmpV = new THREE.Vector3();
      for (const mMesh of mirrorMeshes) {
        const lower = mMesh.name.toLowerCase();
        const isCenter = lower.includes('_sm_body_101_');
        const isLeft = lower.includes('sidemirror_l');
        const posAttr = mMesh.geometry.attributes.position;
        if (!posAttr) continue;

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        const xs = new Float32Array(posAttr.count);
        const ys = new Float32Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i += 1) {
          tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(mMesh.matrixWorld);
          xs[i] = tmpV.x;
          ys[i] = tmpV.y;
          if (tmpV.x < minX) minX = tmpV.x;
          if (tmpV.x > maxX) maxX = tmpV.x;
          if (tmpV.y < minY) minY = tmpV.y;
          if (tmpV.y > maxY) maxY = tmpV.y;
        }
        const spanX = Math.max(0.001, maxX - minX);
        const spanY = Math.max(0.001, maxY - minY);

        // Sub-crop bounds in rear-camera UV space (u=1 is driver-left, u=0 is driver-right!).
        const uMin = isCenter ? 0.14 : isLeft ? 0.48 : 0.02;
        const uMax = isCenter ? 0.86 : isLeft ? 0.98 : 0.52;
        const vMin = isCenter ? 0.30 : 0.16;
        const vMax = isCenter ? 0.72 : 0.86;

        const uvs = new Float32Array(posAttr.count * 2);
        for (let i = 0; i < posAttr.count; i += 1) {
          const tx = (xs[i]! - minX) / spanX; // 0 = left edge of glass, 1 = right edge
          const ty = (ys[i]! - minY) / spanY; // 0 = bottom edge, 1 = top edge
          // Real mirror horizontal flip: left edge shows driver-left (uMax), right edge shows uMin.
          uvs[i * 2] = uMax - tx * (uMax - uMin);
          uvs[i * 2 + 1] = vMin + ty * (vMax - vMin);
        }
        mMesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        mMesh.material = mirrorLiveMat;
      }
    }

    return {
      root: wrapper,
      hasInterior: detectedPorscheRig,
      cockpitAnchorPos,
      steerPivots,
      wheelNodes,
      suspensionGroups,
      suspensionBaseYs,
      steeringWheelPivot,
      mirrorMeshes,
      spinSign: isPlusZForward ? -1 : 1,
      modelScale,
      setEnvMap(envMap: THREE.Texture | null) {
        for (const m of envMaterials) {
          m.envMap = envMap;
          if (m.name === 'mirror') {
            m.envMapIntensity = envMap ? 0.22 : 0; // Night-dimmed mirrors (no daytime sky glow)
          } else if (m.name === 'CarPaint') {
            m.envMapIntensity = envMap ? 0.92 : 0;
          } else if (m.name === 'Realistic Modern Car') {
            m.color.set('#7a8ca4');
            m.envMapIntensity = envMap ? 0.72 : 0;
          } else {
            m.envMapIntensity = envMap ? 0.78 : 0;
          }
          m.needsUpdate = true;
        }
      },
      setMirrorTexture(texture: THREE.Texture | null) {
        if (!mirrorLiveMat) return;
        mirrorLiveMat.map = texture;
        // Dark auto-dimmed glass when live mirrors are disabled (avoids glaring solid #d4e2f5 white).
        mirrorLiveMat.color.set(texture ? '#d4e2f5' : '#0e141f');
        mirrorLiveMat.needsUpdate = true;
      },
      setBodyColor(colorId: PlayerCarColorId) {
        const spec = PLAYER_CAR_COLOR_MAP[colorId];
        for (const entry of bodyPaintMaterials) {
          if (colorId === DEFAULT_PLAYER_CAR_COLOR) {
            entry.mat.map = entry.origMap;
            entry.mat.color.copy(entry.origColor);
            entry.mat.needsUpdate = true;
            continue;
          }
          if (entry.origMap) {
            let recolored = entry.recoloredMaps.get(colorId);
            if (!recolored) {
              const built = createRecoloredCarPaintTexture(entry.origMap, spec.hex);
              if (built) {
                entry.recoloredMaps.set(colorId, built);
                recolored = built;
              }
            }
            if (recolored) {
              entry.mat.map = recolored;
              entry.mat.color.copy(entry.origColor);
              entry.mat.needsUpdate = true;
              continue;
            }
          }
          entry.mat.color.set(spec.hex);
          entry.mat.needsUpdate = true;
        }
      },
      setBrakeActive(braking: boolean, headlightsOn: boolean) {
        for (const lm of lightMaterials) {
          lm.emissiveIntensity = braking ? 3.8 : headlightsOn ? 2.4 : 0.9;
        }
      },
      handleContextRestored() {
        for (const entry of bodyPaintMaterials) {
          for (const tex of entry.recoloredMaps.values()) {
            tex.needsUpdate = true;
          }
        }
        for (const m of materials) {
          m.needsUpdate = true;
        }
      },
      dispose() {
        for (const entry of bodyPaintMaterials) {
          for (const tex of entry.recoloredMaps.values()) {
            tex.dispose();
          }
          entry.recoloredMaps.clear();
        }
        for (const g of geometries) {
          g.dispose();
        }
        for (const m of materials) {
          m.dispose();
        }
        wrapper.clear();
      },
    };
  } catch {
    return null;
  }
}
