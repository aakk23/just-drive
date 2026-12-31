import {
  GRAVITY,
  SURFACE_ASPHALT,
  SURFACE_UNKNOWN,
} from './PhysicsConfig.ts';
import type { ChassisState, Vec3, VehiclePhysicsAdapter, WheelContact } from './types.ts';
import type { RoadSpawnPoint } from '../world/types.ts';
import type { WorldColliderBridge, StaticObstacleCollider } from '../world/WorldStreamer.ts';

export interface TrafficColliderTarget {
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

export interface TrafficBodyState {
  id: number;
  position: Vec3;
  yaw: number;
  linearVelocity: Vec3;
}

function wrapAngleRad(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

type RapierModule = typeof import('@dimforge/rapier3d');

export interface ChassisPhysicsSpec {
  massKg: number;
  halfExtents: Vec3;
  colliderOffsetY: number;
  centerOfMassOffset: Vec3;
  principalInertia: Vec3;
}

export class PhysicsWorld implements VehiclePhysicsAdapter, WorldColliderBridge {
  private rapier: RapierModule | null = null;
  private world: InstanceType<RapierModule['World']> | null = null;
  private readonly segmentColliders = new Map<number, InstanceType<RapierModule['Collider']>>();
  private readonly segmentColliderHandles = new Set<number>();
  private readonly barrierColliders = new Map<number, InstanceType<RapierModule['Collider']>>();
  private readonly obstacleColliders = new Map<number, Array<InstanceType<RapierModule['Collider']>>>();
  private temporaryBarrier: InstanceType<RapierModule['Collider']> | null = null;
  private readonly trafficBodies = new Map<
    number,
    {
      body: InstanceType<RapierModule['RigidBody']>;
      collider: InstanceType<RapierModule['Collider']>;
    }
  >();
  private chassisBody: InstanceType<RapierModule['RigidBody']> | null = null;
  private chassisCollider: InstanceType<RapierModule['Collider']> | null = null;
  private disposed = false;

  readonly version = '0.21.0';
  readonly wasmMode: 'external' | 'compat' = 'external';

  get isReady(): boolean {
    return this.world !== null && this.rapier !== null && this.chassisBody !== null && !this.disposed;
  }

  get activeColliderCount(): number {
    return this.segmentColliders.size;
  }

  async init(spawn: RoadSpawnPoint, chassisSpec: ChassisPhysicsSpec): Promise<number> {
    const start = performance.now();
    const rapier = await import('@dimforge/rapier3d');

    if (this.disposed) {
      return performance.now() - start;
    }

    this.rapier = rapier;
    const world = new rapier.World(GRAVITY);
    this.world = world;

    // Rapier owns the single chassis rigid body.
    const bodyDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawn.position.x, spawn.position.y, spawn.position.z)
      .setRotation(spawn.rotation)
      .setLinearDamping(0.0)
      .setAngularDamping(0.05)
      .setCanSleep(false)
      .setAdditionalMassProperties(
        chassisSpec.massKg,
        chassisSpec.centerOfMassOffset,
        chassisSpec.principalInertia,
        { x: 0, y: 0, z: 0, w: 1 },
      );

    const body = world.createRigidBody(bodyDesc);
    const colliderDesc = rapier.ColliderDesc.cuboid(
      chassisSpec.halfExtents.x,
      chassisSpec.halfExtents.y,
      chassisSpec.halfExtents.z,
    )
      .setTranslation(0, chassisSpec.colliderOffsetY, 0)
      .setMass(0)
      .setFriction(0.30)
      .setRestitution(0.02);

    this.chassisCollider = world.createCollider(colliderDesc, body);
    this.chassisBody = body;

    return performance.now() - start;
  }

  addRoadSegmentCollider(
    segmentIndex: number,
    vertices: Float32Array,
    indices: Uint32Array,
    localOrigin: Vec3,
  ): void {
    if (!this.rapier || !this.world || this.disposed) {
      return;
    }
    this.removeRoadSegmentCollider(segmentIndex);

    const desc = this.rapier.ColliderDesc.trimesh(vertices, indices)
      .setTranslation(localOrigin.x, localOrigin.y, localOrigin.z)
      .setFriction(0.95)
      .setRestitution(0.0);
    const collider = this.world.createCollider(desc);
    this.segmentColliders.set(segmentIndex, collider);
    this.segmentColliderHandles.add(collider.handle);
  }

  addSegmentBarrierCollider(
    segmentIndex: number,
    vertices: Float32Array,
    indices: Uint32Array,
    localOrigin: Vec3,
  ): void {
    if (!this.rapier || !this.world || this.disposed || indices.length === 0) {
      return;
    }
    const existing = this.barrierColliders.get(segmentIndex);
    if (existing) {
      this.world.removeCollider(existing, false);
      this.barrierColliders.delete(segmentIndex);
    }
    // Low friction + mild restitution lets glancing highway contacts slide smoothly along rails.
    const desc = this.rapier.ColliderDesc.trimesh(vertices, indices)
      .setTranslation(localOrigin.x, localOrigin.y, localOrigin.z)
      .setFriction(0.08)
      .setRestitution(0.22);
    this.barrierColliders.set(segmentIndex, this.world.createCollider(desc));
  }

  addSegmentObstacleColliders(
    segmentIndex: number,
    obstacles: StaticObstacleCollider[],
    localOrigin: Vec3,
  ): void {
    if (!this.rapier || !this.world || this.disposed) {
      return;
    }
    const existing = this.obstacleColliders.get(segmentIndex);
    if (existing) {
      for (const col of existing) {
        this.world.removeCollider(col, false);
      }
      this.obstacleColliders.delete(segmentIndex);
    }
    const list: Array<InstanceType<RapierModule['Collider']>> = [];
    for (const obs of obstacles) {
      const desc =
        obs.kind === 'cylinder'
          ? this.rapier.ColliderDesc.cylinder(obs.halfHeight ?? 4.0, obs.radius)
          : this.rapier.ColliderDesc.ball(obs.radius);
      desc
        .setTranslation(
          localOrigin.x + obs.position.x,
          localOrigin.y + obs.position.y,
          localOrigin.z + obs.position.z,
        )
        .setFriction(0.35)
        .setRestitution(0.25);
      list.push(this.world.createCollider(desc));
    }
    this.obstacleColliders.set(segmentIndex, list);
  }

  syncTrafficColliders(entries: TrafficColliderTarget[]): TrafficBodyState[] {
    if (!this.rapier || !this.world || this.disposed) {
      return [];
    }
    const aliveIds = new Set<number>();
    const out: TrafficBodyState[] = [];

    for (const e of entries) {
      aliveIds.add(e.id);
      let rec = this.trafficBodies.get(e.id);
      const halfPitch = e.targetPitch * 0.5;
      const pitchQuat = { x: Math.sin(halfPitch), y: 0, z: 0, w: Math.cos(halfPitch) };
      if (!rec) {
        const halfYaw = e.spawnYaw * 0.5;
        // Real dynamic 1,380 kg body so impacts deflect & spin BOTH cars instead of throwing the player!
        // Yaw-only rotation lock keeps traffic upright on the highway while collider pitch aligns to road grade.
        const bodyDesc = this.rapier.RigidBodyDesc.dynamic()
          .setTranslation(e.spawnPos.x, e.spawnPos.y, e.spawnPos.z)
          .setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) })
          .setLinvel(e.spawnVel.x, e.spawnVel.y, e.spawnVel.z)
          .setLinearDamping(0.02)
          .setAngularDamping(2.4)
          .setCanSleep(false)
          .setCcdEnabled(true)
          .enabledRotations(false, true, false)
          .setAdditionalMassProperties(
            1380,
            { x: 0, y: -0.1, z: 0 },
            { x: 2000, y: 2450, z: 600 },
            { x: 0, y: 0, z: 0, w: 1 },
          );
        const body = this.world.createRigidBody(bodyDesc);
        const colDesc = this.rapier.ColliderDesc.cuboid(0.86, 0.50, 2.08)
          .setRotation(pitchQuat)
          .setMass(0)
          .setFriction(0.14)
          .setRestitution(0.18);
        const collider = this.world.createCollider(colDesc, body);
        rec = { body, collider };
        this.trafficBodies.set(e.id, rec);
      } else {
        // Keep collider pitched parallel to the road slope so bumpers never dig into 14% mountain grades.
        rec.collider.setRotationWrtParent(pitchQuat);
      }

      const pos = rec.body.translation();
      const rot = rec.body.rotation();
      const lv = rec.body.linvel();
      const av = rec.body.angvel();
      const yaw = Math.atan2(2 * (rot.w * rot.y + rot.x * rot.z), 1 - 2 * (rot.y * rot.y + rot.z * rot.z));

      // Vertical support matches road grade feedforward + spring-damper so traffic stays flush on hills.
      const yErr = e.targetPos.y - pos.y;
      const vyErr = e.targetVel.y - lv.y;
      const fy = 1380 * (9.81 + Math.max(-25, Math.min(25, yErr * 48 + vyErr * 12)));

      if (e.driveEnabled) {
        // Feedforward centripetal accel + yaw-rate torque eliminate lag on tight 180° Mountain Pass hairpins
        // while keeping the body dynamic so player impacts genuinely deflect & spin traffic.
        const ax = e.targetAccel.x + (e.targetPos.x - pos.x) * 8.5 + (e.targetVel.x - lv.x) * 5.2;
        const az = e.targetAccel.z + (e.targetPos.z - pos.z) * 8.5 + (e.targetVel.z - lv.z) * 5.2;
        const fx = 1380 * Math.max(-26, Math.min(26, ax));
        const fz = 1380 * Math.max(-26, Math.min(26, az));
        const yawErr = wrapAngleRad(e.targetYaw - yaw);
        const dampingComp = 2.4 * 2450 * e.targetYawRate;
        const ty = Math.max(
          -18000,
          Math.min(18000, yawErr * 14500 + (e.targetYawRate - av.y) * 6500 + dampingComp),
        );
        rec.body.resetForces(true);
        rec.body.resetTorques(true);
        rec.body.addForce({ x: fx, y: fy, z: fz }, true);
        rec.body.addTorque({ x: 0, y: ty, z: 0 }, true);
      } else {
        // Post-impact coasting & braking drag — traffic genuinely turns, slides, and slows down!
        rec.body.resetForces(true);
        rec.body.resetTorques(true);
        rec.body.addForce({ x: -lv.x * 1650, y: fy, z: -lv.z * 1650 }, true);
        rec.body.addTorque({ x: 0, y: -av.y * 1800, z: 0 }, true);
      }

      out.push({
        id: e.id,
        position: { x: pos.x, y: pos.y, z: pos.z },
        yaw,
        linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      });
    }

    for (const [id, rec] of this.trafficBodies) {
      if (!aliveIds.has(id)) {
        this.world.removeRigidBody(rec.body);
        this.trafficBodies.delete(id);
      }
    }

    return out;
  }

  clearTrafficColliders(): void {
    if (!this.world || this.disposed) {
      return;
    }
    for (const rec of this.trafficBodies.values()) {
      this.world.removeRigidBody(rec.body);
    }
    this.trafficBodies.clear();
  }

  setTemporaryBarrier(pos: Vec3, yaw: number, halfExtents: Vec3): void {
    if (!this.rapier || !this.world || this.disposed) {
      return;
    }
    this.clearTemporaryBarrier();
    const halfYaw = yaw * 0.5;
    const desc = this.rapier.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) })
      .setFriction(0.85)
      .setRestitution(0.0);
    this.temporaryBarrier = this.world.createCollider(desc);
  }

  clearTemporaryBarrier(): void {
    if (!this.world || this.disposed || !this.temporaryBarrier) {
      return;
    }
    this.world.removeCollider(this.temporaryBarrier, false);
    this.temporaryBarrier = null;
  }

  dampEncounterStop(dt: number): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    const lv = this.chassisBody.linvel();
    const av = this.chassisBody.angvel();
    // Gentle cinematic glide through the fog so camera completes chase->cockpit before stopping.
    const factor = Math.exp(-1.55 * Math.max(0.001, dt));
    const vx = Math.abs(lv.x) < 0.08 ? 0 : lv.x * factor;
    const vz = Math.abs(lv.z) < 0.08 ? 0 : lv.z * factor;
    this.chassisBody.setLinvel({ x: vx, y: lv.y, z: vz }, true);
    this.chassisBody.setAngvel({ x: av.x * 0.8, y: av.y * 0.7, z: av.z * 0.8 }, true);
  }

  removeRoadSegmentCollider(segmentIndex: number): void {
    if (!this.world || this.disposed) {
      return;
    }
    const existing = this.segmentColliders.get(segmentIndex);
    if (existing) {
      this.segmentColliderHandles.delete(existing.handle);
      this.segmentColliders.delete(segmentIndex);
      this.world.removeCollider(existing, false);
    }
    const barrier = this.barrierColliders.get(segmentIndex);
    if (barrier) {
      this.barrierColliders.delete(segmentIndex);
      this.world.removeCollider(barrier, false);
    }
    const obstacles = this.obstacleColliders.get(segmentIndex);
    if (obstacles) {
      for (const col of obstacles) {
        this.world.removeCollider(col, false);
      }
      this.obstacleColliders.delete(segmentIndex);
    }
  }

  translateAllSegmentColliders(delta: Vec3): void {
    if (!this.world || this.disposed) {
      return;
    }
    for (const col of this.segmentColliders.values()) {
      const t = col.translation();
      col.setTranslation({ x: t.x + delta.x, y: t.y + delta.y, z: t.z + delta.z });
    }
    for (const col of this.barrierColliders.values()) {
      const t = col.translation();
      col.setTranslation({ x: t.x + delta.x, y: t.y + delta.y, z: t.z + delta.z });
    }
    for (const list of this.obstacleColliders.values()) {
      for (const col of list) {
        const t = col.translation();
        col.setTranslation({ x: t.x + delta.x, y: t.y + delta.y, z: t.z + delta.z });
      }
    }
    for (const rec of this.trafficBodies.values()) {
      const t = rec.body.translation();
      rec.body.setTranslation({ x: t.x + delta.x, y: t.y + delta.y, z: t.z + delta.z }, true);
    }
    if (this.temporaryBarrier) {
      const t = this.temporaryBarrier.translation();
      this.temporaryBarrier.setTranslation({ x: t.x + delta.x, y: t.y + delta.y, z: t.z + delta.z });
    }
  }

  clearRoadSegmentColliders(): void {
    if (!this.world || this.disposed) {
      return;
    }
    for (const col of this.segmentColliders.values()) {
      this.world.removeCollider(col, false);
    }
    for (const col of this.barrierColliders.values()) {
      this.world.removeCollider(col, false);
    }
    for (const list of this.obstacleColliders.values()) {
      for (const col of list) {
        this.world.removeCollider(col, false);
      }
    }
    this.segmentColliders.clear();
    this.segmentColliderHandles.clear();
    this.barrierColliders.clear();
    this.obstacleColliders.clear();
  }

  translateChassisBy(delta: Vec3): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    const t = this.chassisBody.translation();
    this.chassisBody.setTranslation({ x: t.x + delta.x, y: t.y + delta.y, z: t.z + delta.z }, true);
  }

  step(fixedDt: number): number {
    if (!this.world || this.disposed) {
      return 0;
    }
    const start = performance.now();
    this.world.timestep = fixedDt;
    this.world.step();
    return performance.now() - start;
  }

  getChassisState(): ChassisState | null {
    if (!this.chassisBody || this.disposed) {
      return null;
    }
    const pos = this.chassisBody.translation();
    const rot = this.chassisBody.rotation();
    const lv = this.chassisBody.linvel();
    const av = this.chassisBody.angvel();
    return {
      position: { x: pos.x, y: pos.y, z: pos.z },
      rotation: { x: rot.x, y: rot.y, z: rot.z, w: rot.w },
      linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      angularVelocity: { x: av.x, y: av.y, z: av.z },
    };
  }

  castWheelRay(origin: Vec3, direction: Vec3, maxDistance: number): WheelContact {
    const miss: WheelContact = {
      hit: false,
      distance: maxDistance,
      point: {
        x: origin.x + direction.x * maxDistance,
        y: origin.y + direction.y * maxDistance,
        z: origin.z + direction.z * maxDistance,
      },
      normal: { x: 0, y: 1, z: 0 },
      surfaceId: SURFACE_UNKNOWN,
      colliderHandle: null,
    };

    if (!this.rapier || !this.world || this.disposed) {
      return miss;
    }

    const ray = new this.rapier.Ray(origin, direction);
    const result = this.world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      undefined,
      undefined,
      this.chassisCollider ?? undefined,
    );

    if (!result) {
      return miss;
    }

    const hitPoint = ray.pointAt(result.timeOfImpact);
    return {
      hit: true,
      distance: result.timeOfImpact,
      point: { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z },
      normal: { x: result.normal.x, y: result.normal.y, z: result.normal.z },
      surfaceId: this.segmentColliderHandles.has(result.collider.handle)
        ? SURFACE_ASPHALT
        : SURFACE_UNKNOWN,
      colliderHandle: result.collider.handle,
    };
  }

  applyForceAtPoint(force: Vec3, point: Vec3): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    if (!Number.isFinite(force.x) || !Number.isFinite(force.y) || !Number.isFinite(force.z)) {
      return;
    }
    this.chassisBody.addForceAtPoint(force, point, true);
  }

  applyCentralForce(force: Vec3): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    if (!Number.isFinite(force.x) || !Number.isFinite(force.y) || !Number.isFinite(force.z)) {
      return;
    }
    this.chassisBody.addForce(force, true);
  }

  applyTorque(torque: Vec3): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    if (!Number.isFinite(torque.x) || !Number.isFinite(torque.y) || !Number.isFinite(torque.z)) {
      return;
    }
    this.chassisBody.addTorque(torque, true);
  }

  resetForces(): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    this.chassisBody.resetForces(true);
    this.chassisBody.resetTorques(true);
  }

  dampRestingMotion(): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    const lv = this.chassisBody.linvel();
    const av = this.chassisBody.angvel();
    this.chassisBody.setLinvel({ x: lv.x * 0.85, y: lv.y, z: lv.z * 0.85 }, true);
    this.chassisBody.setAngvel({ x: av.x * 0.9, y: av.y * 0.7, z: av.z * 0.9 }, true);
  }

  resetVehicleTo(spawn: RoadSpawnPoint): void {
    if (!this.chassisBody || this.disposed) {
      return;
    }
    this.chassisBody.setTranslation(spawn.position, true);
    this.chassisBody.setRotation(spawn.rotation, true);
    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.resetForces(true);
    this.chassisBody.resetTorques(true);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.segmentColliders.clear();
    this.segmentColliderHandles.clear();
    this.barrierColliders.clear();
    this.obstacleColliders.clear();
    this.temporaryBarrier = null;
    this.trafficBodies.clear();
    this.chassisCollider = null;
    this.chassisBody = null;
    if (this.world) {
      this.world.free();
      this.world = null;
    }
    this.rapier = null;
  }
}
