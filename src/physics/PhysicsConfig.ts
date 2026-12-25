export const FIXED_DT = 1 / 60;
export const MAX_STEPS_PER_FRAME = 5;
export const MAX_FRAME_DELTA = 0.1;
export const MAX_ACCUMULATOR = MAX_STEPS_PER_FRAME * FIXED_DT;

export const GRAVITY = { x: 0, y: -9.81, z: 0 } as const;

export const COLLISION_LAYER_ENVIRONMENT = 0x0001;
export const COLLISION_LAYER_CHASSIS = 0x0002;

export const SURFACE_UNKNOWN = 0;
export const SURFACE_ASPHALT = 1;
export const SURFACE_SHOULDER = 2;
