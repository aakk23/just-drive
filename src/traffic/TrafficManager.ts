import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  createHeadlightCoronaTexture,
  createHeadlightGlowTexture,
  createTaillightHaloTexture,
} from '../environment/ProceduralTextures.ts';
import type { VehiclePassEvent } from '../audio/types.ts';
import {
  TRAFFIC_DENSITY_PRESETS,
  type TrafficDensityId,
} from '../state/graphicsSettings.ts';
import {
  TRAFFIC_CAR_COLOR_MAP,
  isExactTrafficPaintMaterialName,
  pickTrafficColor,
  type TrafficCarColorId,
} from '../vehicle/vehicleColors.ts';
import { createSeededRandom, type RoadSpline } from '../world/RoadSpline.ts';
import type { OriginRebaser } from '../world/OriginRebaser.ts';
import {
  DEFAULT_WORLD_SEED,
  LANE_WIDTH_M,
  SEGMENT_LENGTH_M,
  type RoadFrame,
  type Vec3,
} from '../world/types.ts';

export interface TrafficVehicleState {
  id: number;
  arcLengthS: number;
  direction: 1 | -1; // 1 = same direction (+lane), -1 = oncoming (-lane)
  laneOffset: number;
  speedMs: number;
  impactedTimer: number; // > 0 after player collision so physics drives spin/deflection
  colorId: TrafficCarColorId;
}

export interface TrafficColliderTargetInput {
  id: number;
  spawnPos: Vec3;
  spawnYaw: number;
  spawnVel: Vec3;
  targetPos: Vec3;
  targetYaw: number;
  targetPitch: number;
  targetVel: Vec3;
  targetYawRate: number;
  targetAccel: Vec3;
  driveEnabled: boolean;
}

export interface TrafficBodyStateInput {
  id: number;
  position: Vec3;
  yaw: number;
  linearVelocity: Vec3;
}

interface TrafficModelSpec {
  url: string;
  rotY: number; // Rotate model so nose faces -Z
  targetLengthM: number;
  frontZ: number; // Scaled front face Z (negative)
  rearZ: number; // Scaled rear face Z (positive)
  lightY: number;
  lightHalfX: number;
  rearLightY: number;
  rearLightHalfX: number;
}

interface LoadedTrafficTemplate {
  spec: TrafficModelSpec;
  scene: THREE.Group;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  envMaterials: THREE.MeshStandardMaterial[];
  paintMaterial: THREE.MeshStandardMaterial | null;
  paintVariantCache: Map<TrafficCarColorId, THREE.MeshStandardMaterial>;
}

/**
 * Replaces only references matching `basePaintMaterial` inside a cloned traffic vehicle
 * hierarchy with the cached per-colour material variant. Handles both single materials and
 * material arrays while leaving glass, lights, wheels, interior, and trim shared & untouched.
 */
export function applyTrafficPaintMaterial(
  root: THREE.Object3D,
  basePaintMaterial: THREE.MeshStandardMaterial,
  variantMaterial: THREE.MeshStandardMaterial,
): number {
  let replaced = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      let changed = false;
      const next = obj.material.map((m) => {
        if (m === basePaintMaterial) {
          changed = true;
          replaced += 1;
          return variantMaterial;
        }
        return m;
      });
      if (changed) {
        obj.material = next;
      }
    } else if (obj.material === basePaintMaterial) {
      obj.material = variantMaterial;
      replaced += 1;
    }
  });
  return replaced;
}

const TRAFFIC_MODEL_SPECS: readonly TrafficModelSpec[] = [
  {
    url: '/models/golf_mk1.v2.glb',
    rotY: Math.PI, // Measured in scene space: +Z forward (HeadLight at z=+0.018, TailLight at z=-0.017)
    targetLengthM: 3.85,
    frontZ: -1.89,
    rearZ: 1.89,
    lightY: 0.27,
    lightHalfX: 0.58,
    rearLightY: 0.30,
    rearLightHalfX: 0.51,
  },
  {
    url: '/models/golf_mk4.v2.glb',
    rotY: Math.PI, // Measured in scene space (after group1 transform): +Z forward (grille at z=+0.020, rear at z=-0.018)
    targetLengthM: 4.18,
    frontZ: -2.06,
    rearZ: 1.98,
    lightY: 0.31,
    lightHalfX: 0.66,
    rearLightY: 0.46,
    rearLightHalfX: 0.62,
  },
];

const DESPAWN_BEHIND_M = 360;
const DESPAWN_AHEAD_M = 1300;
const SAFE_FOLLOW_DIST_M = 24;
const MIN_GAP_M = 9.5;
const PLAYER_TOUCH_HOLD_M = 4.6;
const MIN_SPAWN_CLEARANCE_M = 48;
const HAZARD_CYCLE_S = 0.78;
const HAZARD_ON_S = 0.4;
const TRAFFIC_BODY_CENTER_OFFSET_Y = 0.66;

function wrapAngleRad(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function shortestYawLerp(a: number, b: number, t: number): number {
  return a + wrapAngleRad(b - a) * t;
}

/**
 * Rare ambient highway traffic powered by real dynamic Rapier rigid bodies (0–3 nearby)
 * and the user's Volkswagen Golf GTI Mk1 & Golf R32 Mk4 GLBs (with clean low-poly fallback).
 *
 * Uses soft radial corona glows & feathered beam textures (no boxy headlight planes!).
 */
export class TrafficManager {
  readonly group = new THREE.Group();
  private readonly spline: RoadSpline;
  private readonly rebaser: OriginRebaser;
  private readonly rand: () => number;

  private readonly bodyGeo: THREE.BoxGeometry;
  private readonly cabinGeo: THREE.BoxGeometry;
  private readonly coronaGeo: THREE.PlaneGeometry;
  private readonly tailHaloGeo: THREE.PlaneGeometry;
  private readonly hazardGeo: THREE.PlaneGeometry;
  private readonly beamGeo: THREE.PlaneGeometry;

  private readonly fallbackBodyMats = new Map<TrafficCarColorId, THREE.MeshLambertMaterial>();
  private readonly headCoronaTex: THREE.CanvasTexture | null;
  private readonly tailHaloTex: THREE.CanvasTexture | null;
  private readonly beamTex: THREE.CanvasTexture | null;
  private readonly headCoronaMat: THREE.MeshBasicMaterial;
  private readonly tailHaloMat: THREE.MeshBasicMaterial;
  private readonly hazardMat: THREE.MeshBasicMaterial;
  private readonly beamMat: THREE.MeshBasicMaterial;

  private readonly templates: LoadedTrafficTemplate[] = [];
  private envTexture: THREE.Texture | null = null;
  private loadStarted = false;
  private disposed = false;

  private readonly active: Array<{
    state: TrafficVehicleState;
    mesh: THREE.Group;
    hazardGroup: THREE.Group;
    hazardPhaseS: number;
    currentSpeedMs: number;
    blocked: boolean;
    ticksAlive: number;
    recoveryGraceTimer: number;
    impactCooldownS: number;
    prevVel: Vec3 | null;
    prevLongitudinal: number | null;
    passCooldownS: number;
  }> = [];
  private readonly frameCache = new Map<number, RoadFrame[]>();
  private nextId = 1;
  private nextSpawnAheadS = 260;
  private hazardClockS = 0;
  private lastSpawnedColor: TrafficCarColorId | null = null;
  private density: TrafficDensityId = 'rare';

  constructor(
    spline: RoadSpline,
    rebaser: OriginRebaser,
    worldSeed: number = DEFAULT_WORLD_SEED,
  ) {
    this.spline = spline;
    this.rebaser = rebaser;
    this.rand = createSeededRandom(worldSeed ^ 0x2c1b3c6d);

    this.bodyGeo = new THREE.BoxGeometry(1.76, 0.56, 4.15);
    this.cabinGeo = new THREE.BoxGeometry(1.52, 0.44, 1.95);
    this.coronaGeo = new THREE.PlaneGeometry(0.95, 0.95);
    this.tailHaloGeo = new THREE.PlaneGeometry(0.86, 0.36);
    this.hazardGeo = new THREE.PlaneGeometry(0.56, 0.56);
    this.beamGeo = new THREE.PlaneGeometry(7.2, 24);
    this.beamGeo.rotateX(-Math.PI / 2);

    const hasDom = typeof document !== 'undefined';
    this.headCoronaTex = hasDom ? createHeadlightCoronaTexture() : null;
    this.tailHaloTex = hasDom ? createTaillightHaloTexture() : null;
    this.beamTex = hasDom ? createHeadlightGlowTexture() : null;

    this.headCoronaMat = new THREE.MeshBasicMaterial({
      map: this.headCoronaTex,
      color: '#f2f7ff',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.tailHaloMat = new THREE.MeshBasicMaterial({
      map: this.tailHaloTex,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.hazardMat = new THREE.MeshBasicMaterial({
      map: this.headCoronaTex,
      color: '#ff9a1f',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beamMat = new THREE.MeshBasicMaterial({
      map: this.beamTex,
      color: '#dceaff',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  }

  get count(): number {
    return this.active.length;
  }

  setEnvMap(envMap: THREE.Texture | null): void {
    this.envTexture = envMap;
    for (const tpl of this.templates) {
      for (const m of tpl.envMaterials) {
        m.envMap = envMap;
        m.envMapIntensity = envMap ? 0.72 : 0;
        m.needsUpdate = true;
      }
      for (const m of tpl.paintVariantCache.values()) {
        m.envMap = envMap;
        m.envMapIntensity = envMap ? 0.72 : 0;
        m.needsUpdate = true;
      }
    }
  }

  async preloadModels(): Promise<void> {
    if (this.loadStarted || this.disposed || typeof fetch === 'undefined') return;
    this.loadStarted = true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    await MeshoptDecoder.ready;

    for (const spec of TRAFFIC_MODEL_SPECS) {
      try {
        // Single GET avoids redundant HEAD round-trip while rejecting SPA HTML fallbacks.
        const res = await fetch(spec.url);
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') ?? '').toLowerCase();
        if (ct.includes('text/html')) continue;
        const buffer = await res.arrayBuffer();

        const gltf = await loader.parseAsync(buffer, '');
        if (this.disposed) return;

        const model = gltf.scene;
        const wrapper = new THREE.Group();
        const geometries: THREE.BufferGeometry[] = [];
        const materials: THREE.Material[] = [];
        const envMaterials: THREE.MeshStandardMaterial[] = [];
        let paintMaterial: THREE.MeshStandardMaterial | null = null;

        model.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          geometries.push(obj.geometry);
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (materials.includes(m)) continue;
            materials.push(m);
            if (m instanceof THREE.MeshStandardMaterial) {
              const nm = m.name.toLowerCase();
              // Disable expensive KHR_materials_transmission full-scene render passes!
              if (m instanceof THREE.MeshPhysicalMaterial && m.transmission > 0) {
                m.transmission = 0;
                m.transparent = true;
                m.opacity = 0.28;
                m.depthWrite = false;
              } else if (nm.includes('glass') || nm.includes('window')) {
                m.transparent = true;
                m.opacity = 0.36;
                m.depthWrite = false;
              } else if (isExactTrafficPaintMaterialName(m.name)) {
                m.roughness = Math.max(0.26, m.roughness);
                m.envMap = this.envTexture;
                m.envMapIntensity = this.envTexture ? 0.72 : 0;
                envMaterials.push(m);
                paintMaterial = m;
              } else if (nm.includes('carpaint')) {
                m.roughness = Math.max(0.26, m.roughness);
                m.envMap = this.envTexture;
                m.envMapIntensity = this.envTexture ? 0.72 : 0;
                envMaterials.push(m);
              } else if (nm.includes('light')) {
                m.emissiveIntensity = Math.max(0.9, m.emissiveIntensity);
              }
            }
          }
        });

        model.rotation.y = spec.rotY;
        model.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const domLen = Math.max(size.z, size.x, 0.001);
        const scale = spec.targetLengthM / domLen;
        model.scale.setScalar(scale);
        model.updateMatrixWorld(true);

        const sBox = new THREE.Box3().setFromObject(model);
        const sCenter = new THREE.Vector3();
        sBox.getCenter(sCenter);
        // Ground tire bottom cleanly relative to traffic mesh origin (y = roadY + 0.34).
        model.position.set(-sCenter.x, -sBox.min.y - 0.34, -sCenter.z);

        wrapper.add(model);
        this.templates.push({
          spec,
          scene: wrapper,
          geometries,
          materials,
          envMaterials,
          paintMaterial,
          paintVariantCache: new Map(),
        });
        this.upgradeFallbackMeshes();
      } catch {
        // Keep graceful low-poly fallback if any traffic GLB fails to load.
      }
    }
  }

  getActiveStates(): TrafficVehicleState[] {
    return this.active.map((a) => ({ ...a.state }));
  }

  getColliderTargets(): TrafficColliderTargetInput[] {
    return this.active.map((a) => {
      const f = this.sampleFrameAtS(a.state.arcLengthS);
      const local = this.rebaser.toLocal({
        x: f.position.x + f.right.x * a.state.laneOffset,
        y: f.position.y + TRAFFIC_BODY_CENTER_OFFSET_Y,
        z: f.position.z + f.right.z * a.state.laneOffset,
      });
      const yaw = a.state.direction === 1 ? f.yaw : f.yaw + Math.PI;
      const targetPitch =
        Math.asin(Math.max(-0.22, Math.min(0.22, f.tangent.y))) * a.state.direction;
      const vx = f.tangent.x * a.state.direction * a.currentSpeedMs;
      const vy = f.tangent.y * a.state.direction * a.currentSpeedMs;
      const vz = f.tangent.z * a.state.direction * a.currentSpeedMs;
      const spawnVel = { x: vx, y: vy, z: vz };

      // Feedforward yaw-rate and centripetal acceleration keep dynamic cars locked to their lane
      // through tight Mountain Pass 180° hairpins without triggering false impact states.
      // When impacted or blocked by the player/another car ahead, disable bulldoze drive so it
      // waits calmly instead of pushing through obstacles.
      const driveActive = a.state.impactedTimer <= 0 && !a.blocked;
      const targetYawRate = driveActive ? f.curvature * a.state.direction * a.currentSpeedMs : 0;
      const centripetalMag = driveActive ? a.currentSpeedMs * a.currentSpeedMs * f.curvature : 0;
      const targetAccel: Vec3 = {
        x: -f.right.x * centripetalMag,
        y: 0,
        z: -f.right.z * centripetalMag,
      };

      return {
        id: a.state.id,
        spawnPos: local,
        spawnYaw: yaw,
        spawnVel,
        targetPos: local,
        targetYaw: yaw,
        targetPitch,
        targetVel: spawnVel,
        targetYawRate,
        targetAccel,
        driveEnabled: driveActive,
      };
    });
  }

  applyPhysicsStates(states: TrafficBodyStateInput[], dt: number): boolean {
    const byId = new Map<number, TrafficBodyStateInput>();
    for (const s of states) {
      byId.set(s.id, s);
    }

    let anyNewImpact = false;
    for (const entry of this.active) {
      const phys = byId.get(entry.state.id);
      if (!phys) continue;

      if (entry.recoveryGraceTimer > 0) {
        entry.recoveryGraceTimer = Math.max(0, entry.recoveryGraceTimer - dt);
      }
      if (entry.impactCooldownS > 0) {
        entry.impactCooldownS = Math.max(0, entry.impactCooldownS - dt);
      }

      const wasImpacted = entry.state.impactedTimer > 0;
      if (wasImpacted) {
        entry.state.impactedTimer = Math.max(0, entry.state.impactedTimer - dt);
        // When coasting ends, re-project arcLengthS to the vehicle's actual road position
        // so cars stay visible on the road (never pop out!) and smoothly resume their lane
        // without re-triggering impact SFX every 3.8 s.
        if (entry.state.impactedTimer === 0) {
          entry.state.arcLengthS = this.findNearestArcLength(
            entry.state.arcLengthS,
            phys.position,
          );
          entry.currentSpeedMs = 0;
          entry.recoveryGraceTimer = 2.6;
          entry.impactCooldownS = 2.6;
        }
      }

      const f = this.sampleFrameAtS(entry.state.arcLengthS);
      const targetLocal = this.rebaser.toLocal({
        x: f.position.x + f.right.x * entry.state.laneOffset,
        y: f.position.y + TRAFFIC_BODY_CENTER_OFFSET_Y,
        z: f.position.z + f.right.z * entry.state.laneOffset,
      });
      const targetYaw = entry.state.direction === 1 ? f.yaw : f.yaw + Math.PI;

      const distErr = Math.hypot(phys.position.x - targetLocal.x, phys.position.z - targetLocal.z);
      const yawErr = Math.abs(wrapAngleRad(phys.yaw - targetYaw));
      const deltaV = entry.prevVel
        ? Math.hypot(
            phys.linearVelocity.x - entry.prevVel.x,
            phys.linearVelocity.z - entry.prevVel.z,
          )
        : 0;

      // Only trigger impact release on a real new collision impulse (never during recovery,
      // calm blocked waiting, or sharp mountain U-turns!).
      const recovering = wasImpacted || entry.recoveryGraceTimer > 0;
      const hitDetected = recovering || entry.blocked
        ? !wasImpacted && entry.ticksAlive > 6 && deltaV > 4.8
        : distErr > 1.85 || yawErr > 0.35 || (entry.ticksAlive > 6 && deltaV > 3.2);

      if (hitDetected) {
        entry.state.impactedTimer = 3.8;
        if (entry.impactCooldownS <= 0) {
          anyNewImpact = true;
          entry.impactCooldownS = 1.6;
        }
      }

      entry.prevVel = {
        x: phys.linearVelocity.x,
        y: phys.linearVelocity.y,
        z: phys.linearVelocity.z,
      };
      entry.ticksAlive += 1;

      const slopePitch = Math.asin(Math.max(-0.22, Math.min(0.22, f.tangent.y))) * entry.state.direction;
      const meshY =
        wasImpacted || entry.recoveryGraceTimer > 0 || entry.blocked
          ? phys.position.y - (TRAFFIC_BODY_CENTER_OFFSET_Y - 0.34)
          : f.position.y + this.rebaser.offset.y + 0.34;
      entry.mesh.position.set(phys.position.x, meshY, phys.position.z);
      entry.mesh.rotation.order = 'YXZ';
      entry.mesh.rotation.y = phys.yaw;
      entry.mesh.rotation.x = slopePitch;
      this.updateHazardVisuals(entry);
    }

    return anyNewImpact;
  }

  getDensity(): TrafficDensityId {
    return this.density;
  }

  setDensity(density: TrafficDensityId): void {
    const prev = TRAFFIC_DENSITY_PRESETS[this.density];
    this.density = density;
    const cfg = TRAFFIC_DENSITY_PRESETS[density];
    if (cfg.maxVehicles === 0) {
      this.reset();
      return;
    }
    // Trim excess vehicles immediately when lowering density.
    while (this.active.length > cfg.maxVehicles) {
      const removed = this.active.pop()!;
      this.group.remove(removed.mesh);
    }
    // Tighten upcoming spawn gap immediately when increasing density.
    if (cfg.maxVehicles > prev.maxVehicles) {
      this.nextSpawnAheadS = Math.min(this.nextSpawnAheadS, cfg.minSpawnGapS);
    }
  }

  update(dt: number, playerSegmentIndex: number, playerLocalPos: Vec3): void {
    this.hazardClockS += Math.max(0, dt);
    const playerApproxS = playerSegmentIndex * SEGMENT_LENGTH_M + 80;
    const cfg = TRAFFIC_DENSITY_PRESETS[this.density];

    // Advance each non-impacted vehicle using safe car-following spacing so faster AI cars
    // never rear-end slower ones in Heavy traffic (zero pile-ups on either scenery).
    const sorted = [...this.active];
    for (let i = this.active.length - 1; i >= 0; i -= 1) {
      const entry = this.active[i]!;
      if (entry.state.impactedTimer <= 0) {
        let targetSpeed = entry.state.speedMs;
        // Gently moderate speed through tight Mountain Pass switchbacks for natural cruising & rail margin.
        const absCurv = Math.abs(this.spline.curvatureAt(entry.state.arcLengthS));
        if (absCurv > 0.008) {
          targetSpeed = Math.min(targetSpeed, 11.5);
        }
        let nearestGap = Infinity;
        let leadSpeed = entry.state.speedMs;
        const f = this.sampleFrameAtS(entry.state.arcLengthS);
        const fwdX = f.tangent.x * entry.state.direction;
        const fwdZ = f.tangent.z * entry.state.direction;
        const rx = f.right.x;
        const rz = f.right.z;
        const ex = entry.mesh.position.x;
        const ey = entry.mesh.position.y;
        const ez = entry.mesh.position.z;

        // 1. Yield to the player car when it blocks this traffic car's lane ahead (or is pressed
        // right against a recovering car). Normal adjacent-lane separation is ~3.6 m > 2.9 m,
        // so oncoming traffic keeps cruising smoothly past you when you stay in your lane.
        const pdx = playerLocalPos.x - ex;
        const pdy = Math.abs(playerLocalPos.y - ey);
        const pdz = playerLocalPos.z - ez;
        let playerTouching = false;
        if (pdy < 3.5) {
          const pForward = pdx * fwdX + pdz * fwdZ;
          const pLateral = Math.abs(pdx * rx + pdz * rz);
          const pDist = Math.hypot(pdx, pdz);
          if (entry.recoveryGraceTimer > 0 && pDist < PLAYER_TOUCH_HOLD_M) {
            playerTouching = true;
          }
          if (pForward > 0 && pForward < SAFE_FOLLOW_DIST_M && pLateral < 2.9) {
            if (pForward < nearestGap) {
              nearestGap = pForward;
              leadSpeed = 0;
            }
          }
        }

        // 2. Yield to other traffic cars ahead in the same lane OR any crashed/stopped car
        // overlapping physically across this lane (even if spun from the opposite direction).
        for (const other of sorted) {
          if (other === entry) continue;
          if (other.state.direction === entry.state.direction) {
            const gap = (other.state.arcLengthS - entry.state.arcLengthS) * entry.state.direction;
            if (gap > 0 && gap < nearestGap) {
              nearestGap = gap;
              leadSpeed =
                other.state.impactedTimer > 0 || other.blocked ? 0 : other.currentSpeedMs;
            }
          } else {
            // Check physical cross-lane overlap for stopped/impacted opposing cars.
            const odx = other.mesh.position.x - ex;
            const ody = Math.abs(other.mesh.position.y - ey);
            const odz = other.mesh.position.z - ez;
            if (ody < 3.5) {
              const oForward = odx * fwdX + odz * fwdZ;
              const oLateral = Math.abs(odx * rx + odz * rz);
              if (
                oForward > 0 &&
                oForward < SAFE_FOLLOW_DIST_M &&
                oLateral < 2.9 &&
                (other.state.impactedTimer > 0 || other.blocked || other.currentSpeedMs < 2)
              ) {
                if (oForward < nearestGap) {
                  nearestGap = oForward;
                  leadSpeed = 0;
                }
              }
            }
          }
        }

        const isHardBlocked = playerTouching || nearestGap < MIN_GAP_M;
        entry.blocked = isHardBlocked;
        if (isHardBlocked) {
          entry.currentSpeedMs = Math.max(0, entry.currentSpeedMs - dt * 18);
        } else if (nearestGap < SAFE_FOLLOW_DIST_M) {
          const t = (nearestGap - MIN_GAP_M) / (SAFE_FOLLOW_DIST_M - MIN_GAP_M);
          targetSpeed = Math.min(entry.state.speedMs, leadSpeed * (0.45 + 0.55 * t));
          entry.currentSpeedMs += (targetSpeed - entry.currentSpeedMs) * Math.min(1, dt * 6);
        } else {
          entry.currentSpeedMs += (targetSpeed - entry.currentSpeedMs) * Math.min(1, dt * 6);
        }

        // Only advance target position along the spline when not actively blocked.
        if (!isHardBlocked) {
          entry.state.arcLengthS += entry.state.direction * entry.currentSpeedMs * dt;
        }
      } else {
        entry.blocked = true;
      }

      const deltaS = entry.state.arcLengthS - playerApproxS;
      if (deltaS < -DESPAWN_BEHIND_M || deltaS > DESPAWN_AHEAD_M || entry.state.arcLengthS < -180) {
        this.group.remove(entry.mesh);
        this.active.splice(i, 1);
        continue;
      }

      if (entry.state.impactedTimer <= 0 && !entry.blocked) {
        this.placeMeshAtArcLength(entry.mesh, entry.state);
      }
      this.updateHazardVisuals(entry);
    }

    if (this.active.length < cfg.maxVehicles && playerApproxS + 520 >= this.nextSpawnAheadS) {
      const preferredDir: 1 | -1 = this.rand() < 0.62 ? -1 : 1;
      const spawnS = Math.max(
        playerApproxS + (cfg.maxVehicles > 3 ? 340 : 460),
        this.nextSpawnAheadS,
      );

      const isLaneClear = (dir: 1 | -1): boolean =>
        this.active.every(
          (other) =>
            other.state.direction !== dir ||
            Math.abs(other.state.arcLengthS - spawnS) >= MIN_SPAWN_CLEARANCE_M,
        );

      let direction: 1 | -1 | null = null;
      if (isLaneClear(preferredDir)) {
        direction = preferredDir;
      } else if (isLaneClear(preferredDir === -1 ? 1 : -1)) {
        direction = preferredDir === -1 ? 1 : -1;
      }

      if (direction === null) {
        this.nextSpawnAheadS = spawnS + 55;
      } else {
        const laneOffset = direction === -1 ? -LANE_WIDTH_M * 0.5 : LANE_WIDTH_M * 0.5;
        const isMountain = this.spline.getScenery() === 'mountain_pass';
        const speedMs = isMountain
          ? direction === -1
            ? 11 + this.rand() * 4
            : 12 + this.rand() * 4
          : direction === -1
            ? 20 + this.rand() * 8
            : 21 + this.rand() * 5;

        // Avoid repeating immediately adjacent vehicle colours whenever practical.
        const avoidColors = new Set<TrafficCarColorId>();
        if (this.lastSpawnedColor !== null) {
          avoidColors.add(this.lastSpawnedColor);
        }
        for (const other of this.active) {
          if (Math.abs(other.state.arcLengthS - spawnS) < 250) {
            avoidColors.add(other.state.colorId);
          }
        }
        const colorId = pickTrafficColor(this.rand, avoidColors);
        this.lastSpawnedColor = colorId;

        const state: TrafficVehicleState = {
          id: this.nextId++,
          arcLengthS: spawnS,
          direction,
          laneOffset,
          speedMs,
          impactedTimer: 0,
          colorId,
        };
        const { group: mesh, hazardGroup } = this.createVehicleMesh(direction, colorId);
        this.placeMeshAtArcLength(mesh, state);
        this.group.add(mesh);
        const initialSpeedMs =
          Math.abs(this.spline.curvatureAt(spawnS)) > 0.008 ? Math.min(speedMs, 11.5) : speedMs;
        this.active.push({
          state,
          mesh,
          hazardGroup,
          hazardPhaseS: this.rand() * HAZARD_CYCLE_S,
          currentSpeedMs: initialSpeedMs,
          blocked: false,
          ticksAlive: 0,
          recoveryGraceTimer: 0,
          impactCooldownS: 0,
          prevVel: null,
          prevLongitudinal: null,
          passCooldownS: 0,
        });

        this.nextSpawnAheadS =
          spawnS + cfg.minSpawnGapS + this.rand() * (cfg.maxSpawnGapS - cfg.minSpawnGapS);
      }
    }

    void playerLocalPos;
  }

  applyRebaseShift(delta: Vec3): void {
    for (const entry of this.active) {
      entry.mesh.position.x += delta.x;
      entry.mesh.position.y += delta.y;
      entry.mesh.position.z += delta.z;
    }
  }

  handleContextRestored(): void {
    if (this.headCoronaTex) this.headCoronaTex.needsUpdate = true;
    if (this.tailHaloTex) this.tailHaloTex.needsUpdate = true;
    if (this.beamTex) this.beamTex.needsUpdate = true;
    this.headCoronaMat.needsUpdate = true;
    this.tailHaloMat.needsUpdate = true;
    this.hazardMat.needsUpdate = true;
    this.beamMat.needsUpdate = true;
    for (const m of this.fallbackBodyMats.values()) {
      m.needsUpdate = true;
    }
    for (const tpl of this.templates) {
      for (const m of tpl.materials) m.needsUpdate = true;
      for (const m of tpl.paintVariantCache.values()) m.needsUpdate = true;
    }
  }

  /**
   * Detects oncoming pass-bys and same-direction overtakes relative to the player,
   * firing slightly ahead of exact door-to-door crossing so the Doppler whoosh peaks on alignment.
   */
  detectPassEvents(
    playerLocalPos: Vec3,
    playerHeadingRad: number,
    dt: number,
  ): VehiclePassEvent[] {
    const events: VehiclePassEvent[] = [];
    if (dt <= 0 || this.active.length === 0) {
      return events;
    }

    const fx = -Math.sin(playerHeadingRad);
    const fz = -Math.cos(playerHeadingRad);
    const rx = Math.cos(playerHeadingRad);
    const rz = -Math.sin(playerHeadingRad);

    for (const entry of this.active) {
      if (entry.passCooldownS > 0) {
        entry.passCooldownS = Math.max(0, entry.passCooldownS - dt);
      }

      const p = entry.mesh.position;
      const dx = p.x - playerLocalPos.x;
      const dy = Math.abs(p.y - playerLocalPos.y);
      const dz = p.z - playerLocalPos.z;
      const longitudinal = dx * fx + dz * fz;
      const lateral = dx * rx + dz * rz;

      if (Math.abs(longitudinal) > 35) {
        entry.passCooldownS = 0;
      }

      const prevLong = entry.prevLongitudinal;
      entry.prevLongitudinal = longitudinal;

      if (prevLong === null || entry.state.impactedTimer > 0 || entry.passCooldownS > 0) {
        continue;
      }
      if (Math.abs(longitudinal - prevLong) > 25) {
        continue;
      }
      if (dy > 4.5 || Math.abs(lateral) > 12) {
        continue;
      }

      const closingSpeed = (prevLong - longitudinal) / dt; // + when closing from ahead
      const relSpeedMs = Math.abs(closingSpeed);
      const approachingFromAhead = prevLong > 0 && closingSpeed > 4;
      const approachingFromBehind = prevLong < 0 && closingSpeed < -4;
      const crossed =
        (prevLong > 0 && longitudinal <= 0) || (prevLong < 0 && longitudinal >= 0);

      const leadAhead = Math.min(14, Math.max(4, relSpeedMs * 0.28));
      const leadBehind = Math.min(11, Math.max(3.5, relSpeedMs * 0.26));
      const trigger =
        crossed ||
        (approachingFromAhead && longitudinal <= leadAhead) ||
        (approachingFromBehind && -longitudinal <= leadBehind);

      if (!trigger || relSpeedMs < 4) {
        continue;
      }

      entry.passCooldownS = 3.0;
      const pan = Math.min(1, Math.max(-1, lateral / 7.5));
      const distFactor = Math.min(1, Math.max(0.25, 1 - (Math.abs(lateral) - 2.0) / 10.5));
      const speedFactor = Math.min(1, Math.max(0.35, relSpeedMs / 36));
      events.push({
        pan,
        intensity: distFactor * speedFactor,
        relativeSpeedMs: Math.min(70, relSpeedMs),
        kind: entry.state.direction === -1 ? 'oncoming' : 'overtake',
      });
    }

    return events;
  }

  clearNear(localPos: Vec3, radiusM = 20): void {
    const rSq = radiusM * radiusM;
    for (let i = this.active.length - 1; i >= 0; i -= 1) {
      const entry = this.active[i]!;
      const p = entry.mesh.position;
      const dx = p.x - localPos.x;
      const dy = p.y - localPos.y;
      const dz = p.z - localPos.z;
      if (Math.abs(dy) < 6 && dx * dx + dz * dz <= rSq) {
        this.group.remove(entry.mesh);
        this.active.splice(i, 1);
      }
    }
  }

  reset(): void {
    for (const entry of this.active) {
      this.group.remove(entry.mesh);
    }
    this.active.length = 0;
    this.frameCache.clear();
    this.nextSpawnAheadS = 260;
    this.hazardClockS = 0;
    this.lastSpawnedColor = null;
  }

  dispose(): void {
    this.disposed = true;
    this.reset();
    for (const tpl of this.templates) {
      for (const g of tpl.geometries) g.dispose();
      for (const m of tpl.materials) m.dispose();
      for (const m of tpl.paintVariantCache.values()) m.dispose();
      tpl.paintVariantCache.clear();
      tpl.scene.clear();
    }
    this.templates.length = 0;
    for (const m of this.fallbackBodyMats.values()) {
      m.dispose();
    }
    this.fallbackBodyMats.clear();
    this.bodyGeo.dispose();
    this.cabinGeo.dispose();
    this.coronaGeo.dispose();
    this.tailHaloGeo.dispose();
    this.hazardGeo.dispose();
    this.beamGeo.dispose();
    this.headCoronaTex?.dispose();
    this.tailHaloTex?.dispose();
    this.beamTex?.dispose();
    this.headCoronaMat.dispose();
    this.tailHaloMat.dispose();
    this.hazardMat.dispose();
    this.beamMat.dispose();
    this.group.clear();
  }

  private findNearestArcLength(approxS: number, localPos: Vec3): number {
    let bestS = approxS;
    let bestDistSq = Infinity;
    for (let offset = -36; offset <= 36; offset += 2) {
      const candidateS = approxS + offset;
      const f = this.sampleFrameAtS(candidateS);
      const local = this.rebaser.toLocal(f.position);
      const dx = local.x - localPos.x;
      const dz = local.z - localPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestS = candidateS;
      }
    }
    return bestS;
  }

  private sampleFrameAtS(s: number): RoadFrame {
    const segIdx = Math.floor(s / SEGMENT_LENGTH_M);
    let frames = this.frameCache.get(segIdx);
    if (!frames) {
      frames = this.spline.sampleSegmentFrames(segIdx);
      this.frameCache.set(segIdx, frames);
      if (this.frameCache.size > 14) {
        const oldestKey = this.frameCache.keys().next().value;
        if (oldestKey !== undefined) {
          this.frameCache.delete(oldestKey);
        }
      }
    }
    const localS = s - segIdx * SEGMENT_LENGTH_M;
    const t = Math.max(0, Math.min(1, localS / SEGMENT_LENGTH_M));
    const idxF = t * (frames.length - 1);
    const i0 = Math.floor(idxF);
    const i1 = Math.min(frames.length - 1, i0 + 1);
    const frac = idxF - i0;
    const a = frames[i0]!;
    const b = frames[i1]!;

    return {
      s,
      position: {
        x: a.position.x + (b.position.x - a.position.x) * frac,
        y: a.position.y + (b.position.y - a.position.y) * frac,
        z: a.position.z + (b.position.z - a.position.z) * frac,
      },
      tangent: {
        x: a.tangent.x + (b.tangent.x - a.tangent.x) * frac,
        y: a.tangent.y + (b.tangent.y - a.tangent.y) * frac,
        z: a.tangent.z + (b.tangent.z - a.tangent.z) * frac,
      },
      right: {
        x: a.right.x + (b.right.x - a.right.x) * frac,
        y: a.right.y + (b.right.y - a.right.y) * frac,
        z: a.right.z + (b.right.z - a.right.z) * frac,
      },
      up: a.up,
      yaw: shortestYawLerp(a.yaw, b.yaw, frac),
      curvature: a.curvature + (b.curvature - a.curvature) * frac,
      grade: a.grade + (b.grade - a.grade) * frac,
    };
  }

  private placeMeshAtArcLength(mesh: THREE.Group, state: TrafficVehicleState): void {
    const f = this.sampleFrameAtS(state.arcLengthS);
    const local = this.rebaser.toLocal({
      x: f.position.x + f.right.x * state.laneOffset,
      y: f.position.y + 0.34,
      z: f.position.z + f.right.z * state.laneOffset,
    });
    mesh.position.set(local.x, local.y, local.z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = state.direction === 1 ? f.yaw : f.yaw + Math.PI;
    mesh.rotation.x = Math.asin(Math.max(-0.22, Math.min(0.22, f.tangent.y))) * state.direction;
  }

  private getOrCreatePaintMaterial(
    tpl: LoadedTrafficTemplate,
    colorId: TrafficCarColorId,
  ): THREE.MeshStandardMaterial | null {
    const base = tpl.paintMaterial;
    if (!base) {
      return null;
    }
    let cached = tpl.paintVariantCache.get(colorId);
    if (!cached) {
      cached = base.clone();
      cached.color.set(TRAFFIC_CAR_COLOR_MAP[colorId].hex);
      cached.envMap = this.envTexture;
      cached.envMapIntensity = this.envTexture ? 0.72 : 0;
      cached.needsUpdate = true;
      tpl.paintVariantCache.set(colorId, cached);
    }
    return cached;
  }

  private getOrCreateFallbackBodyMat(colorId: TrafficCarColorId): THREE.MeshLambertMaterial {
    let mat = this.fallbackBodyMats.get(colorId);
    if (!mat) {
      mat = new THREE.MeshLambertMaterial({ color: TRAFFIC_CAR_COLOR_MAP[colorId].hex });
      this.fallbackBodyMats.set(colorId, mat);
    }
    return mat;
  }

  private updateHazardVisuals(entry: {
    state: TrafficVehicleState;
    hazardGroup: THREE.Group;
    hazardPhaseS: number;
    currentSpeedMs: number;
    blocked: boolean;
    recoveryGraceTimer: number;
  }): void {
    const hazardsActive =
      entry.state.impactedTimer > 0 ||
      entry.blocked ||
      (entry.recoveryGraceTimer > 0 && entry.currentSpeedMs < 3.0);
    if (!hazardsActive) {
      entry.hazardGroup.visible = false;
      return;
    }
    const phase = (this.hazardClockS + entry.hazardPhaseS) % HAZARD_CYCLE_S;
    entry.hazardGroup.visible = phase < HAZARD_ON_S;
  }

  private upgradeFallbackMeshes(): void {
    if (this.templates.length === 0) return;
    for (const entry of this.active) {
      if (entry.mesh.userData.usesGlb) continue;
      const oldPos = entry.mesh.position.clone();
      const oldRotY = entry.mesh.rotation.y;
      const { group: upgraded, hazardGroup } = this.createVehicleMesh(
        entry.state.direction,
        entry.state.colorId,
      );
      upgraded.position.copy(oldPos);
      upgraded.rotation.y = oldRotY;
      this.group.remove(entry.mesh);
      this.group.add(upgraded);
      entry.mesh = upgraded;
      entry.hazardGroup = hazardGroup;
      this.updateHazardVisuals(entry);
    }
  }

  private createVehicleMesh(
    direction: 1 | -1,
    colorId: TrafficCarColorId,
  ): { group: THREE.Group; hazardGroup: THREE.Group } {
    const g = new THREE.Group();
    g.userData.colorId = colorId;

    let frontZ = -2.10;
    let rearZ = 2.10;
    let lightY = 0.34;
    let lightHalfX = 0.62;
    let rearLightY = 0.40;
    let rearLightHalfX = 0.62;

    if (this.templates.length > 0) {
      const tpl = this.templates[Math.floor(this.rand() * this.templates.length)]!;
      const clone = tpl.scene.clone(true);
      const variantMat = this.getOrCreatePaintMaterial(tpl, colorId);
      if (tpl.paintMaterial && variantMat) {
        applyTrafficPaintMaterial(clone, tpl.paintMaterial, variantMat);
      }
      g.add(clone);
      g.userData.usesGlb = true;
      frontZ = tpl.spec.frontZ;
      rearZ = tpl.spec.rearZ;
      lightY = tpl.spec.lightY;
      lightHalfX = tpl.spec.lightHalfX;
      rearLightY = tpl.spec.rearLightY;
      rearLightHalfX = tpl.spec.rearLightHalfX;
    } else {
      g.userData.usesGlb = false;
      const bodyMat = this.getOrCreateFallbackBodyMat(colorId);
      const body = new THREE.Mesh(this.bodyGeo, bodyMat);
      body.position.y = 0.28;
      const cabin = new THREE.Mesh(this.cabinGeo, bodyMat);
      cabin.position.set(0, 0.72, 0.15);
      g.add(body, cabin);
    }

    // Soft feathered headlight coronas (-Z) & red taillight halos (+Z) — zero boxy bricks!
    for (const side of [-1, 1] as const) {
      const hl = new THREE.Mesh(this.coronaGeo, this.headCoronaMat);
      hl.position.set(side * lightHalfX, lightY, frontZ - 0.04);
      const tl = new THREE.Mesh(this.tailHaloGeo, this.tailHaloMat);
      tl.position.set(side * rearLightHalfX, rearLightY, rearZ + 0.04);
      g.add(hl, tl);
    }

    // Soft feathered amber hazard blinkers (shown only when collided, stopped, or recovering).
    const hazardGroup = new THREE.Group();
    hazardGroup.name = 'HazardLights';
    hazardGroup.visible = false;
    for (const side of [-1, 1] as const) {
      const fh = new THREE.Mesh(this.hazardGeo, this.hazardMat);
      fh.position.set(side * (lightHalfX + 0.14), lightY + 0.04, frontZ - 0.08);
      const rh = new THREE.Mesh(this.hazardGeo, this.hazardMat);
      rh.position.set(side * (rearLightHalfX + 0.14), rearLightY + 0.04, rearZ + 0.08);
      hazardGroup.add(fh, rh);
    }
    g.add(hazardGroup);

    // Soft feathered additive road beam glow for oncoming vehicles (zero rectangular edges!).
    if (direction === -1) {
      const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
      beam.position.set(0, -0.28, frontZ - 11.5);
      g.add(beam);
    }

    return { group: g, hazardGroup };
  }
}
