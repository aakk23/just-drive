export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ChassisState {
  position: Vec3;
  rotation: Quat;
  linearVelocity: Vec3;
  angularVelocity: Vec3;
}

export interface WheelContact {
  hit: boolean;
  distance: number;
  point: Vec3;
  normal: Vec3;
  surfaceId: number;
  colliderHandle: number | null;
}

export interface ForceAtPoint {
  force: Vec3;
  point: Vec3;
}

export interface VehiclePhysicsAdapter {
  getChassisState(): ChassisState | null;
  castWheelRay(origin: Vec3, direction: Vec3, maxDistance: number): WheelContact;
  applyForceAtPoint(force: Vec3, point: Vec3): void;
  applyCentralForce(force: Vec3): void;
  applyTorque(torque: Vec3): void;
  resetForces(): void;
  dampRestingMotion(): void;
}
