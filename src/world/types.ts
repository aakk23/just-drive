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

export interface RoadSpawnPoint {
  position: Vec3;
  rotation: Quat;
  tangent: Vec3;
}

export interface RoadFrame {
  /** Global arc length s along the centerline (meters). */
  s: number;
  /** Logical world position (pre-origin-rebase). */
  position: Vec3;
  /** Unit forward tangent (primarily -Z at s = 0). */
  tangent: Vec3;
  /** Unit right vector (+X at s = 0). */
  right: Vec3;
  /** Unit up vector (+Y). */
  up: Vec3;
  /** Heading yaw around +Y (0 = facing -Z). */
  yaw: number;
  /** Horizontal signed curvature κ (1/m; positive = curve left, negative = curve right). */
  curvature: number;
  /** Grade dy/ds (dimensionless slope). */
  grade: number;
}

export interface SegmentAnchorState {
  segmentIndex: number;
  s: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  grade: number;
}

export type SceneryId = 'forest' | 'mountain_pass';

export const DEFAULT_SCENERY: SceneryId = 'forest';

export const SCENERY_OPTIONS: ReadonlyArray<{ id: SceneryId; label: string }> = [
  { id: 'forest', label: 'Forest' },
  { id: 'mountain_pass', label: 'Mountain Pass' },
];

export const SEGMENT_LENGTH_M = 200;
export const SEGMENTS_AHEAD = 9;
export const SEGMENTS_BEHIND = 5;
export const ACTIVE_SEGMENT_COUNT = SEGMENTS_AHEAD + 1 + SEGMENTS_BEHIND; // 15 segments = 3.0 km

export const ROAD_WIDTH_M = 12.0;
export const LANE_WIDTH_M = 3.6;
export const SHOULDER_WIDTH_M = 3.0;
export const TERRAIN_FLANK_WIDTH_M = 58.0;
export const SEGMENT_STEP_M = 2.5; // 80 subdivisions per 200 m segment
export const DEFAULT_WORLD_SEED = 20261225;
