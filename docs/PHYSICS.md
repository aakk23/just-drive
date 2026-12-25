# Endless Night Drive — Physics & Vehicle Dynamics (Milestone 1)

**Status:** Initial playable baseline  
**Source of truth:** [PRD.md](../Prompts/PRD.md) (§6.4, §6.5) & [ARCHITECTURE.md](./ARCHITECTURE.md) (§5, §6)

---

## 1. Coordinate Convention

Right-handed Y-up (matching both Three.js and Rapier3D):
- **Forward:** `-Z`
- **Right:** `+X`
- **Up:** `+Y`
- **Input steering:** `-1.0` = steer LEFT (`+yaw` around `+Y`), `+1.0` = steer RIGHT (`-yaw` around `+Y`).
- **Steering wheel visual:** `+rotation.z` = CCW (top moves left) when turning left.

## 2. Ownership Boundary

- **`PhysicsWorld` (`src/physics/PhysicsWorld.ts`)** owns Rapier3D, the road trimesh collider, the single `1,500 kg` chassis rigid body, collision layers, wheel raycasts (`castWheelRay`), and force application.
- **`VehicleDynamics` (`src/vehicle/VehicleDynamics.ts`)** has **zero** imports from Rapier or Three.js (enforced by ESLint). It consumes plain `ChassisState` and `WheelContact[]` snapshots and outputs force commands back through `VehiclePhysicsAdapter`.

## 3. Starting Vehicle Parameters (`src/vehicle/VehicleConfig.ts`)

| Parameter | Value | Notes |
| --- | --- | --- |
| Mass | `1,500 kg` | Set via `setAdditionalMassProperties` (collider mass `0`) |
| Wheelbase | `2.75 m` | Front `z = -1.375`, Rear `z = +1.375` |
| Track width | `1.60 m` | Left `x = -0.80`, Right `x = +0.80` |
| Center of mass offset | `(0, -0.16, -0.06) m` | Slightly below geometric center, mild front bias |
| Inertia tensor `(Ixx, Iyy, Izz)` | `(2250, 2650, 640) kg·m²` | Comfortable mid-size touring sedan |
| Wheel radius | `0.33 m` | Rest length `0.42 m`, max raycast `0.75 m` |
| Max speed (`maxSpeedKmh`) | `125 km/h` (configurable) | Smooth asymptotic fade from `84%` to `100%`; comfortable cruising `70–110 km/h` |
| Springs (F / R) | `26,500` / `25,000 N/m` | Soft highway natural frequency `~1.33 Hz` |
| Damping bump / rebound (F) | `3,900` / `5,400 N·s/m` | Near-critical damping eliminates bouncing |
| Damping bump / rebound (R) | `3,700` / `5,200 N·s/m` | Low-pass filtered compression velocity (`α = 0.35`) |
| Max compression velocity | `±2.0 m/s` | Clamps sudden road crest/seam raycast spikes |
| Anti-roll bars (F / R) | `11,000` / `9,000 N/m` | Restrained body roll without harshness |
| Max steering angle | `30°` standstill → smooth highway floor `2.6°` (`~4.1° @100`, `~3.4° @125`) | `2.6° + 27.4° / (1 + (v/8.5)^1.65)` (no lockup cliff >50 km/h) |
| Steering turn-in rate | `3.6 /s` low speed → `3.0 /s` highway | Return-to-center `6.2 /s` |
| Yaw damping & ESC | `320 N·m·s/rad` active (`7×` release), ESC `7,800` opposing sideslip `>1.4°` | Responsive turns at all speeds without rear-end drift |
| Drive layout | Rear-wheel drive (RWD) | 50/50 RL/RR |
| Max engine force | `4,800 N` | 6-speed auto with calm early upshifts & reverse transition |
| Max brake force | `11,500 N` | 62/38 front/rear bias + optional ABS |
| Handbrake force | `6,400 N` | Rear axle + lateral grip factor `0.58` |
| Tire friction `μ` | `1.38` (relaxed touring grip) | Front grip `1.00`, rear grip `1.25` |
| Rolling resistance / Aero `CdA` | `0.015` / `0.68 m²` | Natural highway drag |

## 4. Stability & Smoothness Safeguards

- **Physics-to-render interpolation:** `GameEngine` stores `prevTelemetry` and `currTelemetry`, interpolating chassis position (`lerp`), orientation (`slerp`), steering, wheel ray length, and shortest-arc wheel spin angle with `GameLoop`'s `alpha ∈ [0, 1)`, followed by `updateMatrixWorld(true)` before updating either camera.
- **Chase camera:** Fixed trailing distance (`6.5 m`) along a smoothly damped heading angle (`exp(-7.5 * dt)`) and gently damped vertical height (`exp(-6.5 * dt)`). Eliminates speed-dependent longitudinal rubber-banding/jumping on frame-time variations.
- **Center-of-mass lever arm:** Wheel contact-point velocity (`v + ω × r`) is calculated relative to the exact world Center of Mass rather than geometric body origin.
- Suspension normal load clamped to `[0, 18,000 N]` and compression velocity clamped to `±2.0 m/s` (low-pass filtered) per wheel.
- Lateral tire curve uses `tanh(slipAngle * corneringStiffness * 0.55)` (`corneringStiffness: 10.5`) with low-speed regularization `vReg = 1.2 m/s`.
- Road geometry sampled at `2.5 m` spacing (`maxAngleStep = 0.586°`), `minRadius = 244.2 m`, `maxSlope = 0.67%`.
- Combined-slip friction circle limits `hypot(F_lat, F_long) <= μ * F_normal`.
- Tire forces apply blended `55%` from wheel anchor toward contact patch for tactile yet rollover-resistant body roll.
- ABS (`absEnabled: true`) and TCS (`tcsEnabled: true`) keep highway maneuvers smooth and predictable.
- Braking always overrides throttle in `InputManager`.
- Low-speed resting damper holds the parked vehicle dead-still on slight slopes.
- Test road trimesh and visual asphalt share the exact same sampled Catmull-Rom vertex buffers (`0` bad winding triangles, `minNy = 0.8546`).
