# Endless Night Drive — Architecture

**Status:** Pre-Milestone 0 (Amended baseline — ready for Milestone 0 implementation approval)  
**Baseline source of truth:** [PRD.md](../Prompts/PRD.md) (v1.0, locked — unchanged)

---

## 1. Locked Product & Technical Constraints

- **Default camera:** First-person cockpit (anchor-attached, never chassis centre).
- **Driving feel:** Realistic, stable, comfortable highway driving (not racing sim).
- **Initial environment:** Endless two-lane forest highway at night.
- **Weather:** Dynamic (`clear`, `fog`, `rain`, `rain_fog`) with gradual transitions.
- **Traffic:** Rare, ambient, spline-following (0–3 nearby visible vehicles).
- **Platforms:** Desktop web and mobile web (installable PWA) from day one.
- **Rendering baseline:** Three.js on **WebGL2** (WebGPU is not mandatory for v1.0).
- **Physics ownership:** **Hybrid** — `@dimforge/rapier3d` owns the chassis rigid body, collisions, and wheel raycasts; custom four-wheel force-based vehicle dynamics compute and apply forces directly to that single Rapier body.
- **Experience:** Peaceful, endless, non-competitive driving.

## 2. Core Architectural Principles

1. **Strict separation of concerns:** React UI never drives per-frame 3D updates or owns simulation state. The simulation has zero imports from React.
2. **Lifecycle discipline:** Every major subsystem implements explicit `init()`, `update(dt)`, and `dispose()` methods with no circular dependencies.
3. **Fixed-timestep simulation with deterministic overflow discard:** Physics runs at a fixed `1/60 s` step with bounded accumulator and explicit backlog discard (see Section 5).
4. **Determinism:** Procedural road generation, scenery placement, weather selection, and traffic spawning derive from a world seed and segment index.
5. **Single source of truth for vehicle state:** No duplicate vehicle position/kinematics simulation alongside Rapier. Bicycle model may only inform steering geometry.
6. **Adapter-isolated physics:** Rapier types stay inside `src/physics/`. `VehicleDynamics` consumes plain contact data and issues force/torque commands through the physics adapter interface (see Section 6).
7. **Mobile-first performance budget:** Instanced rendering, LOD, object pooling, limited shadow casters, no planar full-road reflections, Graphics presets (`High`, `Balanced`, `Low`), and strict disposal of GPU/audio resources.

## 3. Planned Source Layout

```text
src/
  app/          # React shell: App, GameScreen, MainMenu, PauseMenu, SettingsScreen
  engine/       # GameEngine, GameLoop, Renderer (WebGL2), SceneManager, CameraManager, LifecycleManager
  physics/      # PhysicsWorld (Rapier3D adapter), PhysicsConfig, CollisionLayers, types (contact data)
  vehicle/      # Vehicle, VehicleConfig, VehicleDynamics, VehicleController, Wheel, Suspension, TireModel
  world/        # WorldManager, RoadGenerator, RoadSegment, RoadSpline, TerrainGenerator, WorldStreamer, OriginRebaser, ObjectPool
  environment/  # ForestGenerator, TreeManager, LightingManager, FogManager, SkyManager
  weather/      # WeatherManager, RainSystem, WetRoadMaterial, WindshieldEffects
  traffic/      # TrafficManager, TrafficVehicle, TrafficSpawner
  controls/     # InputManager, KeyboardController, TouchController, GamepadController, TiltController, CruiseController
  audio/        # AudioManager, AudioMixer, MusicPlayer, EngineAudio, EnvironmentAudio
  ui/           # HUD, Speedometer, MusicPlayer UI, TouchControls, DiagnosticsOverlay, ContextFallback
  state/        # gameStore, settingsStore (Zustand — low-frequency UI & persisted prefs only)
  config/       # GameConfig, GraphicsConfig, EnvironmentConfig
  diagnostics/  # WebGL2 capability probe, independent status store & collectors
tests/
  vehicle/
  world/
  controls/
  engine/
  integration/
docs/
  ARCHITECTURE.md
  PHYSICS.md        # To be added in Milestone 1
  ASSETS.md
  DEVELOPMENT_LOG.md
  ASSET_CREDITS.md
```

## 4. Verified Stack & Dependency Compatibility Matrix

Verified directly against `registry.npmjs.org` on **2026-12-25** against local **Node.js `v24.21.0`** / **npm `12.0.2`**:

| Package | Pinned Target | Verified Latest | Key Peer / Engine Constraints | Compatibility Verdict |
| --- | --- | --- | --- | --- |
| `typescript` | **`6.0.3`** | `7.1.2` | `typescript-eslint@8.77.0` requires `typescript: ">=4.8.4 <6.1.0"` | **Pin `6.0.3`.** TS `7.1.2` is currently incompatible with `typescript-eslint`. (Fallback: `5.9.3` only if an unexpected TS 6.0 tool issue arises.) |
| `typescript-eslint` | `8.77.0` | `8.77.0` | `eslint: "^8.57.0 \|\| ^9.0.0 \|\| ^10.0.0"`, `typescript: ">=4.8.4 <6.1.0"`, Node `>=21.1.0` | Compatible with `eslint@10` + `typescript@6.0.3`. |
| `eslint` | `10.17.0` | `10.17.0` | Node `^20.19.0 \|\| ^22.13.0 \|\| >=24` (flat config only) | Compatible with Node `24.21.0`. |
| `@eslint/js` | `10.0.1` | `10.0.1` | `eslint: "^10.0.0"` | Compatible. |
| `eslint-plugin-react-hooks` | `7.1.1` | `7.1.1` | `eslint: ... \|\| ^10.0.0` | Compatible. |
| `eslint-plugin-react-refresh` | `0.5.8` | `0.5.8` | `eslint: "^9 \|\| ^10"` | Compatible. |
| `globals` | `17.15.1` | `17.15.1` | Node `>=18` | Compatible. |
| `vite` | `8.4.6` | `8.4.6` | Node `^20.19.0 \|\| >=22.12.0` | Compatible with all selected Vite plugins below. |
| `@vitejs/plugin-react` | `6.4.0` | `6.4.0` | `vite: "^8.0.0"` | Matches Vite `8.4.6`. |
| `react` / `react-dom` | `19.3.1` | `19.3.1` | `react-dom` requires `react: "^19.3.1"` | Compatible. |
| `@types/react` / `@types/react-dom` | `19.3.4` / `19.3.0` | `19.3.4` / `19.3.0` | `@types/react-dom` requires `@types/react: "^19.3.0"` | Compatible. |
| `@types/node` | `24.19.5` | `26.6.12` | Matches Node `24.21.0`; satisfies `vite` & `vitest` peer ranges (`>=24.0.0`) | Pin `24.19.5` to match runtime major. |
| `three` / `@types/three` | `0.188.0` | `0.188.0` | Forced `WebGLRenderer` (WebGL2 baseline; WebGPU not required) | Compatible. |
| `@dimforge/rapier3d` | `0.21.0` | `0.21.0` | External `.wasm` asset (no base64 bloat) | **Preferred.** Verify WASM load in dev, build, and preview. |
| `@dimforge/rapier3d-compat` | *(fallback only)* | `0.21.0` | Base64-inlined WASM (+~1 MB+ gzipped in JS bundle) | Do **not** install unless external `.wasm` hits an unresolvable blocker. |
| `vite-plugin-wasm` | `3.6.0` | `3.6.0` | `vite: "^2 \|\| ... \|\| ^8"` | Compatible with Vite `8.4.6` for Rapier external WASM. |
| `vite-plugin-top-level-await` | *(if needed)* | `1.6.0` | `vite: ">=2.8"` | Only add if build target/Safari requires transforming top-level await. |
| `zustand` | `5.1.1` | `5.1.1` | `react: ">=18.0.0"` (optional peer) | Low-frequency UI/settings state only. |
| `vitest` | `5.1.2` | `5.1.2` | `vite: "^6.4.0 \|\| ^7.0.0 \|\| ^8.0.0"`, `@types/node: ">=24.0.0"`, Node `>=24.0.0` | Compatible. |
| `@playwright/test` | `1.66.1` | `1.66.1` | Node `>=20` | Compatible. |
| `vite-plugin-pwa` | `2.0.0` *(defer to M6)* | `2.0.0` | `vite: "^3.1.0 \|\| ... \|\| ^8.0.0"`, Node `>=20.19.0` | Verified Vite 8 compatible; keep service worker disabled until M6. |

### Rapier3D WASM Verification Requirement

Because `@dimforge/rapier3d@0.21.0` loads an external `.wasm` binary, Milestone 0 must explicitly verify WASM loading across **all three modes**:
1. **Development (`npm run dev`):** Vite serves and instantiates the `.wasm` module with zero console/MIME errors.
2. **Production build (`npm run build`):** `dist/` contains the emitted `.wasm` asset (not accidentally inlined or dropped) with clean bundler output.
3. **Production preview (`npm run preview`):** Browser fetches `.wasm` with `application/wasm` MIME type, initializes Rapier, and executes live physics steps under Playwright verification.

## 5. Fixed-Timestep Loop & Overflow Handling

Physics advances at a fixed step of `FIXED_DT = 1 / 60` (`16.6667 ms`). Rendering runs on `requestAnimationFrame` with interpolation factor `alpha = accumulator / FIXED_DT` (guaranteed in `[0, 1)`).

### Consistent Overflow Budget

Five catch-up steps at 60 Hz consume **`5 * (1 / 60) = 83.3333 ms`**, not `100 ms`. Allowing a `100 ms` accumulator with a 5-step cap leaves `~16.67 ms` of unconsumed debt after a stall, causing persistent slow-motion drift or perpetual max-step execution.

To prevent instability and spiral-of-death bursts:

- `FIXED_DT = 1 / 60` (`0.0166667 s`)
- `MAX_STEPS_PER_FRAME = 5`
- `MAX_FRAME_DELTA = 0.1` (`100 ms` clamp on incoming frame delta to bound tab stalls)
- `MAX_ACCUMULATOR = MAX_STEPS_PER_FRAME * FIXED_DT` (`≈ 0.0833333 s` — exact capacity of 5 fixed steps)

Per frame:

1. **Sanitize incoming delta:** If `rawDt <= 0` or non-finite, skip step accumulation; otherwise `clampedDt = Math.min(rawDt, MAX_FRAME_DELTA)`.
2. **Bound accumulator before stepping:**
   - Compute `nextAccumulator = accumulator + clampedDt`.
   - If `nextAccumulator > MAX_ACCUMULATOR`, record `excess = nextAccumulator - MAX_ACCUMULATOR` in diagnostics (`droppedTimeMs += excess * 1000`, `overflowCount += 1`) and clamp `accumulator = MAX_ACCUMULATOR`.
   - Otherwise `accumulator = nextAccumulator`.
3. **Consume fixed steps:**
   - Loop `while (accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME)`: call `onFixedUpdate(FIXED_DT)`, subtract `FIXED_DT`, increment `steps`.
4. **Post-loop safety guard (floating-point overshoot / slow ticks):**
   - If `steps === MAX_STEPS_PER_FRAME && accumulator >= FIXED_DT`, record the remaining `accumulator` in `droppedTimeMs` / `overflowCount` and **discard it** (`accumulator = 0`).
   - Do **not** carry multi-step backlog into the next frame.
5. **Lifecycle resets:** On `pause`, `resume`, `visibilitychange` (hidden → visible), or WebGL context restoration, reset `lastTimestamp = null` and `accumulator = 0` so resuming never triggers a catch-up burst.
6. **Interpolation:** Pass `alpha = Math.min(Math.max(accumulator / FIXED_DT, 0), 1)` to `onRender(alpha)`.

This guarantees simulation time never explodes after tab suspension, never diverges due to unconsumed 100 ms vs 83.33 ms debt, and visibly reports dropped simulation time in diagnostics when a device is chronically overloaded.

## 6. Hybrid Physics Adapter & VehicleDynamics Boundary

Critical ownership rule: **Rapier owns the single chassis rigid body.** Neither subsystem maintains a second vehicle kinematics simulation.

```text
InputManager (normalized VehicleInput)
        │
        ▼
VehicleDynamics (src/vehicle/)
  - Reads chassis kinematic snapshot (pos, rot, linVel, angVel) from adapter
  - Reads WheelContact[] returned by adapter
  - Computes steering geometry (speed-sensitive; bicycle model ref only)
  - Computes suspension spring/damper forces, weight transfer approx.
  - Computes tire longitudinal/lateral forces, braking, ABS/TCS, drag, rolling res.
  - Submits per-wheel ForceAtPoint / Torque commands to adapter
        │
        ▲  WheelContact[] + ChassisState (plain TS objects; zero Rapier imports)
        │  ForceAtPoint[] + Torque
        ▼
PhysicsWorld adapter (src/physics/)
  - Owns Rapier World, colliders, collision layers, chassis RigidBody
  - Executes Rapier wheel raycasts (excluding chassis collider)
  - Returns normalized WheelContact data per wheel
  - Applies queued forces/torques to the Rapier chassis body
  - Steps world.step() at FIXED_DT
```

### Explicit Responsibilities

| Responsibility | `PhysicsWorld` (Rapier adapter) | `VehicleDynamics` |
| --- | --- | --- |
| Rapier `World` lifecycle & WASM init | **Owns** | Never imports Rapier |
| Chassis `RigidBody` & environment colliders | **Owns** | Reads snapshot only |
| Collision layers / raycast filters | **Owns** | None |
| Wheel-ground raycasts | **Executes** and emits `WheelContact` (`hit`, `distance`, `point`, `normal`, `surfaceId`, `colliderHandle`) | **Consumes** contact data |
| Suspension spring/damper math | None | **Owns** |
| Tire slip, grip, weight transfer, drag, rolling resistance | None | **Owns** |
| Steering angle, ABS, traction control, engine braking | None | **Owns** |
| Applying calculated forces/torques to chassis | **Executes** via adapter API | **Calculates & requests** |

### Why this matters
- Keeps `VehicleDynamics` 100% pure TypeScript and unit-testable in Vitest without needing WASM for tire/suspension math tests.
- Prevents Rapier API leakage across the codebase.
- Ensures a clean single point of origin rebasing inside `PhysicsWorld`.

## 7. WebGL Context-Loss & Restoration Handling

Mobile browsers (especially iOS Safari) and GPU driver resets can drop the WebGL2 context at any time. `Renderer` must register listeners on the `<canvas>` element and remove them in `dispose()`:

1. **`webglcontextlost` event:**
   - Call `event.preventDefault()` so the browser is permitted to restore the context.
   - Increment `contextLossCount` and set independent renderer diagnostic state to `context_lost`.
   - Pause `GameLoop` immediately (stop render calls and physics stepping; prevent accumulator buildup).
   - Surface a calm, unobtrusive recovery overlay (`ContextFallback`): informs the user that graphics are recovering, and exposes a manual **Reload** button (also prominently highlighted if restoration does not succeed within a configurable timeout, e.g. `6 s`).
2. **`webglcontextrestored` event:**
   - Re-verify WebGL2 context validity and re-apply renderer configuration (tone mapping, output color space, pixel ratio, viewport dimensions).
   - Trigger a subsystem resource-restoration hook so custom shaders, render targets, textures, and post-processing passes (added in M3+) can re-upload/rebuild cleanly.
   - Reset `GameLoop` timing (`lastTimestamp = null`, `accumulator = 0`) to prevent post-restore bursts.
   - Set renderer diagnostic state to `restored` (then `ready` after the first clean rendered frame).
   - Dismiss the recovery overlay and resume rendering (preserving user pause state if the player had paused before context loss).
3. **Unrecoverable / WebGL2 unavailable:**
   - Render a clean, non-crashing fallback screen with actionable guidance and a **Reload** button.
   - Never loop retries infinitely.

## 8. Expanded Independent Diagnostics

Diagnostics (`src/diagnostics/`) report **four independent channels** so failures in rendering never mask physics state (and vice versa). The React `DiagnosticsOverlay` subscribes on a throttled interval (`~4–5 Hz`) — never per frame.

| Channel | Independent Status Enum | Key Metrics Reported |
| --- | --- | --- |
| **1. Renderer initialization** | `pending` \| `initializing` \| `ready` \| `context_lost` \| `restored` \| `unavailable` \| `error` | WebGL2 support flag, renderer/vendor string (graceful fallback if masked), canvas CSS & backing-store size, DPR, `contextLossCount`, last error |
| **2. Rapier WASM initialization** | `pending` \| `loading` \| `ready` \| `error` | Package version (`0.21.0`), init duration (ms), WASM mode (`external` vs `compat`), last error |
| **3. Physics stepping** | `idle` \| `stepping` \| `paused` \| `error` | Fixed `dt` (ms), total steps executed, `stepsLastFrame`, `accumulatorMs`, `overflowCount`, `droppedTimeMs`, last step duration (ms), M0 smoke-test body `y` position & settled flag |
| **4. GPU & frame statistics** | *(live telemetry)* | `fps`, `frameTimeMs`, `drawCalls`, `triangles`, `geometries`, `textures`, `programs`, active pixel ratio |

## 9. High-Level Data Flow (Target)

```text
InputManager (Pointer / Keyboard / Gamepad / Tilt)
        │  normalized VehicleInput
        ▼
GameEngine (fixed 1/60s GameLoop, overflow discarded)
        │
        ├──► VehicleDynamics ◄───(ChassisState, WheelContact[])───► PhysicsWorld (Rapier3D)
        │          └────────(ForceAtPoint[], Torque)──────────────►        │
        │                                                                  │
        ├──► WorldStreamer / OriginRebaser ◄───────────────────────────────┤
        ├──► WeatherManager / TrafficManager                               │
        ├──► CameraManager (cockpit anchor + damping)                      │
        ├──► AudioManager (throttled telemetry)                            │
        ├──► Renderer (Three.js WebGL2, rAF, context-loss safe)            │
        └──► Diagnostics (4 independent channels, throttled)               │
                                                                           ▼
                                              React UI (Zustand — low-frequency only)
```

## 10. Milestone 0 Scope (Foundation Only)

- Initialize `git`, scaffold Vite `8.4.6` + React `19.3.1` + strict TypeScript `6.0.3` + ESLint `10.17.0` + Vitest `5.1.2` + Playwright `1.66.1`.
- Configure `@dimforge/rapier3d@0.21.0` with `vite-plugin-wasm@3.6.0` and verify WASM loading in **dev, production build, and production preview**.
- Implement `GameLoop` with exact `MAX_ACCUMULATOR = MAX_STEPS_PER_FRAME * FIXED_DT` overflow discard and lifecycle resets.
- Implement `Renderer` with WebGL2 capability detection, `webglcontextlost`/`webglcontextrestored` handling, recovery/reload overlay, resize handling, and clean `dispose()`.
- Implement `PhysicsWorld` adapter smoke test (static ground collider + falling test body, no vehicle dynamics yet).
- Render a minimal dark night-tinted Three.js WebGL2 scene (ground plane, subtle horizon fog, reference geometry).
- Expose the 4-channel `DiagnosticsOverlay` (toggleable, throttled updates).
- Verify desktop and mobile viewports in Playwright (explicitly labeled as emulated when run without physical devices).
- **Explicitly excluded from M0:** Vehicle dynamics, steering/suspension/tires, procedural spline road, forest scenery, weather, traffic, cockpit model, audio playback, and active PWA service-worker caching.
