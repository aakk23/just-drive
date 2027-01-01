import * as THREE from 'three';
import { generateForestPlacements, type ForestPlacementData } from '../environment/ForestGenerator.ts';
import type { SharedForestAssets } from '../environment/TreeManager.ts';
import { ObjectPool } from './ObjectPool.ts';
import { OriginRebaser } from './OriginRebaser.ts';
import { buildRoadSegmentData } from './RoadGenerator.ts';
import { RoadSegment, type SharedRoadAssets } from './RoadSegment.ts';
import { RoadSpline } from './RoadSpline.ts';
import {
  DEFAULT_SCENERY,
  DEFAULT_WORLD_SEED,
  SEGMENTS_AHEAD,
  SEGMENTS_BEHIND,
  type RoadSpawnPoint,
  type SceneryId,
  type Vec3,
} from './types.ts';

export interface StaticObstacleCollider {
  kind: 'cylinder' | 'sphere';
  position: Vec3; // Relative to segment localOrigin
  radius: number;
  halfHeight?: number;
}

export interface WorldColliderBridge {
  addRoadSegmentCollider(
    segmentIndex: number,
    vertices: Float32Array,
    indices: Uint32Array,
    localOrigin: Vec3,
  ): void;
  addSegmentBarrierCollider(
    segmentIndex: number,
    vertices: Float32Array,
    indices: Uint32Array,
    localOrigin: Vec3,
  ): void;
  addSegmentObstacleColliders(
    segmentIndex: number,
    obstacles: StaticObstacleCollider[],
    localOrigin: Vec3,
  ): void;
  removeRoadSegmentCollider(segmentIndex: number): void;
  translateAllSegmentColliders(delta: Vec3): void;
  clearRoadSegmentColliders(): void;
}

const _matPos = new THREE.Vector3();
const _matQuat = new THREE.Quaternion();
const _matScale = new THREE.Vector3();

function extractForestObstacles(forestData: ForestPlacementData): StaticObstacleCollider[] {
  const obstacles: StaticObstacleCollider[] = [];
  const treeLists = [
    forestData.pineAMatrices,
    forestData.pineBMatrices,
    forestData.pineCMatrices,
    forestData.pineDMatrices,
  ];
  for (const list of treeLists) {
    for (const m of list) {
      m.decompose(_matPos, _matQuat, _matScale);
      const r = Math.max(0.28, 0.36 * _matScale.x);
      obstacles.push({
        kind: 'cylinder',
        position: { x: _matPos.x, y: _matPos.y + 3.8, z: _matPos.z },
        radius: r,
        halfHeight: 4.2,
      });
    }
  }
  for (const m of forestData.rockMatrices) {
    m.decompose(_matPos, _matQuat, _matScale);
    obstacles.push({
      kind: 'sphere',
      position: { x: _matPos.x, y: _matPos.y + 0.35, z: _matPos.z },
      radius: Math.max(0.45, 0.85 * _matScale.x),
    });
  }
  return obstacles;
}

/**
 * Coordinates the endless seeded forest highway:
 * - Streams 9 segments ahead and 5 behind (`15` active = `3.0 km`).
 * - Recycles RoadSegment containers through ObjectPool.
 * - Triggers atomic OriginRebaser shifts to keep coordinates near `(0, 0, 0)` forever.
 */
export class WorldStreamer {
  readonly spline: RoadSpline;
  readonly rebaser: OriginRebaser;
  private readonly parentGroup: THREE.Group;
  private readonly pool: ObjectPool<RoadSegment>;
  private readonly active = new Map<number, RoadSegment>();
  private currentSegmentIndex = 0;
  private segmentsAhead = SEGMENTS_AHEAD;
  private segmentsBehind = SEGMENTS_BEHIND;
  private colliderBridge: WorldColliderBridge | null = null;

  constructor(
    parentGroup: THREE.Group,
    roadAssets: SharedRoadAssets,
    forestAssets: SharedForestAssets,
    worldSeed: number = DEFAULT_WORLD_SEED,
    scenery: SceneryId = DEFAULT_SCENERY,
  ) {
    this.spline = new RoadSpline(worldSeed, scenery);
    this.rebaser = new OriginRebaser(800, 180);
    this.parentGroup = parentGroup;
    this.pool = new ObjectPool<RoadSegment>(
      () => {
        const seg = new RoadSegment(roadAssets, forestAssets);
        this.parentGroup.add(seg.group);
        return seg;
      },
      {
        onRelease: (seg) => seg.clear(),
        onDispose: (seg) => {
          this.parentGroup.remove(seg.group);
          seg.dispose();
        },
      },
    );
  }

  get activeSegmentCount(): number {
    return this.active.size;
  }

  get segmentIndex(): number {
    return this.currentSegmentIndex;
  }

  get pooledSegmentCount(): number {
    return this.pool.pooledCount;
  }

  get totalSegmentsCreated(): number {
    return this.pool.totalCreated;
  }

  getScenery(): SceneryId {
    return this.spline.getScenery();
  }

  setWindowSize(ahead: number, behind: number): void {
    const nextAhead = Math.max(3, Math.round(ahead));
    const nextBehind = Math.max(2, Math.round(behind));
    if (nextAhead === this.segmentsAhead && nextBehind === this.segmentsBehind) {
      return;
    }
    this.segmentsAhead = nextAhead;
    this.segmentsBehind = nextBehind;
    if (this.active.size > 0) {
      this.ensureWindow(this.currentSegmentIndex);
    }
  }

  setScenery(scenery: SceneryId): RoadSpawnPoint {
    this.spline.setScenery(scenery);
    return this.reset();
  }

  getSpawnPoint(): RoadSpawnPoint {
    return this.spline.getSpawnPoint();
  }

  /**
   * Read-only lookup returning the nearest active road frame and its local position.
   * Used by wrong-way detection without mutating streaming state or spline geometry.
   */
  sampleNearestRoadFrame(localPlayerPos: Vec3): {
    frame: import('./types.ts').RoadFrame;
    localPosition: Vec3;
    segmentIndex: number;
  } {
    const isMountain = this.spline.getScenery() === 'mountain_pass';
    const off = this.rebaser.offset;
    const ox = off.x;
    const oy = off.y;
    const oz = off.z;
    const px = localPlayerPos.x;
    const py = localPlayerPos.y;
    const pz = localPlayerPos.z;

    let bestSegIdx = this.currentSegmentIndex;
    let bestFrame = this.spline.getCachedSegmentFrames(this.currentSegmentIndex)[0]!;
    let bestDistSq = Infinity;

    const searchSegment = (idx: number) => {
      const frames = this.spline.getCachedSegmentFrames(idx);
      for (let i = 0; i < frames.length; i += 1) {
        const frame = frames[i]!;
        const dx = px - (frame.position.x + ox);
        const dy = py - (frame.position.y + oy);
        const dz = pz - (frame.position.z + oz);
        const d2 = isMountain ? dx * dx + dz * dz + dy * dy * 4 : dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestFrame = frame;
          bestSegIdx = idx;
        }
      }
    };

    if (this.active.size > 0) {
      // Fast path: check current segment and immediate neighbors (zero Set/Array allocation).
      let foundNearby = false;
      for (let idx = this.currentSegmentIndex - 1; idx <= this.currentSegmentIndex + 1; idx += 1) {
        if (this.active.has(idx)) {
          searchSegment(idx);
          foundNearby = true;
        }
      }
      // Fallback only if player is somehow outside the ±1 segment window.
      if (!foundNearby || bestDistSq > 400) {
        for (const idx of this.active.keys()) {
          if (idx < this.currentSegmentIndex - 1 || idx > this.currentSegmentIndex + 1) {
            searchSegment(idx);
          }
        }
      }
    } else {
      searchSegment(this.currentSegmentIndex);
    }

    return {
      frame: bestFrame,
      localPosition: {
        x: bestFrame.position.x + ox,
        y: bestFrame.position.y + oy,
        z: bestFrame.position.z + oz,
      },
      segmentIndex: bestSegIdx,
    };
  }

  /**
   * Finds the closest road frame across all active segments in local (rebased) coordinates
   * and returns a grounded, lane-centered, tangent-aligned spawn point.
   * On Mountain Pass, vertical distance is weighted so recovery stays on the matching terrace.
   */
  findNearestRoadSpawn(localPlayerPos: Vec3): RoadSpawnPoint {
    const { frame: bestFrame } = this.sampleNearestRoadFrame(localPlayerPos);
    const logicalSpawn = this.spline.frameToSpawnPoint(bestFrame, 1.8);
    const localPos = this.rebaser.toLocal(logicalSpawn.position);
    this.update(localPos);
    return {
      position: localPos,
      rotation: logicalSpawn.rotation,
      tangent: logicalSpawn.tangent,
    };
  }

  attachColliderBridge(bridge: WorldColliderBridge): void {
    this.colliderBridge = bridge;
    const scenery = this.spline.getScenery();
    // Register road, guardrail barrier, tree trunk & boulder colliders for initial window.
    for (const [idx] of this.active) {
      const frames = this.spline.sampleSegmentFrames(idx);
      const localOrigin = this.rebaser.toLocal(frames[0]!.position);
      const data = buildRoadSegmentData(idx, frames, this.spline.worldSeed, scenery);
      const forestData = generateForestPlacements(idx, frames, this.spline.worldSeed, scenery);
      bridge.addRoadSegmentCollider(idx, data.colliderVertices, data.colliderIndices, localOrigin);
      bridge.addSegmentBarrierCollider(idx, data.barrierVertices, data.barrierIndices, localOrigin);
      bridge.addSegmentObstacleColliders(idx, extractForestObstacles(forestData), localOrigin);
      data.asphaltGeometry.dispose();
      data.shoulderGeometry.dispose();
      data.terrainGeometry.dispose();
      data.edgeLineGeometry.dispose();
      data.centerDashGeometry.dispose();
      data.guardrailGeometry?.dispose();
    }
  }

  initInitialWindow(): void {
    this.currentSegmentIndex = 0;
    this.ensureWindow(0);
  }

  /**
   * Advances `currentSegmentIndex` using proximity against local active segment bounds
   * and streams in new segments ahead while recycling old segments behind.
   */
  update(localPlayerPos: Vec3): boolean {
    const detected = this.findNearestSegmentIndex(localPlayerPos);
    if (detected !== this.currentSegmentIndex) {
      this.currentSegmentIndex = detected;
      this.ensureWindow(detected);
      return true;
    }
    return false;
  }

  /**
   * Translates all active visual segments & Rapier colliders by `delta` during origin rebasing.
   */
  applyRebaseShift(delta: Vec3): void {
    for (const seg of this.active.values()) {
      seg.translateBy(delta.x, delta.y, delta.z);
    }
    this.colliderBridge?.translateAllSegmentColliders(delta);
  }

  reset(): RoadSpawnPoint {
    for (const [idx, seg] of this.active) {
      this.colliderBridge?.removeRoadSegmentCollider(idx);
      this.pool.release(seg);
    }
    this.active.clear();
    this.colliderBridge?.clearRoadSegmentColliders();
    this.rebaser.reset();
    this.currentSegmentIndex = 0;
    this.ensureWindow(0);
    return this.getSpawnPoint();
  }

  dispose(): void {
    for (const [idx, seg] of this.active) {
      this.colliderBridge?.removeRoadSegmentCollider(idx);
      this.parentGroup.remove(seg.group);
      seg.dispose();
    }
    this.active.clear();
    this.pool.disposeAll();
    this.colliderBridge = null;
  }

  private ensureWindow(centerIdx: number): void {
    const minIdx = centerIdx - this.segmentsBehind;
    const maxIdx = centerIdx + this.segmentsAhead;

    // 1. Recycle out-of-window segments first so pool handles new ones with zero extra allocations.
    for (const [idx, seg] of this.active) {
      if (idx < minIdx || idx > maxIdx) {
        this.colliderBridge?.removeRoadSegmentCollider(idx);
        this.pool.release(seg);
        this.active.delete(idx);
      }
    }

    // 2. Spawn missing segments in window.
    const scenery = this.spline.getScenery();
    const isMountain = scenery === 'mountain_pass';
    for (let idx = minIdx; idx <= maxIdx; idx += 1) {
      if (this.active.has(idx)) {
        continue;
      }
      const frames = this.spline.sampleSegmentFrames(idx);
      const localOrigin = this.rebaser.toLocal(frames[0]!.position);
      const roadData = buildRoadSegmentData(idx, frames, this.spline.worldSeed, scenery);
      const forestData = generateForestPlacements(idx, frames, this.spline.worldSeed, scenery);

      const seg = this.pool.acquire();
      seg.populate(roadData, forestData, localOrigin, isMountain);
      this.active.set(idx, seg);

      if (this.colliderBridge) {
        this.colliderBridge.addRoadSegmentCollider(
          idx,
          roadData.colliderVertices,
          roadData.colliderIndices,
          localOrigin,
        );
        this.colliderBridge.addSegmentBarrierCollider(
          idx,
          roadData.barrierVertices,
          roadData.barrierIndices,
          localOrigin,
        );
        this.colliderBridge.addSegmentObstacleColliders(
          idx,
          extractForestObstacles(forestData),
          localOrigin,
        );
      }
    }

    // 3. Apply 2-level pine LOD: full drooping boughs within ±1 segment, lightweight silhouettes beyond.
    for (const [idx, seg] of this.active) {
      seg.setFarLod(Math.abs(idx - centerIdx) >= 2);
    }
  }

  private findNearestSegmentIndex(localPlayerPos: Vec3): number {
    let bestIdx = this.currentSegmentIndex;
    let bestDistSq = Infinity;

    const isMountain = this.spline.getScenery() === 'mountain_pass';
    const minDelta = isMountain ? -1 : -2;
    const maxDelta = isMountain ? 2 : 3;
    for (let delta = minDelta; delta <= maxDelta; delta += 1) {
      const idx = this.currentSegmentIndex + delta;
      const startAnchor = this.spline.getSegmentAnchor(idx);
      const endAnchor = this.spline.getSegmentAnchor(idx + 1);
      const midLogical = {
        x: (startAnchor.x + endAnchor.x) * 0.5,
        y: (startAnchor.y + endAnchor.y) * 0.5,
        z: (startAnchor.z + endAnchor.z) * 0.5,
      };
      const midLocal = this.rebaser.toLocal(midLogical);
      const dx = localPlayerPos.x - midLocal.x;
      const dy = localPlayerPos.y - midLocal.y;
      const dz = localPlayerPos.z - midLocal.z;
      const d2 = isMountain ? dx * dx + dz * dz + dy * dy * 4 : dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }

    return bestIdx;
  }
}
