# Endless Night Drive — Development Log

## 2026-12-25 — Repository Audit & Milestone 0 Planning

### Summary
- Performed initial workspace and toolchain audit prior to any code scaffolding.
- Confirmed repository is **greenfield**: only `Prompts/First Prompt.md` and `Prompts/PRD.md` exist. No `git` repository, `package.json`, source files, or tests exist yet.
- Verified local environment:
  - Node.js: `v24.21.0`
  - npm: `12.0.2`
  - Other package managers (`pnpm`, `yarn`, `bun`): not installed
  - Git binary: available (`/usr/bin/git`), workspace not initialized
- Researched current npm versions and known compatibility risks (TypeScript 7 vs `typescript-eslint`, Vite 8 peer deps with `vite-plugin-pwa`, external WASM `@dimforge/rapier3d` vs base64-inlined `@dimforge/rapier3d-compat`).
- Audited open-source driving project candidates named in `PRD.md` (see audit report and `docs/ASSETS.md`).
- Created baseline documentation:
  - `docs/ARCHITECTURE.md`
  - `docs/DEVELOPMENT_LOG.md`
  - `docs/ASSETS.md`
  - `docs/ASSET_CREDITS.md`

### Verification Performed
- Directory inspection and local CLI toolchain check executed.
- No build, type-check, lint, or browser tests exist yet to run.

### Pending Decisions / Next Gate
- Awaiting user approval on:
  1. Proceeding with Milestone 0 scaffolding (`git init`, Vite/React/TS setup, minimal Three.js WebGL2 scene, Rapier3D smoke test, diagnostics, Vitest, Playwright).
  2. Exact package pinning choices (TS `6.x` vs `7.x`, Vite `7.x` vs `8.x`, `@dimforge/rapier3d` vs `-compat`).
  3. Whether to defer `vite-plugin-pwa` wiring to Milestone 6 or include a minimal shell manifest in Milestone 0.
  4. Target baseline desktop and mobile test devices/browsers.

## 2026-12-25 — Architecture Amendments & Live Dependency Verification

### Summary
- Verified exact live npm versions, `peerDependencies`, and `engines` directly from `registry.npmjs.org` against local Node `v24.21.0`.
  - Confirmed `typescript-eslint@8.77.0` requires `typescript: ">=4.8.4 <6.1.0"` — pinning **`typescript@6.0.3`** (blocking `7.1.2` for now).
  - Confirmed Vite `8.4.6` compatibility across `@vitejs/plugin-react@6.4.0`, `vitest@5.1.2`, `vite-plugin-pwa@2.0.0`, and `vite-plugin-wasm@3.6.0`.
  - Confirmed `@dimforge/rapier3d@0.21.0` and `@dimforge/rapier3d-compat@0.21.0` are both current; keeping external-WASM `@dimforge/rapier3d@0.21.0` as the target (with dev, build, and preview verification required).
  - Confirmed `eslint@10.17.0` compatibility across `@eslint/js@10.0.1`, `typescript-eslint@8.77.0`, `eslint-plugin-react-hooks@7.1.1`, and `eslint-plugin-react-refresh@0.5.8`.
- Updated `docs/ARCHITECTURE.md` with all five requested amendments:
  1. Fixed-timestep overflow handling (`MAX_ACCUMULATOR = MAX_STEPS_PER_FRAME * FIXED_DT = 83.33 ms`, `MAX_FRAME_DELTA = 100 ms`, explicit excess backlog discard + `overflowCount`/`droppedTimeMs` metrics).
  2. Clear physics adapter (`PhysicsWorld`) vs `VehicleDynamics` boundary (Rapier raycasts and plain contact data in adapter; suspension/tire/steering math in `VehicleDynamics`).
  3. WebGL2 context-loss (`webglcontextlost`) and restoration (`webglcontextrestored`) lifecycle with paused loop, recovery/reload overlay, and resource-rebuild hook.
  4. Four independent diagnostics channels: renderer initialization, Rapier WASM initialization, physics stepping, and GPU/frame statistics.
  5. Live-verified dependency compatibility matrix and mandatory Rapier WASM checks in dev, production build, and production preview.
- Kept `Prompts/PRD.md` completely unchanged (no locked product decisions altered).

### Next Gate
- Present final Milestone 0 implementation plan and wait for approval to scaffold Milestone 0. Do not start Milestone 1 or vehicle dynamics.

## 2026-12-25 — Milestone 0 Implementation Complete

### Features Implemented
- Initialized Git repository, `.gitignore`, strict TypeScript `6.0.3`, Vite `8.4.6` (with `vite-plugin-wasm@3.6.0`), React `19.3.1`, ESLint `10.17.0` flat config (including rule forbidding React imports in `src/{engine,physics,diagnostics}/`), Vitest `5.1.2`, and Playwright `1.66.1`.
- Fixed-timestep `GameLoop` (`src/engine/GameLoop.ts`): `FIXED_DT = 1/60`, `MAX_STEPS_PER_FRAME = 5`, `MAX_FRAME_DELTA = 0.1`, `MAX_ACCUMULATOR = 5 * (1/60) ≈ 83.33 ms`, explicit excess backlog discard, safety guard after max steps, overflow counters (`overflowCount`, `droppedTimeMs`), lifecycle clock resets on `pause`/`resume`/`visibilitychange`/restore.
- WebGL2 `Renderer` (`src/engine/Renderer.ts`) + probe (`src/diagnostics/webgl.ts`): forced `WebGLRenderer`, ACES filmic tone mapping, sRGB color space, capped DPR (`<= 2`), `ResizeObserver` + window resize, `webglcontextlost` (`preventDefault()`, pauses loop, recovery overlay + Reload fallback with 6s timeout), `webglcontextrestored` (re-configures renderer, triggers scene resource hook, resets loop clock, resumes rendering), clean `dispose()`.
- Rapier3D external WASM adapter (`src/physics/PhysicsWorld.ts`): dynamic async import of `@dimforge/rapier3d@0.21.0`, static ground collider + falling smoke-test dynamic body, `castWheelRay()` adapter boundary returning plain `WheelContact` (no Rapier types exposed; zero vehicle dynamics implemented).
- Minimal Milestone 0 `SceneManager` (`src/engine/SceneManager.ts`): dark night ground plane, grid, fog, distance markers, and visual proxy synced to Rapier smoke-test body.
- Independent 4-channel diagnostics (`src/diagnostics/`, `src/ui/DiagnosticsOverlay.tsx`): renderer init, Rapier WASM init, physics stepping, GPU/frame stats, polled at `250 ms` (never per-frame React state).
- Thin React shell (`src/app/App.tsx`, `src/ui/ContextFallback.tsx`, `src/state/gameStore.ts`) with responsive safe-area layout (`100dvh`, non-overlapping mobile diagnostics panel).

### Dependencies Installed (Exact Pinned)
- Runtime: `@dimforge/rapier3d@0.21.0`, `react@19.3.1`, `react-dom@19.3.1`, `three@0.188.0`, `zustand@5.1.1`
- Dev: `typescript@6.0.3`, `vite@8.4.6`, `@vitejs/plugin-react@6.4.0`, `vite-plugin-wasm@3.6.0`, `@types/react@19.3.4`, `@types/react-dom@19.3.0`, `@types/three@0.188.0`, `@types/node@24.19.5`, `eslint@10.17.0`, `@eslint/js@10.0.1`, `typescript-eslint@8.77.0`, `eslint-plugin-react-hooks@7.1.1`, `eslint-plugin-react-refresh@0.5.8`, `globals@17.15.1`, `vitest@5.1.2`, `@playwright/test@1.66.1`

### Verification Results (Actual)
- `npm run typecheck`: PASS (`tsc --noEmit`, 0 errors)
- `npm run lint`: PASS (`eslint .`, 0 errors, 0 warnings)
- `npm test`: PASS (`vitest run` — 1 file, 6/6 tests passed in 107 ms)
- `npm run build`: PASS (`vite build` in 191 ms; emitted external `dist/assets/rapier_wasm3d_bg-C6GCbKVJ.wasm` at `3,082.10 kB` / `1,187.63 kB` gzip and lazy `rapier-*.js` chunk at `295.11 kB` / `51.50 kB` gzip)
- `npm run test:e2e` (production preview, `vite preview`): PASS (4/4 tests in 6.2 s — `desktop-chrome` 1280×720 and `mobile-emulated` 390×844 touch; external `.wasm` HTTP 200 with `application/wasm` MIME; falling body settled at `y = 0.400`; simulated `webglcontextlost`/`restored`; simulated WebGL2-unavailable fallback with independent Rapier init; zero console/page errors)
- `PW_MODE=dev npx playwright test` (dev server, `vite`): PASS (4/4 tests in 7.2 s — note: `vite-plugin-wasm` serves an ESM wrapper as `text/javascript` alongside the raw `.wasm` binary as `application/wasm` in dev mode; zero console/page errors)

### Known Limitations
- Browser checks ran in headless Chromium using SwiftShader software WebGL2 (`~22–25 FPS` under CPU rendering, which intentionally exercised and verified overflow discard!).
- Mobile testing was **emulated** (`390×844` Pixel 7 profile with touch). Physical iOS Safari and Android Chrome device compatibility have **not** been tested yet.
- `vite-reporter` warns that the main `index-*.js` chunk (`788 kB` raw / `209 kB` gzip) exceeds 500 kB due to Three.js; code-splitting/manual chunks can be added later.
- External `.wasm` is `3.08 MB` raw (`1.19 MB` gzip); ensure production hosting serves `.wasm` with `application/wasm` and gzip/Brotli compression.
- `fsevents@2.3.3` optional install script was blocked by npm `allowScripts` policy (non-blocking).
- PWA service worker (`vite-plugin-pwa`) is intentionally deferred to Milestone 6.

### Next Milestone
- Awaiting user review of Milestone 0 and approval before starting Milestone 1 (driving prototype: basic test road, Rapier chassis, custom 4-wheel dynamics, cockpit camera, keyboard + basic touch controls).

## 2026-12-25 — Milestone 1 Driving Prototype Complete

### Features Implemented
- **Continuous closed test road (`src/world/TestRoad.ts`):** Deterministic C2-smooth Catmull-Rom highway loop (`~3.2 km` perimeter, `12 m` asphalt + `3 m` shoulders + gentle outer bank), retro-reflective yellow center dashes and white edge lines, instanced roadside delineator posts, sparse lamp poles with warm additive ground light pools (`1` instanced draw call; replaced initial per-lamp `PointLight`s to fix mobile/SwiftShader shader cost), and shared exact vertex/index buffers between Three.js and Rapier trimesh collider.
- **Rapier3D physics adapter (`src/physics/PhysicsWorld.ts`):** Owns the single `1,500 kg` chassis rigid body (`setAdditionalMassProperties` with collider mass `0`, lowered CoG `(0, -0.16, -0.06)`, realistic sedan inertia tensor), road trimesh + safety floor, wheel raycasts excluding chassis collider, force/torque application, resting damper, and `resetVehicle()` at exact equilibrium ride height (`0.61 m`).
- **Pure-TS 4-wheel vehicle dynamics (`src/vehicle/VehicleConfig.ts`, `src/vehicle/VehicleDynamics.ts`):** Zero Rapier/Three.js imports (enforced by ESLint). Implements speed-sensitive steering taper (`30° → ~5.4°`), faster return-to-center damping, Ackermann steering geometry, independent clamped spring/damper suspension (asymmetric bump/rebound) + axle anti-roll bars, `tanh` lateral tire grip curve with low-speed regularization and subtle understeer bias, combined-slip friction circle clamping, RWD drive + 6-speed automatic transmission with smooth reverse transition, 62/38 braking bias + ABS/TCS, handbrake, rolling resistance, aerodynamic drag, and low-speed static hold.
- **Procedural cockpit, vehicle visuals & headlights (`src/vehicle/VehicleVisuals.ts`, `src/engine/CameraManager.ts`):** First-person cockpit default (driver-eye anchor `(-0.36, 1.13, -0.18)`, FOV `72°`, near `0.05`) with animated steering wheel, live canvas instrument cluster (`km/h`, gear, RPM bar, `LTS`/`ABS`/`TCS`), hood edge, A-pillars, mirrors, paired toggleable `SpotLight` headlights (`L`), brake/taillights, animated 4 wheels, subtle damped head sway, and optional smooth external chase camera (`C`).
- **Platform-independent controls & minimal HUD (`src/controls/`, `src/ui/`):** Normalized `InputManager` (brake overrides throttle), keyboard controller (`WASD`/Arrows, `Space`, `C`, `L`, `R`, `P`/`Esc`), multitouch Pointer Events `TouchController` (`pointerId` keyed, `pointercancel`/`lostpointercapture` cleanup, `touch-action: none` strictly on pads), minimal `HUD`, `PauseMenu`, `ContextFallback` (with accessible Diagnostics toggle), and collapsible 4-channel `DiagnosticsOverlay` now including live vehicle telemetry.
- **Documentation & tests:** Added `docs/PHYSICS.md`, pure-TS Vitest suites (`tests/vehicle/vehicleDynamics.test.ts`, `tests/controls/inputManager.test.ts`), and Playwright driving E2E suite (`tests/integration/drive.spec.ts`). Removed superseded M0 `smoke.spec.ts`.

### Verification Results (Actual)
- `npm run typecheck`: PASS (0 errors)
- `npm run lint`: PASS (0 errors, 0 warnings — includes ESLint boundary rules forbidding React in simulation and forbidding Rapier in `src/{vehicle,controls}/`)
- `npm test`: PASS (**3 files, 16/16 tests passed** in `122 ms`)
- `npm run build`: PASS (Vite `8.4.6` in `199 ms`; external `dist/assets/rapier_wasm3d_bg-C6GCbKVJ.wasm` at `3,082.10 kB` / `1,187.63 kB` gzip)
- `npm run test:e2e` (production preview): PASS (**5 passed, 1 skipped** in `19.0 s` — touch test skipped on desktop project; external `.wasm` served HTTP 200 with `application/wasm`)
- `PW_MODE=dev npx playwright test` (dev server): PASS (**5 passed, 1 skipped** in `15.8 s` — zero console/page errors)

### Bugs Caught & Fixed During Verification
1. Per-lamp `PointLight`s starved WebGL2 shader/fragment cost under SwiftShader (~70s timeouts); replaced with a single instanced additive ground light-pool decal pass (dropped preview E2E runtime from `70 s` to `19 s`!).
2. `resetVehicle()` spawned at `0.92 m` (above `0.75 m` ray length) causing transient `0/4` grounding on reset; changed spawn height to equilibrium `0.61 m`.
3. `ContextFallback` backdrop intercepted clicks on the top-bar `Diag` button; added an explicit `Show Diagnostics` button on `ContextFallback` and raised `.diag-panel` z-index.
4. Fixed starfield positioning to follow vehicle XZ so stars populate the sky around the entire loop.
5. Fixed unit test longitudinal sign expectation (`+longitudinalForceN` = along `wForward = -Z`, world force `< 0`).

### Known Limitations
- **Driving feel awaits human playtesting:** Automated tests confirm stability, acceleration, steering, braking, reverse transition, reset, camera, lights, pause, and multitouch mechanics — actual subjective driving feel should be evaluated interactively (`npm run dev`).
- **Physical mobile devices untested:** Mobile checks were **Playwright emulation only** (`390×844`). Real iOS Safari and Android Chrome testing are still pending.
- **Procedural M1 cockpit placeholder:** The curved top rim of the procedural steering wheel slightly clips the `L` of `LTS` and the bottom edge of `KM/H` on the canvas instrument cluster; final cockpit modeling and camera alignment belong to Milestone 3.
- **No forest, weather, traffic, or audio yet:** Intentionally deferred to Milestones 2–5 per PRD.

### Next Gate
- User interactive drive test & feel feedback (steering weight, suspension softness, acceleration/braking curve, cockpit FOV) prior to tuning pass or starting Milestone 2 (endless spline road generation, chunk streaming, forest scenery, object pooling, origin rebasing).

## 2026-12-25 — Milestone 1 Handling & Chase-Camera Stability Pass

### Root-Cause Findings (Measured Before Changing Constants)
1. **Chase-view jumping / jerking:** Road trimesh audit showed `5,046` triangles with `0` inverted normals (`minNy = 0.8546`). Closed-loop 6-DOF suspension check showed idle vertical bounce of only `5.43 mm` and `vy = 0.0000 m/s` during full straight acceleration (`0 → 171 km/h`). The visible jerking came from **physics-to-render mismatch**: `GameEngine` discarded `GameLoop`'s interpolation `alpha`, snapping the vehicle mesh strictly to discrete fixed steps inside `fixedUpdate()` (causing up to `~1.47 m` visual jumps on `0 → 2` tick frames at `160 km/h`) relative to the smoothly `lerp`ed chase camera, plus a missing `updateMatrixWorld(true)` before camera sampling.
2. **High-speed steering instability (`160–171 km/h`):** Uncapped power curve hit `171.1 km/h`, where steering taper still allowed **`8.72°` wheel angle** (`>10 G` requested lateral acceleration) with a fast `3.4 /s` turn-in rate. A `0.5 s` tap of `D` spiked yaw rate to **`31.5°/s`**, swung heading **`-30.8°`**, and lingered sideways for `1.5+ s` after release.

### Changes Applied
- Added **physics-to-render interpolation** (`lerp` position/steering/rayLength, `slerp` orientation via `alpha ∈ [0, 1)`) in `GameEngine.ts` + `VehicleVisuals.ts` + `SceneManager.ts`, plus `updateMatrixWorld(true)` before updating either camera.
- Smoothed `CameraManager.ts` chase camera with heading-based mounting (attenuated pitch `25%`) and decoupled exponential smoothing for position and look-ahead target.
- Added configurable **`maxSpeedKmh: 125`** (smooth fade starting at `84%`), targeting comfortable cruising at `70–110 km/h`.
- Retuned **speed-sensitive steering** (`28°` standstill → `1.6°` asymptotic / **`~2.24°` at `125 km/h`**) and speed-sensitive turn-in rate (`3.2 /s` low → `1.45 /s` highway; return `5.0 /s`).
- Added **yaw-rate stability damping** (`1,800`, speed-scaled, `1.65×` boost on steering release), stronger rear grip bias (`1.18` vs `1.00` front for progressive understeer), slightly firmer `corneringStiffness: 7.4`, `tireFrictionMu: 1.05`, softer springs (`26.5k / 25k N/m`), clamped `compVelocity` (`±2.5 m/s`), and earlier calm 6-speed auto upshifts.
- Added permanent closed-loop 6-DOF stability regression test (`tests/vehicle/handlingStability.test.ts`).

### Verification Results (Actual)
- `npm run typecheck`: PASS (0 errors)
- `npm run lint`: PASS (0 errors, 0 warnings)
- `npm test`: PASS (**4 files, 19/19 tests passed** in `193 ms`) — measured at top highway speed (`~125 km/h`, `0.5 s` full steer tap + release): `maxWheel = 2.24°`, `maxYawRate = 6.8°/s` (down from `31.5°/s`), `residualYaw = 0.40°/s`, `maxRoll = 0.15°`, `4/4` grounded.
- `npm run build`: PASS (`194 ms`)
- `npm run test:e2e` (preview): PASS (**5 passed, 1 skipped** in `15.6 s`)

### Next Step
- Ready for your interactive re-drive (`npm run dev`) to confirm steering weight, cruising comfort, and chase-camera smoothness before starting Milestone 2.

## 2026-12-25 — Turn-Drift Physics Fix & Rigid-Distance Chase Camera

### Root Causes Found
1. **Drifting & over-steering in turns:** The previous road loop had a tight `R = 129.2 m` curve (`0.95 G` required at `125 km/h`!) and the old steering curve still allowed `7.56°` @50 km/h (`0.95 G`), `5.02°` @70 km/h (`1.23 G`), `3.78°` @90 km/h (`1.53 G`), and `2.78°` @125 km/h (`2.17 G`) — **2.3× to 6.2× past comfortable tire grip!**
2. **Remaining chase-view jumping / jerking:** Exponential `lerp` on chase camera position (`1 - exp(-8.5 * dt)`) lagged `v / 8.5 ≈ 4.0 m` behind the car at highway speed, so any frame-time variation caused visible longitudinal rubber-banding relative to the car. Additionally, `TestRoad` `4.0 m` chord spacing created up to `1.77°` triangle-edge steps across curves, and `VehicleDynamics` computed contact-point velocity relative to geometric origin instead of exact Center of Mass.

### Changes Applied
- Replaced arbitrary curve taper with a **lateral-acceleration-capped steering law** (`maxLateralAccelMs2 = 5.6 m/s² ≈ 0.57 G`): `~28°` standstill → `4.3° @50` → `2.3° @70` → `1.4° @90` → `0.73° @125 km/h`.
- Increased `corneringStiffness` (`7.4 → 10.5`), `tireFrictionMu` (`1.05 → 1.12`), rear grip bias (`1.18 → 1.24`), and `yawDampingCoeff` (`1800 → 2400`). Fixed `pointVel` lever arm to use exact world CoM.
- Rebuilt `TestRoad.ts` into a wider `4.35 km` loop (`minRadius: 129.2 → 244.2 m`, `maxSlope: 0.67%`, fine `2.5 m` sampling cutting max angle step `1.77° → 0.59°`).
- Added low-pass filter (`α = 0.35`) on suspension `compVelocity`, clamped `±2.0 m/s`, and increased damping toward near-critical (`3900/5400` F, `3700/5200` R).
- Replaced lagging chase-camera `lerp` with **fixed trailing distance (`6.5 m`) along a smoothly damped heading** and damped vertical height (`CameraManager.ts`), plus shortest-arc wheel spin interpolation (`VehicleVisuals.ts`).
- Recommendation on assisted steering: fix base manual steering first (done here); keep optional lane-keep/cruise assistance (PRD §5.7) as an opt-in relaxation feature rather than a crutch for unstable physics.

### Verification Results (Actual)
- `npm run typecheck`: PASS
- `npm run lint`: PASS (0 errors, 0 warnings)
- `npm test`: PASS (**4 files, 20/20 passed**)
  - `@70 km/h` (1.0 s sustained turn): `maxBodySlip = 1.35°`, `maxYawRate = 9.3°/s`
  - `@100 km/h` (1.0 s sustained turn): `maxBodySlip = 1.13°`, `maxYawRate = 5.1°/s`
  - `@125 km/h` (0.5 s tap + release): `maxWheel = 0.75°`, `maxYawRate = 2.7°/s`, `residualYaw = 0.02°/s`, `maxRoll = 0.08°`, `4/4` grounded
- `npm run build`: PASS (`208 ms`)
- `npm run test:e2e` (preview): PASS (**5 passed, 1 skipped** in `17.3 s`)

## 2026-12-25 — Steering Turn-In Balance (Post Chase-Cam Fix)

### Feedback Confirmed
- Chase-view jumping/jerking is **confirmed fixed** by the user.
- Previous pass (`a_y,max = 5.6 m/s²` + constant `yawDampingCoeff = 2,400`) over-clamped turning and fought active steering inputs (`2.7°/s` yaw @125 km/h).

### Adjustments Applied
- Raised `maxLateralAccelMs2` to **`8.6 m/s²`** (`~0.88 G`, still comfortably below `μ = 1.15` grip): `~30°` standstill → `6.6° @50` → `3.5° @70` → `2.1° @90` → `1.1° @125 km/h`.
- Switched to **asymmetric yaw-rate damping**: light while holding `A`/`D` (`420 N·m·s/rad` for responsive turn-in), strong `5.5×` boost when steering is released (snaps dead-straight with zero wobble).
- Slightly raised `steerSpeedTurnInHigh` (`1.8 → 2.5 /s`), `steerSpeedReturn` (`5.6 → 5.8 /s`), `corneringStiffness` (`10.5 → 11.5`), and relaxed rear grip bias (`1.24 → 1.14`) so the car rotates cleanly while staying planted.
- Adjusted cockpit steering wheel visual sweep (`1.45 → 1.15 rad`).

### Verified Lane-Change Metrics (1.2 s sustained turn + release)
- `@70 km/h`: `6.9 m` lateral move, `20.0°` heading, `2.85°` max body slip, `18.1°/s` peak yaw
- `@100 km/h`: `5.0 m` lateral move, `11.6°` heading, `2.75°` max body slip, `11.0°/s` peak yaw
- `@125 km/h`: `4.1 m` lateral move, `8.7°` heading, `2.60°` max body slip, `8.5°/s` peak yaw (`0.5 s` tap settles to `0.10°/s` residual yaw)

## 2026-12-25 — Removed Steering Lockup Cliff >50 km/h (ESC + Flat Shoulder Apron)

### Root Cause (Verified in Live Chromium + Rapier3D)
- Previous `1 / v²` taper dropped steering sharply above `50 km/h` (`10° @40 → 6.6° @50 → 2.7° @80 → 1.7° @100 → 1.1° @125 km/h`), feeling locked straight ahead on highway bends.
- Steep outer ramp berm (`+0.85 m` over `1.4 m` past shoulder) also launched the car (`4/4 → 1/4` grounded) when running wide.

### Changes Applied
- Replaced `1/v²` lockup cliff with smooth speed-sensitive steering floor (`minHighwaySteerAngleRad = 2.6°`, `taper = 1 / (1 + (v/8.5)^1.65)`) giving responsive wheel angles across `50–125 km/h`.
- Added **Electronic Stability Control (ESC)** (`escSideslipGain: 7800` opposing excess body sideslip `> 1.4°` + gentle lateral scrub when handbrake is off), raised `tireFrictionMu: 1.38`, `corneringStiffness: 13.0`, rear grip bias `1.25`, `steerSpeedTurnInHigh: 3.0 /s`, `steerSpeedReturn: 6.2 /s`, and asymmetric release yaw damping (`320` active, `7×` release).
- Widened/flattened road shoulder collider (`+4 m` flat apron + gentle `+0.35 m` verge over `6 m`) so touching the shoulder never flips/launches the car.

### Live Rapier3D Chromium Verification (`91.7 → 103.5 km/h`)
- Holding `D` `+600 ms`: steering `-6.2°`, heading `-1.4° → -10.1°` (`4/4` grounded)
- Holding `D` `+1800 ms`: steering `-5.9°`, heading `-40.5°` (`4/4` grounded throughout)
- Release `+300 ms`: steering `-1.6°`, heading settles smoothly (`-44.3° → -45.1°`, zero fishtail)

### User Sign-Off
- User confirmed driving feel, steering above `50 km/h`, and chase-view smoothness: **"this works"**. Milestone 1 accepted.

## 2026-12-25 — Milestone 2 Endless Forest Highway Complete

### Features Implemented
- **Deterministic endless spline centerline (`src/world/RoadSpline.ts`, `src/world/types.ts`):** Arc-length-indexed C1/C2-continuous highway (`SEGMENT_LENGTH_M = 200 m`, `2.5 m` subdivision), seeded Mulberry32 curvature/elevation knots (`R >= 340 m`, grade `<= 2.2%`), straight calm launch runway, and exact endpoint anchor chaining (`< 1e-9 m` gap across 25 consecutive segments).
- **Road segment generator (`src/world/RoadGenerator.ts`) & object pooling (`src/world/RoadSegment.ts`, `src/world/ObjectPool.ts`):** Per-segment asphalt, gravel shoulders, undulating forest terrain flanks, global-arc-length-synced center dashes & solid edge lines, outer-curve guardrails, instanced delineators, sparse lamp poles with additive ground light pools, and exact shared trimesh collider buffers (wide flat shoulder apron + gentle outer verge lip).
- **World streamer (`src/world/WorldStreamer.ts`):** Maintains **`5` segments ahead, `2` behind (`8` active = `1.6 km`)** with pooled recycling and synchronized Rapier collider add/remove.
- **Atomic origin rebasing (`src/world/OriginRebaser.ts`):** Threshold `800 m` horizontal / `180 m` vertical; atomically translates Rapier chassis, all active road colliders, all visual segments, sky/ridge rings, interpolation snapshots (`prevTelemetry`/`currTelemetry`), and chase camera state while preserving the independent logical odometer (`km`).
- **Procedural instanced forest (`src/environment/ForestGenerator.ts`, `src/environment/TreeManager.ts`):** Two vertex-colored layered pine/spruce variants + roadside boulders rendered via `InstancedMesh` per segment, deterministic clearing modulation, safe clearance outside shoulders/apron, plus distant dark forested ridge ring (`1` draw call) and player-centered starfield dome.
- **Physics adapter updates (`src/physics/PhysicsWorld.ts`):** Keyed per-segment trimesh collider management (`addRoadSegmentCollider`, `removeRoadSegmentCollider`, `translateAllSegmentColliders`, `translateChassisBy`, `resetVehicleTo`). Milestone 1 driving/ESC/suspension tuning kept completely intact.
- **Diagnostics & HUD:** Added `activeSegments`, `currentSegmentIndex`, `rebaseCount` to diagnostics overlay and `0.00 km` odometer chip to desktop HUD (hidden cleanly on narrow mobile portrait viewports).
- **Removed:** Retired `src/world/TestRoad.ts`.

### Verification Results (Actual)
- `npm run typecheck`: PASS (0 errors)
- `npm run lint`: PASS (0 errors, 0 warnings — includes `src/environment/` no-React boundary)
- `npm test`: PASS (**5 files, 25/25 passed** in `323 ms`, including `tests/world/roadSpline.test.ts` validating determinism, `< 1e-9 m` continuity across 25 segments = `5 km`, pool reuse, and origin rebasing invariants)
- `npm run build`: PASS (`277 ms`; external `.wasm` `3,082.10 kB` / `1,187.63 kB` gzip)
- `npm run test:e2e` (preview): PASS (**5 passed, 1 skipped** in `22.5 s`; verified `8` active segments, `4/4` grounded, desktop & mobile-emulated forest screenshots)
- Live segment-boundary crossing probe (Chromium + Rapier3D): crossed `seg 0 → 1` at `115.1 km/h`, `stream: 8 / 1 / 0`, `grounded: 4/4 / 189.4 m`, `69` draw calls, `60,160` triangles, `0` console/page errors.

### Known Limitations
- Software WebGL2 (SwiftShader) ran at `~10 FPS` in headless Chromium; real desktop/mobile GPU frame rates have not yet been benchmarked.
- Origin rebasing is verified by unit tests (`OriginRebaser`) and code path wiring; a full 30-minute soak / multi-rebase browser run belongs to Milestone 7 testing.
- Mobile verification remains **emulated** (`390×844` Pixel 7 profile), not physical phones.
- Procedural M1 placeholder cockpit still slightly clips the `L` of `LTS` and bottom of `KM/H` on the dashboard canvas (production cockpit model is Milestone 3).

### Next Gate
- Awaiting user review of Milestone 2 before starting **Milestone 3** (Visual quality: production vehicle/cockpit polish, headlight beams & road reflections, textured PBR asphalt/shoulders/terrain, atmospheric lighting & selective bloom/post-processing).

## 2026-12-25 — Milestone 2 Visual Enhancement Pass (Reference-Matched)

### Locked Systems Confirmed Unchanged
- `src/physics/*`, `src/vehicle/VehicleConfig.ts`, `src/vehicle/VehicleDynamics.ts`, `src/controls/*`, `src/engine/GameLoop.ts`, `src/world/RoadSpline.ts`, `src/world/WorldStreamer.ts`, `src/world/OriginRebaser.ts`, `src/world/ObjectPool.ts`, and road collider vertex/index arrays in `src/world/RoadGenerator.ts` were **not modified**.
- Exact cockpit camera anchor `(-0.36, 1.13, -0.18)` was preserved untouched.

### Visual Upgrades Implemented (Stages A–D)
- **Stage A — Sedan & Road:**
  - Replaced boxy placeholder sedan with sculpted extruded fastback coupe-sedan silhouette (clearcoat metallic paint, tinted rear/side glass, bumpers, grille, diffuser, twin chrome exhaust tips, trunk lip spoiler, shark-fin antenna, chrome ring badge, 5-spoke dark alloy wheels, wraparound LED taillights with feathered radial glow halos, backlit `"ENDLESS"` license plate, feathered red damp-road reflection streak, and soft additive headlight beam glow).
  - Fixed dashboard canvas padding so `LTS`, `ABS`, `TCS`, `000`, `KM/H`, and gear read cleanly with zero steering-wheel rim clipping.
  - Added procedural canvas PBR asphalt maps (aggregate speckle, damp wheel-track roughness bands, subtle bump, feathered streaks), textured shoulders, continuous W-beam guardrails on both sides with steel support posts and warm amber reflector tabs. Zero change to underlying road geometry or Rapier collider.
- **Stage B — Forest:** Upgraded to 3 tall Pacific-Northwest multi-tier evergreen pine/spruce silhouettes (with visible dark bark trunks), instanced low roadside bush clusters, and weathered boulders — optimized to detail `0` / lean cone segments so mobile & software rendering stay responsive.
- **Stage C — Lighting & Atmosphere:** Added blue-black cloud-streaked gradient sky dome, crisp full moon disc + soft radial halo (fixed `CameraManager` `far` plane `320 → 650` so sky dome & moon never clip!), layered distant mountain ridge rings, subtle valley mist band, bluish-slate exponential fog, and a procedural night `PMREM` environment map scoped to glossy surfaces (`envMapIntensity: 0.0` on matte trees/bushes/terrain/shoulders).
- **Stage D — Camera & HUD:** Refined chase camera framing (`distance: 5.65 m`, `height: 1.92 m`, `lookAhead: 12 m`) keeping rigid-distance stability; upgraded HUD glassmorphism, keycap bottom-center hint bar, single-line mobile top bar, and subtle rotating bottom-left heading compass on desktop.
- **Assets & Licenses:** 100% procedural Three.js geometry and canvas textures generated in code — zero unverified third-party assets added (`ASSET_CREDITS.md` remains empty of external assets).

### Verification Results (Actual)
- `npm run typecheck`: PASS (0 errors)
- `npm run lint`: PASS (0 errors, 0 warnings)
- `npm test`: PASS (**5 files, 25/25 passed** in `570 ms` — identical physics metrics confirming zero driving regressions!)
- `npm run build`: PASS (`205 ms`; `index-*.js` `902.73 kB` / `242.25 kB` gzip; external `.wasm` unchanged `3,082.10 kB` / `1,187.63 kB` gzip)
- `npm run test:e2e` (preview): PASS (**5 passed, 1 skipped** in `1.1 m` across `desktop-chrome` & `mobile-emulated`; refreshed `desktop-chrome` **2 passed, 1 skipped** in `32.6 s` after taillight halo feather fix; zero console/page errors)

### Known Limitations
- Software WebGL2 (SwiftShader) ran slower with the denser forest + PMREM shaders (`~30–56 s` per desktop/mobile E2E test); real GPU FPS has not yet been benchmarked.
- Mobile verification remains **emulated** (`390×844` Pixel 7 profile), not physical phones.
- No weather particles, traffic, or audio yet (deferred per PRD Milestones 4–5).

## 2026-12-25 — GLB Vehicle Pipeline, Headlight Hotspot Fix, Tree Variation & Milestone 4 (Weather + Ambient Traffic)

### Locked Systems Confirmed Unchanged
- `src/physics/*`, `src/vehicle/VehicleConfig.ts`, `src/vehicle/VehicleDynamics.ts`, `src/controls/*`, `src/engine/GameLoop.ts`, `src/world/RoadSpline.ts`, `src/world/WorldStreamer.ts`, `src/world/OriginRebaser.ts`, `src/world/ObjectPool.ts`, road collider vertex/index arrays in `src/world/RoadGenerator.ts`, and cockpit anchor `(-0.36, 1.13, -0.18)` were **not modified**.
- `Prompts/PRD.md` remains unchanged.

### Implemented
- **Optional GLB vehicle integration (`src/vehicle/GlbVehicleLoader.ts`, `src/vehicle/VehicleVisuals.ts`, `docs/ASSETS.md`):** Non-blocking `HEAD` probe + `GLTFLoader` pipeline for an optional licensed `/models/sedan.glb` (`public/models/sedan.glb`). Auto-scales length to `~4.45 m`, centers/seats bottom at `-0.28 m`, and animates `wheel_fl`/`wheel_fr`/`wheel_rl`/`wheel_rr` nodes when present. Cleanly falls back to the procedural coupe-sedan (`vehicleVisualMode: 'procedural'`) when absent; zero unverified third-party `.glb` bundled.
- **Right-side headlight / wet-road hotspot fix (`src/environment/ProceduralTextures.ts`, `src/vehicle/VehicleVisuals.ts`, `src/engine/SceneManager.ts`):**
  - Moved headlight `SpotLight`s just ahead of the bumper (`z: -2.05 → -2.30, y: 0.72 → 0.56`) and softened radial beam texture.
  - Identified primary root cause via visual inspection of `m4-desktop-chase.png`: the wet asphalt `roughnessMap` tire tracks (`rgba(28,28,28)`) multiplied by rain `roughness: 0.30` produced an effective mirror roughness of `~0.033`, blowing out `moonKey` specular glare under the right rear tire and right hood. Raised `roughnessMap` base (`#9e9e9e → #e0e0e0`) and tire-track floor (`rgba(28,28,28) → rgba(128,128,128)`), set rain asphalt roughness floor to `0.52`, restrained `moonKey` intensity (`1.45 → 0.92`), and tuned sedan paint to satin clearcoat (`clearcoat: 0.24`, `roughness: 0.44`).
- **Tree variation (`src/environment/TreeManager.ts`, `src/environment/ForestGenerator.ts`, `src/world/RoadSegment.ts`):** Added 4th asymmetrical tall wispy alpine fir (`pineDGeometry`), per-instance `setColorAt` tint palette (cool blue-spruce, emerald fir, olive pine, shadowed cedar, frosted crown), and wider height/width/lean variation.
- **Milestone 4 — Dynamic Weather (`src/weather/WeatherManager.ts`, `src/weather/RainSystem.ts`, `src/weather/WindshieldEffects.ts`):**
  - Seeded dynamic state machine (`clear`, `fog`, `rain`, `rain_fog`, default `dynamic` with smooth `35–90 s` automatic transitions and `1.2 s` manual HUD `Weather` cycle transitions).
  - Single-draw-call falling rain (`THREE.LineSegments`, `620` desktop / `300` mobile).
  - Cockpit-only scrolling windshield droplet overlay + dual articulated animated wipers (parked cleanly when dry).
  - Dynamic fog density, wet-road roughness/reflection sheen, taillight reflection scaling, and overcast moon/star dimming.
- **Milestone 4 — Rare Ambient Traffic (`src/traffic/TrafficManager.ts`):**
  - Spline-following oncoming (`-lane`) and same-direction (`+lane`) vehicles (`0–3` max nearby, zero Rapier rigid bodies, shared low-poly sedan geometry, oncoming forward glow sheet, bounded `frameCache` of 14 segments, atomic origin-rebase shifting).
- **Diagnostics, UI & ESLint boundaries:** Added `Weather` cycle button (`data-testid="btn-weather"`) in `src/ui/HUD.tsx`, `weather-state` and `traffic-model` rows in `src/ui/DiagnosticsOverlay.tsx`, and added `weather`/`traffic` to ESLint's no-React rule in `eslint.config.js`.

### Performance Investigation & Fix (CDP CPU Profile in Chromium SwiftShader)
- Initial M4 E2E run timed out at `60 s` on `desktop-chrome` screenshots and `mobile-emulated` acceleration; CDP profiling revealed `71%` (`14,969 / 21,116` samples, `23.4 s` init) stalled inside Three.js `WebGLProgram` shader compilation (`getProgramInfoLog()`), caused by `scene.environment` forcing `ENVMAP_PMREM` PBR shaders onto every matte material (trees, bushes, rocks, terrain, shoulders, trim, wipers, traffic).
- **Fix:** Removed global `scene.environment` and scoped `envMap` explicitly to reflective materials only (`asphaltMat`, `guardrailMat`, and glossy exterior car materials via `VehicleVisuals.setEnvMap()`). Switched matte forest, terrain, shoulders, trim, wipers, and traffic body to `MeshLambertMaterial` (retaining `vertexColors`, `instanceColor`, `FogExp2`, and headlight `SpotLight` illumination), and boosted `HemisphereLight` (`1.25 → 1.85`) + pine tints so silhouettes remain crisp and readable at night.
- Cut total WebGL2 shader compile wait from **`~23.4 s` down to `~7.0 s`** (`PMREMGGXConvolution`: `1.91 s`, `asphaltMat`: `2.27 s`, remaining shaders: `~2.8 s`). Draw calls / triangles measured at `154 / 148,134` with `~12–16 FPS` in headless CPU SwiftShader.

### Verification Results (Actual)
- `npm run typecheck`: PASS (0 errors)
- `npm run lint`: PASS (0 errors, 0 warnings)
- `npm test`: PASS (**7 files, 31/31 tests passed** in `1.06 s`, adding `tests/weather/weatherManager.test.ts` [4 tests] and `tests/traffic/trafficManager.test.ts` [2 tests])
- `npm run build`: PASS (`699 ms`; `dist/assets/rapier_wasm3d_bg-C6GCbKVJ.wasm` `3,082.10 kB` / `1,187.63 kB` gzip; `dist/assets/index-*.js` `994.64 kB` / `266.91 kB` gzip)
- `npm run test:e2e` (production preview, `desktop-chrome` + `mobile-emulated`): PASS (**5 passed, 1 skipped** in `1.5 m`; `desktop-chrome` drive + Rain + Chase + context loss/restore `41.7 s`, fallback `1.6 s`; `mobile-emulated` drive `30.9 s`, multitouch + `pointercancel` `12.4 s`, fallback `2.1 s`; zero console/page errors; confirmed `procedural` GLB fallback and `rain` >= 45% before rain screenshot).
- Visually inspected `m4-desktop-chrome-cockpit.png`, `m4-desktop-rain-cockpit.png`, `m4-desktop-chase.png`, and `m4-mobile-emulated-cockpit.png`: right-wheel wet-road white blowout completely eliminated, right-hood reflection softened to satin moonlit sheen, rain streaks/droplets/wipers active and clean, dashboard unclipped, tree variation clear.

### Known Limitations
- Software WebGL2 (SwiftShader CPU rendering) runs around `12–16 FPS` with `154` draw calls / `148k` triangles; real desktop/mobile GPU performance has not yet been benchmarked.
- Mobile checks are **emulated** (`390×844` Pixel 7 profile), not tested on physical iOS Safari or Android Chrome devices.
- No `.glb` sedan asset is bundled yet; `public/models/sedan.glb` drop-in works cleanly when a licensed model is provided.
- Ambient traffic is cosmetic/non-colliding spline traffic (zero Rapier bodies per PRD §5.5/§6.10).
- Audio (Milestone 5) and PWA offline install/service worker (Milestone 6) are not yet implemented.

## 2026-12-25 — CC0 Mint Sedan GLB Integration (`public/models/sedan.glb`)

### Model Hierarchy Inspection Results
- File: `Prompts/mint-drivable-realistic-modern-car.glb` → copied verbatim to `public/models/sedan.glb` (`1.69 MB`).
- Embedded glTF header: `generator: "Mint, mint.gg"`, `copyright: "CC0 1.0"` (recorded in `docs/ASSET_CREDITS.md`).
- Extensions required: `[]` (no Draco/KTX2 decoder needed).
- Geometry & textures: `19,326` triangles (`Body`: `14,506`, 4 wheels: `1,256 / 1,152 / 1,254 / 1,158`), `1` shared `MeshStandardMaterial`, `3` embedded JPEGs (`color` `346 KB`, `orm` `383 KB`, `normal` `396 KB`).
- Orientation & rig: **`+Z`-forward** (`FrontLeftSteer` at `(+0.795, 0.361, +1.504)`, `RearLeftWheel` at `(+0.795, 0.361, -1.343)`), separate `FrontLeftSteer`/`FrontRightSteer` pivots and 4 wheel nodes with centered `±0.36 m` radius; verified built-in `Drive`/`Steer` animation quaternion signs (`+X` spin forward, `+Y` steer left).

### Changes Applied
- **`src/vehicle/GlbVehicleLoader.ts`:** Auto-detects Mint.gg (`FrontLeftSteer`..`RearRightWheel`) and generic (`wheel_fl`..`wheel_rr`) rigs; rotates `+Z`-forward rigs `180°` around Y (`spinSign = -1`), auto-scales length to `4.45 m`, seats tire bottoms at `-0.61 m` equilibrium road contact, caches base Y per suspension anchor, applies moonlit metallic slate-silver tint (`#7a8ca4`, `envMapIntensity: 0.72`), and wires `handleContextRestored()`.
- **`src/vehicle/VehicleVisuals.ts`:** Moved all procedural exterior body panels into `proceduralExteriorGroup` (zero z-fighting/clipping when GLB is active in chase view), preserved the sculpted hood for cockpit view, synced live GLB steering pivots, wheel spin, and vertical suspension travel (`±0.09 m` clamp), and added contoured glowing red LED taillight bars + feathered halos positioned from the GLB's measured rear fascia (`±0.56, 0.145, 2.135`, reusing `tailLightMat` so braking lights them up).
- **`tests/integration/drive.spec.ts`:** Updated assertion to confirm `glb` visual mode loads cleanly in preview E2E.
- **Locked systems unchanged:** All physics, steering, controls, world streaming, road colliders, cockpit anchor `(-0.36, 1.13, -0.18)`, and `Prompts/PRD.md`.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (`7` files / `31/31` tests in `413 ms`; `vite build` in `231 ms`; `dist/models/sedan.glb` confirmed `1.7 MB`).
- `npm run test:e2e` (preview, both `desktop-chrome` & `mobile-emulated`): PASS (**5 passed, 1 skipped** in `1.1 m`, `0` console/page errors).
- Post-polish `npx playwright test --project=desktop-chrome` (preview, night tint + LED taillights): PASS (**2 passed, 1 skipped** in `36.5 s`, `0` console/page errors).
- Visually inspected `m4-desktop-chase.png`: sleek moonlit slate-blue metallic sedan, clean contoured glowing red LED taillights + feathered halos, no procedural bleed-through, silky wet asphalt with zero glare blowout.

### Known Limitations
- The GLB is used for **chase view** only; first-person cockpit view continues using the procedural dashboard, steering wheel, wipers, and hood (`(-0.36, 1.13, -0.18)` anchor preserved).
- Additional Mint.gg traffic vehicles (trucks/vans/extra sedans) have not been downloaded or added yet.
- Physical mobile devices remain untested (emulated `390×844` Pixel 7 only).

## 2026-12-25 — 2019 Porsche 718 Boxster T GLB (Exterior + Full Interior)

### Model Inspection & License
- File: `Prompts/2019_porsche_718_boxster_t.glb` → replaced `public/models/sedan.glb` with `public/models/porsche_718.glb` (`22.47 MB`).
- Verbatim Sketchfab credit from `Prompts/credits.md` recorded in `docs/ASSET_CREDITS.md` (**CC BY-NC-SA 4.0** by Ddiaz Design — non-commercial / ShareAlike note included).
- Geometry & textures: `452,649` triangles, `203` nodes, `104` meshes, `25` materials, `29` embedded PNGs (`2.23 MB` images; remaining `~20 MB` vertex buffers), `extensionsRequired: []`.
- Orientation: **`+Z`-forward, LHD** (`_Ani_Wheel_FL117` at `(+0.767, 0.337, +1.191)`, rear at `z = -1.285`, steering wheel centered near `(+0.335, 0.77, +0.19)`).

### Changes Applied
- **`src/vehicle/GlbVehicleLoader.ts`:**
  - Disabled **`KHR_materials_transmission`** on glass (`dummy_material_13`, `transmission: 1 → 0`, `transparent: true`, `opacity: 0.22`, `depthWrite: false`) to prevent Three.js from double-rendering the entire 500k+ tri scene into an extra MSAA transmission target per frame.
  - Softened headlight/taillight lens covers (`dummy_material_1_028`, `opacity: 0.26`), clamped `CarPaint` roughness floor (`>= 0.22`), boosted emissive `Light` (`2.4`, `3.8` braking) and backlit `display` gauges (`1.65`), and dimmed `mirror` `envMapIntensity` to `0.22` for realistic night mirrors.
  - Scoped moonlit `envMap` exclusively to reflective materials (`CarPaint`, `mirror`, `rims`, `breaks`, `material`).
  - Wrapped front wheels + brake calipers in runtime steer pivots (so calipers steer without spinning), wrapped rear calipers with suspension nodes, and wrapped Porsche steering wheel sub-parts in a centered runtime pivot.
  - Calibrated interior driver-eye anchor to `(-0.345, 0.41, 0.025)` (moved forward/up under the roof visor so the upper roof band clears the screen while keeping full road visibility, Sport Chrono stopwatch, and all 3 Porsche gauges framed cleanly).
- **`src/vehicle/VehicleVisuals.ts`:** Full-interior GLB stays visible in **both** cockpit and chase views, hiding procedural cockpit/hood/wheel geometry when `glb.hasInterior` is true; animates live steering wheel rotation, steer pivots, wheel spin, suspension bounce, and brake light emissive intensity.
- **`src/weather/WindshieldEffects.ts` & `src/engine/SceneManager.ts`:** Added `setCompactCockpitFit()` positioning rain droplet glass (`(-0.08, 0.41, -0.76)`) and dual wipers (`z = -0.84, y = 0.31`) cleanly outside the Porsche dashboard cowl (zero interior clipping).
- **`src/engine/GameEngine.ts`:** Gated GLB loading behind `rendererOk` so the WebGL2-unavailable fallback does not download/parse the `22.5 MB` model (restoring fallback test speed to `1.7 s`).

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (`7` files / `31/31` tests in `659 ms`; `vite build` in `481 ms`; `dist/models/porsche_718.glb` `22 MB`).
- `npx playwright test --project=desktop-chrome` (preview): PASS (**2 passed, 1 skipped** in `1.7 m` — full boot, 4/4 wheels, `glb` confirmed, cockpit + rain + chase screenshots, drive/steer/lights/brake/pause/reset, WebGL context loss/restore, WebGL2 fallback `1.7 s`; `0` console/page errors).
- Stats measured in headless CPU SwiftShader (`1280×720`): `212–214` draw calls, `~509,750` triangles, `~10–16 FPS` (steady software rendering).
- Visually inspected `m4-desktop-chrome-cockpit.png`, `m4-desktop-rain-cockpit.png`, and `m4-desktop-chase.png`.

### Known Limitations & Honest Notes
- **License:** `2019 Porsche 718 Boxster T` is **CC BY-NC-SA 4.0** (non-commercial & ShareAlike); swap with a CC0/commercial vehicle before any commercial distribution.
- **Asset size:** `22.47 MB` raw uncompressed GLB (`452k` triangles); works smoothly on modern desktop GPUs, while real mobile devices/slow cellular networks would benefit from future Draco/Meshopt compression and decimation (`< 5 MB`, `< 80k` tris).
- **Mobile verification:** Desktop verified with full Porsche GLB; physical mobile devices remain untested.
- **Locked systems unchanged:** All physics, steering, controls, world streaming, road colliders, procedural fallback cockpit anchor `(-0.36, 1.13, -0.18)`, and `Prompts/PRD.md`.

## 2026-12-25 — Rain, Windshield Droplets, Wiper Placement & Wet-Road Reflection Overhaul

### Fixes Applied
- **Rain particles (`src/weather/RainSystem.ts`):** Shortened streaks from `0.65–1.30 m` vertical bars to **`0.16–0.31 m`** delicate drops (`900` desktop / `420` mobile, still 1 draw call) with diagonal wind + motion slant and softer misty blue-slate opacity (`max 0.28`).
- **Windshield accumulation & trails (`src/weather/WindshieldEffects.ts`):** Replaced static repeating oval overlay with a **2-layer offscreen 2D canvas simulation** (`512×256`, throttled `~22 Hz`):
  - `trailCanvas`: persistent faint meandering water trails erased along the exact swept wiper blade arcs (`destination-out`).
  - `dropletCanvas`: composites trails + crisp live raindrop beads with subtle moonlight specular highlights each tick (no stamped "bubble-chain" artifact behind moving droplets).
- **Wiper placement (`src/weather/WindshieldEffects.ts`):** Slimmed wiper arms (`0.008 m`) and lowered pivots flush to the bottom cowl lip (`y = 0.215, z = -0.84` on Porsche 718; tucked out of view when parked dry so the model's real cowl wipers read cleanly, rising only during active sweeps).
- **Wet, darker, reflective road (`src/engine/SceneManager.ts`, `src/vehicle/VehicleVisuals.ts`):**
  - Asphalt albedo now darkens smoothly with `weather.wetness` (`0.58/0.64/0.72 → 0.26/0.31/0.40`), roughness drops `0.88 → 0.34`, metalness rises `0.06 → 0.28`, and `envMapIntensity` scales `0.22 → 1.14`.
  - Added paired elongated additive wet-road headlight reflection streaks (`1.75 × 42 m`) and boosted headlight intensity (`76 → 98`) / beam glow (`0.20 → 0.44`) proportionally to wetness.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (`7` files / `31/31` tests in `441 ms`; `vite build` in `252 ms`).
- Visually inspected fresh preview Chromium screenshots (`rain-fix-dry-cockpit.png`, `rain-fix-cockpit.png`, `rain-fix-chase.png`): delicate wind-slanted rain, clean droplet beads with thin meandering trails, wipers tucked cleanly at the cowl (zero bar obstruction), darker wet asphalt with stretched dual headlight reflections.

## 2026-12-25 — Windshield Micro-Droplets, Exact 62.4° Porsche Glass Fit & UV-Locked Wipers

### Root Causes Found
- Previous droplet canvas (`512×256` with `1.8–3.1 px` radius drops) magnified droplets into chunky `~6–10 mm` circles.
- Previous windshield plane used `rotX = 0.56 rad` (`32°`), nearly **half** the actual Porsche 718 Boxster T windshield rake measured directly from `public/models/porsche_718.glb` (`dummy_material_13`: bottom centerline `(0, 0.253, -0.900)` → top centerline `(0, 0.617, -0.203)` = **`62.4°` / `1.089 rad`**).
- Wiper arms were separate siblings with guessed UVs (`pivotLeftU = 0.24`, `pivotRightU = 0.64`), so the 3D blade and 2D wipe-clear arc never aligned.

### Fixes Applied (`src/weather/WindshieldEffects.ts`)
- Upgraded offscreen canvas simulation to **`1024×512`** (`anisotropy: 4`) with dainty micro-beads (`0.65–1.9 px` radius) and hairline glistening water trails (`0.65 px+` width).
- Matched `glassGroup` precisely to the Porsche 718 windshield (`center = (0, 0.435, -0.542)`, `rotX = 1.089 rad`, `1.46 × 0.78 m`) with `depthTest: true` so the A-pillar, dashboard, steering wheel, and rearview mirror naturally mask the glass & wipers.
- Mounted both slim wiper arms directly inside the **un-scaled 1:1 metric `glassGroup`** (`z = +0.01 m` above glass, `pivotY = -0.355 m` flush at cowl lip) and replaced single-line erase with exact metric **swept-sector erasing** (`prevAngle → currAngle`, `bladeStartM..bladeEndM`) mathematically locked to the 3D blade at every angle.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (`7` files / `31/31` tests in `270 ms`; `vite build` in `255 ms`).
- Visually inspected 3 sequential preview Chromium rain frames (`rain-v2-1.png`, `rain-v2-2.png`, `rain-v2-3.png`): delicate micro-droplets + hairline streaks, blades hugging the real `62.4°` glass plane cleanly off the cowl with zero clipping/bleed-through, and exact swept-sector alignment.
- Increased wiper reach to span nearly the full windshield height (`bladeEndM: 0.56 → 0.73 m` on Porsche `0.78 m` glass, `maxSweepRad: 1.18 → 1.44 rad` / `82.5°`; procedural fallback `0.52 → 0.60 m`, `1.42 rad`). Verified mid-sweep full coverage in `wiper-long-1.png` (and clean cowl park in `wiper-long-2.png`).

## 2026-12-25 — Solid Rapier Collision Geometry (Barriers, Full Soil Flanks, Trees, Boulders & Traffic)

### Root Causes Found
- Guardrails/barriers had visual meshes only (`0` Rapier colliders).
- Road trimesh collider ended at `±(HALF_TOTAL + 10 m) = ±19 m` while visible soil terrain extends to `±67 m`.
- Forest trees/boulders had instanced visuals only (`0` trunk/rock colliders).
- Ambient traffic vehicles had visuals only (`0` Rapier bodies).

### Fixes Applied
- **`src/world/RoadGenerator.ts`:**
  - Extended `colliderVertices`/`colliderIndices` across the full visible soil/terrain flanks (`±67 m`) matching `sampleTerrainOffsetY()` while preserving the flat inner road & shoulder apron.
  - Added solid `0.45 m` thick continuous barrier wall colliders (`barrierVertices`/`barrierIndices`, `y = -0.25..+1.35 m`, inner/outer/top faces) along both left and right guardrails (`±7.55 m`).
- **`src/world/WorldStreamer.ts`:** Added `addSegmentBarrierCollider` and `addSegmentObstacleColliders` on the `WorldColliderBridge`, extracting exact static trunk cylinders (`radius: 0.36 * scaleW`, `halfHeight: 4.2 m`) from `pineA/B/C/DMatrices` and boulder spheres (`radius: 0.85 * scale`) from `rockMatrices`.
- **`src/physics/PhysicsWorld.ts`:**
  - Barrier trimesh colliders: low friction (`0.08`) + mild restitution (`0.22`) so glancing hits slide smoothly along rails.
  - Tree trunk cylinder & boulder sphere static colliders keyed per segment (`removeRoadSegmentCollider()` cleans up all together; `translateAllSegmentColliders()` shifts all atomically on origin rebase).
  - Kinematic position-based cuboid colliders (`halfExtents: (0.88, 0.52, 2.12)`, `friction: 0.14`, `restitution: 0.25`) for active `0–3` ambient traffic vehicles via `syncTrafficColliders()` / `clearTrafficColliders()`.
- **`src/traffic/TrafficManager.ts` & `src/engine/GameEngine.ts`:** Exposed `getColliderTransforms()` and synced traffic kinematic bodies each `fixedUpdate()` (and cleared on reset).

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (`7` files / `32/32` tests in `396 ms`, including new `RoadGenerator collision geometry` unit test verifying full `±67 m` soil span and solid barrier height `<= 0` to `>= 1.2 m`; `vite build` in `451 ms`).
- Live Chromium + Rapier3D guardrail impact test (`KeyW + KeyD` into right guardrail): accelerated to `19.8 km/h`, stopped dead flush against the right guardrail at `t = 15 s` (`5.8 m`, `heading -51° → -50.1°`, `0.1 km/h`, **`4/4` grounded**, pitch `0.2°`, roll `-0.2°`, zero tunneling through `t = 40 s`, step time **`0.20 ms`**, `0` console/page errors). Verified visually in `collision-guardrail-test.png`.

### Known Limitations
- Because guardrails line both sides continuously, players normally bounce off the rails before reaching the forest trees/boulders; tree, boulder, and soil flank colliders are present and verified structurally if a vehicle ever bypasses a barrier.
- Traffic uses kinematic position-based bodies (player deflects cleanly off traffic without knocking AI cars off their spline).
- Physical mobile devices remain untested.

## 2026-12-25 — Milestone 5 Audio System Complete (Zero External Dependencies)

### Features Implemented
- **Pure Web Audio API soundscape (`src/audio/types.ts`, `src/audio/noise.ts`, `src/audio/AudioManager.ts`):**
  - Independent gain layers with smooth `setTargetAtTime` ramping: **Master**, **Music**, **Engine**, **Road / Tires**, and **Rain & Forest Ambience** (`muted` + `M` hotkey).
  - **Engine synth:** Harmonic dual-oscillator boxer/touring hum + sub-bass sine + dynamic lowpass filter driven by live `rpm` and `throttle`; softly muffled inside cockpit, fuller in chase view.
  - **Road / tire hum:** Filtered looping brown noise scaling with speed and shifting brighter/hissier on wet rain-slicked asphalt (`weather.wetness`).
  - **Weather & forest ambience:** Looping pink-noise rain patter (cabin-muffled in cockpit), sweeping brown-noise night wind, and soft rhythmic wiper *swish-swish* synced to `WindshieldEffects.getWiperState()`.
  - **Interaction cues:** Subtle UI toggle clicks and cooldown-gated damped thump on hard barrier/traffic impacts.
  - **Autoplay & lifecycle recovery:** Safe unlock on first `pointerdown` / `keydown`; `suspendForPause()` / `resumeFromPause()` wired to both `PauseMenu` (`P`/`Esc`) and `visibilitychange` (tab background/restore); graceful `unavailable` fallback when `AudioContext` is absent or blocked.
- **Built-in generative music player (`src/audio/MusicPlayer.ts`):**
  - 3 relaxing nocturnal playlists (6 compositions total): **Midnight Synth** (`Neon Timberline`, `Sodium Vapor`), **Lofi Rain** (`Wipers at 2 AM`, `Wet Asphalt Coffee`), and **Forest Ambient** (`Moonlit Pines`, `Valley Mist`).
  - Supports Play/Pause, Prev/Next track, playlist switching, and gentle dip-and-swell crossfades.
- **UI & architecture (`src/ui/AudioPanel.tsx`, `src/ui/HUD.tsx`, `src/ui/DiagnosticsOverlay.tsx`, `src/state/gameStore.ts`, `src/app/App.tsx`, `src/index.css`, `eslint.config.js`):**
  - Floating frosted-glass Audio Mixer & Playlist drawer (closed by default so the night highway stays unobstructed).
  - Added `audioStatus` row inside Diagnostics overlay and added `audio` to ESLint's no-React architectural rule.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**8 files, 36/36 tests** in `577 ms`, including `tests/audio/audioManager.test.ts` [4 tests: volume clamping, independent layer gains/mute, playlist/track cycling, graceful no-`AudioContext` fallback]; `vite build` in `398 ms`).
- Live Chromium preview verification (`m5-audio-panel.png`):
  - `Audio status (open): running`
  - `Initial track: Neon Timberline` → switched to `Lofi Rain`: `Wipers at 2 AM`
  - `Mute label: Muted` → pressed `M`: `Sound ON`
  - `Paused audio status: suspended` → resumed (`P`): `running`
  - `ERRORS: []`

### Known Limitations & Next Milestone
- Synthesized procedural engine/rain/music avoids copyrighted files and loads instantly, though real recorded flat-4/6 Porsche samples and curated licensed music tracks can be dropped in later if desired.
- Automated headless Chromium checks verified Web Audio lifecycle & UI state (`running` / `suspended`), not subjective speaker loudness balance — tune default slider levels by ear interactively (`npm run dev`).
- Physical mobile iOS Safari / Android Chrome audio unlock behavior remains untested (emulation only).
- **Next Milestone:** Milestone 6 — Mobile experience (tilt steering option, graphics quality presets, PWA manifest + service worker offline installation, responsive UI polish).

## 2026-12-25 — Audio Refactor: Music Removed, SFX-Only + Upgraded Boxer Engine Synth

### Changes Applied
- **Removed music completely:** Deleted `src/audio/MusicPlayer.ts`; removed playlists, transport buttons, track titles, and `music` slider/types/methods from `src/audio/types.ts`, `src/audio/AudioManager.ts`, `src/engine/GameEngine.ts`, `src/ui/AudioPanel.tsx`, and `src/index.css` (renamed HUD button `Audio → SFX`).
- **Upgraded engine synthesizer (`src/audio/EngineAudio.ts`):** Replaced the thin dual-oscillator buzz with a multi-layer flat-4/6 Porsche boxer synth: uneven firing harmonics (`0.5×`, `1×`, `1.503×`, `2.008×`), gentle idle rumble LFO (`~11 Hz` smoothing out with RPM), soft `tanh` waveshaper exhaust saturation (`oversample: '2x'`), peaking exhaust formant resonance (`145–365 Hz`), cockpit vs chase lowpass muffling, throttle-linked pink-noise intake air-rush, gearshift dip, and lift-off exhaust pop/burble.
- **Expanded SFX layer (`src/audio/AudioManager.ts`):** Added filtered-noise **rubber wiper swish** (replacing sine chirp), subtle **brake-pad whisper** when braking from speed, layered **collision thump + metallic rail scrape**, and crisp **mechanical toggle clicks**.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**8 files / 35/35 tests** in `405 ms`, including updated `tests/audio/audioManager.test.ts`; `vite build` in `292 ms`).
- Live Chromium check (`m5-sfx-panel.png`, `20 s`): `SFX status: running`, `Music slider present?: 0`, `Paused: suspended`, `Resumed: running`, `ERRORS: []`.

## 2026-12-25 — Dynamic Two-Way Vehicle Collision Physics (Traffic Rigid Bodies)

### Root Cause
- Ambient traffic previously used `RigidBodyDesc.kinematicPositionBased()` (infinite mass), dumping 100% of collision momentum into the player car and throwing it off-road while traffic never flinched.

### Fixes Applied
- **`src/physics/PhysicsWorld.ts`:** Replaced kinematic traffic bodies with real **dynamic `1,380 kg` Rapier rigid bodies** (`enabledRotations(false, true, false)` so they yaw/spin realistically without flipping or ramping under the player, `setCcdEnabled(true)`, `friction: 0.14`, `restitution: 0.18`, `player` restitution lowered `0.05 → 0.02`).
  - While `driveEnabled === true`: soft lane-following spring-damper force + cruise velocity + yaw alignment torque + gentle road-height support.
  - While `driveEnabled === false` (post-impact): releases lane drive/pull and applies gentle coasting/braking drag & yaw damping so the hit car genuinely deflects sideways, turns/spins, and slows down realistically.
- **`src/traffic/TrafficManager.ts` & `src/engine/GameEngine.ts`:** Added `getColliderTargets()` and `applyPhysicsStates()`, rendering exact dynamic Rapier transforms onto traffic meshes and triggering `impactedTimer = 4.5 s` (+ collision SFX) whenever a traffic car is knocked off-lane (`> 0.48 m`), yaw-twisted (`> 0.16 rad`), or velocity-disrupted (`> 3.8 m/s`).

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**8 files / 36/36 tests** in `374 ms`, including new `TrafficManager` impact-release unit test; `vite build` in `343 ms`).
- Live Chromium check (`20 s`): `traffic: 1 / glb`, `4/4` grounded, **`0.30 ms`** physics step time, `ERRORS: []`.

## 2026-12-25 — Volkswagen Golf GTI Mk1 & Golf R32 Mk4 Traffic Models + Feathered Headlights

### Model Inspection & Credits
- `1976_volkswagen_golf_gti_mk1.glb` → `public/models/golf_mk1.glb` (`3.66 MB`, `48,825` tris, **CC BY-NC-SA 4.0**, Ddiaz Design). Orientation: **`+Z`-forward** (`HeadLight` at `z = +1.79`, `TailLight` at `z = -1.71`) → rotated `180°` around Y, scaled to `3.85 m`.
- `2002_volkswagen_golf_r32_mk4.glb` → `public/models/golf_mk4.glb` (`4.75 MB`, `81,853` tris, **CC BY-NC-SA 4.0**, Ddiaz Design). Orientation: **`+X`-forward** (`grille` at `x = +2.0`, `RearKit` lights at `x = -1.9`) → rotated `+90°` around Y, scaled to `4.18 m`.
- Credits for both models recorded in `docs/ASSET_CREDITS.md` (with CC BY-NC-SA 4.0 non-commercial/ShareAlike note).

### Changes Applied
- **`src/environment/ProceduralTextures.ts`:** Added `createHeadlightCoronaTexture()` (soft feathered radial glow orb).
- **`src/traffic/TrafficManager.ts` & `src/engine/SceneManager.ts`:**
  - Async non-blocking preload of both VW Golf GLBs (`preloadModels()`), disabling **`KHR_materials_transmission`** on glass/lens materials so Three.js never double-renders the scene.
  - Auto-upgrades any already-spawned fallback traffic mesh in place once models finish loading (`upgradeFallbackMeshes()`), and scopes moonlit `envMap` onto `CarPaint` only.
  - **Fixed boxy traffic headlights/beams:** Replaced solid rectangular `BoxGeometry` light bricks and untextured `PlaneGeometry` beam slab with **soft feathered radial headlight coronas**, **feathered red taillight halos**, and **soft feathered `createHeadlightGlowTexture()` oncoming beam glow**.
  - Wired `handleContextRestored()` for all traffic textures and cloned GLB materials.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**8 files / 36/36 tests** in `358 ms`; `vite build` in `313 ms`; `dist/models/` contains `golf_mk1.glb` `3.7 MB`, `golf_mk4.glb` `4.8 MB`, `porsche_718.glb` `22 MB`).
- Live Chromium check (`vw-traffic-check.png`, `23 s`): all 3 GLBs loaded HTTP `200`, `ERRORS: []`.

## 2026-12-25 — Fix: Golf R32 Mk4 Orientation & Stationary Traffic Freeze Lock

### Root Causes
1. **Sideways blue Golf R32 Mk4:** Earlier GLB inspection read raw `POSITION` accessors without applying parent node matrices. `golf_mk4.glb` node `group1` already transforms the mesh into `+Z`-forward scene space (same as `golf_mk1.glb`), so `rotY: Math.PI / 2` rotated it `90°` sideways and left its headlight coronas on the left door.
2. **Traffic cars frozen stationary:**
   - `PhysicsWorld.ts` used `linearDamping: 0.35` on dynamic `1,380 kg` traffic bodies, causing steady-state lag of `0.35 * v / 3.8 ≈ 1.84–2.58 m` — exceeding `distErr > 0.48 m` within `< 0.5 s` of spawn even with zero collision.
   - Once `impactedTimer > 0` tripped, `TrafficManager` stopped advancing `arcLengthS`, `PhysicsWorld` braked the car to `0`, and `applyPhysicsStates()` unconditionally reset `impactedTimer = 4.5` every tick whenever `velErr > 3.8` — an infinite permanent freeze lock.

### Fixes Applied
- **`src/traffic/TrafficManager.ts`:**
  - Changed `golf_mk4.glb` `rotY` from `Math.PI / 2` → `Math.PI` (verified world-space bounds with full parent node transforms).
  - Calibrated measured `frontZ`, `rearZ`, `lightY`, `lightHalfX`, `rearLightY`, and `rearLightHalfX` for both `golf_mk1.glb` and `golf_mk4.glb`, keeping headlight coronas clear of the bumper corners at oblique angles.
  - Replaced unconditional `impactedTimer` re-arming with non-refreshing impact detection (`!wasImpacted && (distErr > 1.2 || yawErr > 0.25 || (ticksAlive > 4 && deltaV > 2.4))`), tracking `ticksAlive` and `prevVel` per active vehicle.
- **`src/physics/PhysicsWorld.ts`:** Lowered dynamic traffic `linearDamping` from `0.35` → `0.02` so steady-state cruising lag stays `< 0.15 m` (post-impact braking drag `-lv * 1650` remains active whenever `driveEnabled === false`).
- **`tests/traffic/trafficManager.test.ts`:** Added regression test verifying steady-state cruising stays `driveEnabled === true` with smooth `arcLengthS` progress and that `impactedTimer` counts down cleanly after an impact instead of infinite-refreshing.
- **`docs/ASSET_CREDITS.md`:** Corrected `golf_mk4.glb` modification note (`rotated +90°` → `rotated 180°`).

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**8 files / 37/37 tests** in `414 ms`; `vite build` in `263 ms`).
- Live Chromium check (`traffic-fix-1.png` → `traffic-fix-8.png`): blue VW Golf R32 Mk4 approached straight down the oncoming left lane from far around the curve (`Steps 195 → 620`, `0.20–0.80 ms` physics step time, `ERRORS: []`), headlights aligned cleanly on the front lenses.

## 2026-12-25 — Night Sky, Detailed Moon, Twinkling Stars, Moonlight & Streetlamp Removal

Implemented all visual enhancements from `Prompts/Visual Improvement.md` without modifying locked vehicle physics, driving mechanics, road geometry, world generation, or controls. Noted the streetlamp removal update inline in `Prompts/PRD.md`.

### Changes Applied
- **`Prompts/PRD.md`:** Annotated both *"selective streetlights"* entries to note their intentional 2026-12-25 removal per `Prompts/Visual Improvement.md`.
- **Complete streetlamp removal (`src/world/RoadGenerator.ts`, `src/world/RoadSegment.ts`, `src/engine/SceneManager.ts`, `src/environment/ProceduralTextures.ts`):**
  - Removed `lampPostMatrices`, `lampBulbMatrices`, `lampPoolMatrices`, `lampPole*`, `lampBulb*`, `lampPool*`, and `createLightPoolTexture()`.
  - Confirmed zero leftover `PointLight` or `SpotLight` streetlamps anywhere in `src/`; removed unused `rand` in `RoadGenerator.ts`.
  - Softened the amber horizon bounce strip in `createMoonlitEnvTexture()` (`0.28 → 0.11`) so metallic reflections match guardrail reflectors rather than missing streetlamps.
  - Preserved player headlights, taillights, traffic glows, moonlight, delineator posts, and guardrail amber reflectors.
- **Detailed moon & halo (`src/environment/ProceduralTextures.ts`, `src/environment/NightSky.ts`):**
  - Upgraded `createMoonTexture()` to `512×512` procedural lunar highlands, feathered basaltic maria, 47 deterministic craters (stamped in local bounding boxes for fast boot) with sunlit rims & dark bowls, faint ejecta brightening, and limb darkening.
  - Added separate wide soft additive `createMoonHaloTexture()` sprite (`156×156`) around a photographic `34×34` lunar disc (down from flat `58×58` circle), fading smoothly under `weather.cloudCoverage`.
- **Hybrid procedural sky dome & twinkling starfield (`src/environment/NightSky.ts`):**
  - Built an ultra-fast hybrid GLSL `ShaderMaterial` (2 texture fetches: baked `512×128` tilted Milky Way band + dust rift and scrolling `256×256` tileable wispy clouds; zero per-pixel fBM noise loops after SwiftShader profiling showed 4× `fbm3` stalled the main thread!) with midnight→indigo-violet→horizon gradient, directional moon scatter glow, and moon-backlit cloud wisps reacting to `weather.cloudCoverage`.
  - Built a single-draw-call `ShaderMaterial` starfield (`2,200` desktop / `1,400` mobile stars) with ~42% clustered along the Milky Way band, power-law sizes & brightnesses, blue-white/white/cream/amber tints, DPR-scaled point sizes, horizon extinction fade, and ultra-subtle slow twinkling (`±4–13%`).
- **Moonlight & forest contrast (`src/engine/SceneManager.ts`, `src/environment/TreeManager.ts`):**
  - Exported `MOON_DIR` so the sky glow, moon disc, halo, and `DirectionalLight` `moonKey` share the exact same direction.
  - Lowered `HemisphereLight` (`1.85 → 0.88`, ground `#0a101b`) and tuned `moonKey` (`0.58`) and dry asphalt sheen (`roughness: 0.94`, `metalness: 0.02`, `envMapIntensity: 0.10`) so the dark forest atmosphere stays deep and vehicle headlights clearly dominate the road while rain smoothly restores glossy wet reflections.
  - Lifted only the uppermost conifer crown tiers slightly toward cool moonlit silver-pine while keeping `MeshLambertMaterial` (zero extra shader cost).

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**8 files / 37/37 tests** in `306 ms`; `vite build` in `260 ms`).
- Zero leftover streetlamp/old-sky symbol references (`grep`).
- Live headless Chromium (`vite preview`, `1280×720` SwiftShader):
  - **Draw calls & shaders:** `235` in cockpit (`288` chase, `285` lights-off, `289` rain) and `39` programs — down from `246` cockpit / `298` chase and `40` programs (**`-10` to `-11` net draw calls** even after adding the moon halo!).
  - **Shader programs:** `39` (down from `40`).
  - **Physics step:** `0.20–0.40 ms`, `4/4` grounded, `ERRORS: []` (only standard SwiftShader `ReadPixels` warnings).
  - Screenshots verified: `sky-cockpit.png`, `sky-chase.png`, `sky-chase-lights-off.png`, `sky-chase-rain.png`.
- Note: Physical mobile devices have not been tested yet (headless SwiftShader ran at `10–13 FPS` software rendering).

## 2026-12-25 — Asphalt Aggregate/Normal Map, Organic Drooping-Bough Conifers & 360° Mountains/Mist

### Changes Applied
- **Tactile `1024×1024` highway asphalt (`src/environment/ProceduralTextures.ts`, `src/engine/SceneManager.ts`):**
  - Replaced smooth low-contrast `512×512` `bumpMap` asphalt with `1024×1024` multi-scale mineral binder noise, `62,000` dark pits/granite/quartz flecks, `14` subtle hairline tar cracks, worn satin tire-track roughness bands, `anisotropy: 8`, and a real tangent-space **`normalMap`** computed via central-difference gradients from the aggregate heightfield.
  - Dynamically scales `normalScale` with wetness (`1.05` dry crisp gravel → `0.60` softened under rain water film).
- **Organic evergreens & foliage shader (`src/environment/TreeManager.ts`):**
  - Replaced rigid stacked `ConeGeometry` tiers with custom sculpted multi-lobed drooping bough whorls (`buildBoughWhorl()`), curved mid-skirt drape, asymmetrical frond jitter, fluted leaning bark trunks (`buildOrganicTrunk()`), and baked vertex ambient occlusion (deep dark interior trunk/underside vs bright outer moonlit tips).
  - Upgraded bushes (`IcosahedronGeometry(rad, 1)` jittered multi-lobe clumps with baked AO) and boulders.
  - Added ultra-lightweight `onBeforeCompile` shader hooks onto `MeshLambertMaterial` for world-space needle/bark micro-breakup, moon-facing silver-pine rim sheen on upper crests, and subtle wind sway on tall crowns (zero extra draw calls).
- **Closed gaps between trees with 360° mountains & forest mist (`src/engine/SceneManager.ts`):**
  - Added a `360°` jagged distant **pine treeline backing ring** (`r = 128 m`) right behind roadside trunks, plus **two layered alpine mountain ranges** (`r = 235 m`, `r = 335 m`) with vertical mist vertex-color gradients and fog integration.
  - Replaced the single forward `mistBand` plane with a **`360°` ground-hugging moonlit forest mist cylinder** (`r = 108 m`) wrapping around both sides and ahead of the highway.
  - Note: Kept `ForestGenerator.ts` placements and physics colliders untouched.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**8 files / 37/37 tests** in `2.07 s`; `vite build` in `958 ms`).
- Live headless Chromium (`vite preview`, `1280×720` SwiftShader):
  - **Draw calls:** `236` cockpit / `289` chase (`+1` net draw call over prior `235`/`288`), `40` shader programs (`41` rain).
  - **Triangles:** `987k` cockpit / `1.11M` chase (up from `593k`/`718k` due to scalloped multi-lobe conifers & jittered shrubs — good candidate for Milestone 6 mobile LOD/low-preset option).
  - **Physics step:** `0.50–0.60 ms`, `4/4` grounded, `ERRORS: []`.
  - Screenshots verified: `env-cockpit.png`, `env-chase.png`, `env-chase-curve.png`, `env-chase-rain.png`.
- Note: Physical mobile devices have not been tested yet (headless SwiftShader ran at `10–13 FPS` software rendering).

### Follow-up Tuning — Calmed Asphalt Noise, Normal Strength & Smaller Cracks
- Reduced aggregate noise & sparkle aliasing in `src/environment/ProceduralTextures.ts`: `fineNoise` `0.38 → 0.14`, stone flecks `62,000 → 18,000` with smaller radii (`0.55–0.70 px`) and softer albedo/roughness contrast, `normalMap` strength `3.2 → 1.25`, explicit `LinearMipmapLinearFilter` + `LinearFilter` (`anisotropy: 8`).
- Made cracks finer and shorter: `14 → 8` cracks, `40–130 × 2.2 px` → `18–42 × 1.45 px`, radius `1.1 → 0.65 px`, gentler height/color/roughness delta.
- Lowered `asphaltMat.normalScale` in `src/engine/SceneManager.ts` (`1.05 - 0.45w` → `0.46 - 0.20w`).
- Verified: `typecheck && lint && test (37/37) && build` PASS; live Chromium screenshots (`env-cockpit.png`, `env-chase.png`, `env-chase-rain.png`) show calm, flicker-free fine asphalt grain (`ERRORS: []`).

### Follow-up Tuning — Balanced Asphalt Relief & Exact Terrain-Chord Tree Grounding
- **Sweet-spot asphalt relief (`src/environment/ProceduralTextures.ts`, `src/engine/SceneManager.ts`):** Increased aggregate visibility midway between v1 and v2 while keeping flecks wider (`0.72–0.82 px+`) to suppress 1 px shimmer: `fineNoise` `0.14 → 0.22` (brightness `22 → 34`), stone flecks `18,000 → 34,000`, `10` small hairline cracks (`20–48 × 1.5 px`, `r = 0.72 px`), `normalMap` strength `1.25 → 2.05`, `normalScale` `0.46 - 0.20w → 0.72 - 0.30w`.
- **Fixed floating trees (`src/world/RoadGenerator.ts`, `src/environment/ForestGenerator.ts`):**
  - Root cause: `terrainGeometry` has only 3 cross-section vertices per side (`-0.2 m`, `18 m`, `TERRAIN_FLANK_WIDTH_M`) joined by flat chords, while `ForestGenerator` sampled the convex `smoothstep` curve `sampleTerrainOffsetY()` — placing mid-slope trees up to `~1.4–1.7 m` **above** the rendered ground chord!
  - Added exported `sampleTerrainMeshY()` matching the exact piecewise-linear rendered terrain mesh chords and embedded roots deeper (`-0.55 m` trees, `-0.24 m` bushes, `-0.34 m` rocks) so roots stay anchored on slopes.
- Verified: `typecheck && lint && test (37/37) && build` PASS; live Chromium check (`env-cockpit.png`, `env-chase.png`) shows balanced asphalt texture and zero console errors (`0.20–0.30 ms` step time).

## 2026-12-25 — Start Menu & Persistent Distance Records

### Features Implemented
- **Persistent distance records store (`src/state/driveRecords.ts`, `src/state/gameStore.ts`):**
  - Tracks **overall km driven** (`totalDistanceMeters`), **best single-drive distance** (`bestRunMeters`), and `totalDrives` in `localStorage` (`endless-night-drive:records:v1`), with strict finite/non-negative sanitization and graceful fallback if storage is unavailable/corrupted.
  - Pure reactive `currentRunMeters` and `newBestReached` state (zero ref reads during React render).
- **Start Menu & clean launch flow (`src/ui/StartMenu.tsx`, `src/engine/GameEngine.ts`, `src/ui/HUD.tsx`, `src/ui/TouchControls.tsx`, `src/ui/PauseMenu.tsx`):**
  - Added frosted-glass **Start Menu** floating over the live animated moonlit highway scene, displaying `Overall Driven`, `Best Single Drive`, `Start Driving`, quick `View` (`Cockpit`/`Chase`) and `Weather` toggles, and logged drive count.
  - Holds the Porsche softly at idle with handbrake engaged and keeps keyboard/touch input and Web Audio gated until **Start Driving** is clicked (explicit user gesture).
  - Flushes distance progress every `10 m` while driving and immediately on pause, reset, return to main menu, tab hide (`visibilitychange`), and `beforeunload`.
  - Updated `PauseMenu` with `This Drive`, `Best Drive`, `Overall`, and a **Main Menu** button (`returnToMenu()`); updated `HUD` odometer to `0.00 km` precision with a compact `BEST` badge when surpassing an existing `>= 100 m` record.

### Verification Results (Actual)
- Added `tests/state/driveRecords.test.ts` (4 tests covering empty/corrupt storage, sanitization, accumulation across multiple drives, best single-drive tracking, non-positive deltas, and km formatting).
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**9 files / 41/41 tests** in `353 ms`; `vite build` in `274 ms`).
- Live headless Chromium (`start-menu-fresh.png`, `start-menu-chase.png`, `pause-menu-records.png`): verified `Start Driving`, camera toggle on Start Menu, live `Pause Menu` record display, `Main Menu` return flow, and `localStorage` persistence across full page reload (`{"totalDistanceMeters":0.7542224370605467,"bestRunMeters":0.7542224370605467,"totalDrives":1}`, `ERRORS: []`).

### Redesign — "Just Drive" Concept C (Automotive Lower-Left, Chase Default)
- Renamed app title (`index.html`), Start Menu wordmark, and Pause Menu subtitle to **`Just Drive`**; removed tagline and badge. Preserved `localStorage` key `endless-night-drive:records:v1` so saved records remain intact.
- Switched default landing view to **chase camera** across `CameraManager.ts`, `SceneManager.ts`, `gameStore.ts`, and `GameEngine.ts` (pre-telemetry initial frame matches chase offset smoothly).
- Implemented approved **Concept C** layout (`src/ui/StartMenu.tsx`, `src/index.css`): italic uppercase `JUST DRIVE` wordmark with glowing silver-blue headlight-streak underline, borderless left-accent menu rows (`START DRIVING ↵`, `VIEW CHASE`, `WEATHER AUTO`), compact `OVERALL | BEST` telemetry bar, lower-left desktop positioning leaving the highway open, and upper-left portrait-mobile placement keeping both the moon and Porsche unobstructed.
- Verified: `npm run typecheck && npm run lint && npm test && npm run build` PASS (**9 files / 41/41 tests** in `482 ms`; `vite build` in `297 ms`). Live Chromium screenshots (`just-drive-live-desktop.png`, `just-drive-live-mobile.png`) confirm `title: "Just Drive"`, `VIEW CHASE`, `ERRORS: []`. (Mobile screenshot is Playwright emulation `390×844`; physical devices untested.)

## 2026-12-25 — Real-Time Moonlit Tree Shadows & Diffused Moonlight Softening

### Changes Applied
- **Enabled soft shadow mapping (`src/engine/Renderer.ts`, `src/world/RoadSegment.ts`, `src/engine/SceneManager.ts`):**
  - Enabled `THREE.PCFSoftShadowMap` (`shadow.radius = 4.5`, `1024×1024` desktop / `512×512` mobile).
  - Configured `moonKey` (`DirectionalLight`) with a player-following, `0.5 m` texel-snapped orthographic shadow frustum (`left/right = ±42 m`, `top = 64 m`, `bottom = -28 m`, `bias = -0.0005`, `normalBias = 0.08`) aligned directly with `MOON_DIR` so right-side pines cast long diagonal silhouettes across the highway asphalt.
  - Enabled `castShadow` on the 4 instanced pine species (`pineA..D`) and `receiveShadow` on asphalt, shoulders, terrain, markings, and guardrails; skipped shadow casting on bushes/rocks to keep GPU cost lean.
  - Dims `moonKey.intensity` smoothly under overcast weather (`cloudCoverage`) and shifts both `moonKey` & `target` during origin rebasing.
- **Smoothed harsh moonlight glare (`src/environment/ProceduralTextures.ts`, `src/engine/SceneManager.ts`):**
  - Widened and softened the moon highlight lobe in `createMoonlitEnvTexture()` (`radius 56 → 128 px`, alpha `0.95 → 0.46`).
  - Raised worn tire-track roughness (`136 → 166`, floor `128`), lowered dry asphalt `envMapIntensity` (`0.10 → 0.07` baseline), and rebalanced `HemisphereLight` (`#7a9fd4` / `#0b111c`, `0.96`) vs `moonKey` (`#c8dcff`, `0.62`) for silky cool-indigo shadows instead of hard white streaks.

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**9 files / 41/41 tests** in `311 ms`; `vite build` in `297 ms`).
- Live headless Chromium (`moon-shadows-menu.png`, `moon-shadows-chase.png`, `moon-shadows-cockpit.png`):
  - Diagonal moonlit pine shadows drape naturally across the right lane and center yellow dashes with soft diffused falloff.
  - `301` draw calls chase / `248` cockpit (`+12` net draw calls for full shadow pass), `42` shader programs, `0.20–0.30 ms` physics step time, `ERRORS: []`.

## 2026-12-25 — Live Animated 3-Pod Porsche 718 Instrument Cluster

### Root Cause
- The Porsche 718 Boxster T GLB's interior gauges (`_SM_Body_101_SM_Body_101_dummy_material_0_029_display_0`) used a single static baked texture (`porsche_display.png`) with no moving needles or digital readouts.

### Implementation
- Measured exact world-space centers, radii, and shared plane normal (`(0, 0.256, 0.9667)`, flat to `±1.5 mm`) directly from the GLB vertices:
  - Left pod (Speedometer): `(-0.4311, 0.2053, -0.4498)`, `r = 0.0408 m`
  - Center pod (Tachometer + Digital LCD): `(-0.3404, 0.2281, -0.4549)`, `r = 0.0510 m`
  - Right pod (Heading / Indicators): `(-0.2498, 0.2053, -0.4498)`, `r = 0.0408 m`
- Created **`src/vehicle/PorscheGaugeCluster.ts`** with 3 un-tone-mapped `256×256` live `CanvasTexture` circular dial discs mounted `3 mm` flush along the cluster normal (zero z-fighting, visible only in cockpit view when the Porsche interior is active):
  - **Left:** Analog `0–200 km/h` speedometer with glowing red needle, blue `120 km/h` cruise tick, and live trip odometer (`km`).
  - **Center:** Signature `BOXSTER T` `0–8k RPM` tachometer with redline arc (`6.5–8k`), sweeping red needle, and glowing digital LCD showing live integer `KM/H` and gear (`R`/`1`..`6`).
  - **Right:** Multi-info ring with live cardinal heading (`N/NE/…`), degrees, and `LTS` / `ABS` / `TCS` indicator lamps.
- Wired into `src/vehicle/VehicleVisuals.ts` (updates at `~30 Hz` inside `sync()`, visibility follows cockpit/chase mode, supports `handleContextRestored()` and `dispose()`).

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**9 files / 41/41 tests** in `310 ms`; `vite build` in `262 ms`).
- Live headless Chromium (`porsche-gauges-idle.png`, `porsche-gauges-moving.png`):
  - Idle: speedometer at `0`, tachometer at `~0.8k RPM`, center LCD `0 | 1`, right pod `HEADING N 0°` with lit `LTS`.
  - Accelerating (`W` held): speedometer needle swept upward toward `20 km/h`, tachometer needle climbed past `1.2k RPM`, center LCD updated live to `13 | 1` matching top HUD (`ERRORS: []`).

## 2026-12-25 — Live Rear-View & Side Mirror Road Reflections (Porsche 718)

### Root Cause
- All 3 Porsche 718 mirror glass meshes (`_SM_Body_101_..._027_mirror_0`, `_SM_SideMirror_L_101_..._020_mirror_0`, `_SM_SideMirror_R_101_..._021_mirror_0`) only received the static `envMap` sky texture, so they never reflected the highway, reflectors, or traffic behind the car.

### Implementation
- **Shared rear-facing mirror render target (`src/engine/SceneManager.ts`, `src/engine/GameEngine.ts`):**
  - Added 1 shared `THREE.WebGLRenderTarget` (`512×256` desktop / `256×128` mobile) rendered from a rear-facing `PerspectiveCamera(62°)` positioned just behind the rear deck (`(0, 0.72, 2.15)` → `(0, 0.42, 32)`).
  - Runs **only in cockpit view** (`isCockpit && usesGlbInterior()`), temporarily hides `vehicleVisuals.root` and skips shadow-map re-rendering (`renderer.shadowMap.autoUpdate = false`) so chase view / Start Menu pay zero cost and cockpit stays fast.
  - Properly re-binds texture on `handleContextRestored()` and disposes cleanly on `dispose()`.
- **Clean mirror UV remapping (`src/vehicle/GlbVehicleLoader.ts`, `src/vehicle/VehicleVisuals.ts`):**
  - Remapped UVs cleanly on all 3 exact curved mirror glass meshes with true horizontal mirror flip and aspect-matched sub-crops (wide road horizon crop on center rear-view mirror; left/right lane crops on wing mirrors).
  - Applied a subtle auto-dimming night mirror tint (`#d4e2f5`, `toneMapped: true`).

### Verification Results (Actual)
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**9 files / 41/41 tests** in `646 ms`; `vite build` in `775 ms`).
- Live headless Chromium (`porsche-mirrors-512.png`, `porsche-gauges-moving.png`): crisp rear highway reflection inside the interior mirror showing yellow center dashes, white edge lines, steel guardrail, glowing amber reflector posts (visibly moving behind the car as it drives), pines, and night sky (`ERRORS: []`).

## 2026-12-25 — Milestone 6 Complete (Graphics Presets, Tilt Steering & Installable Offline PWA)

### Features Implemented
- **Graphics quality presets (`src/state/graphicsSettings.ts`, `src/engine/Renderer.ts`, `src/engine/SceneManager.ts`, `src/weather/RainSystem.ts`):**
  - Added `High` (`DPR 2.0`, `1024²` shadows, `512×256` mirrors, `100%` rain), `Balanced` (`DPR 1.5`, `512²` shadows, `320×160` mirrors, `65%` rain — default on mobile/touch), and `Low` (`DPR 1.0`, shadows off, mirrors off, `40%` rain).
  - Live-applied without reloading; persisted in `localStorage` (`just-drive:settings:v1`).
  - Added `RainSystem.setDensityScale()` using `geometry.setDrawRange()` (zero buffer reallocation).
- **Optional tilt / device-orientation steering (`src/controls/TiltController.ts`, `src/controls/InputManager.ts`):**
  - Supports portrait (`gamma`) and landscape (`±beta`) orientations, `±3.5°` deadzone, quadratic center calm curve, exponential lowpass smoothing (`0.22`), live zero-calibration (`Calibrate Tilt`), and iOS 13+ `DeviceOrientationEvent.requestPermission()` strictly inside user gesture.
  - Wired into `InputManager` (additive with keyboard/touch, brake safety override preserved) and exposed cleanly in `PauseMenu.tsx` (alongside `Quality` toggle on both `StartMenu.tsx` and `PauseMenu.tsx`).
- **Installable offline PWA (`public/manifest.webmanifest`, `public/sw.js`, `public/icons/*`, `index.html`, `src/main.tsx`):**
  - Generated custom `Just Drive` icons (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`) matching the Concept C aesthetic.
  - Added zero-dependency offline-first service worker (registered only in `import.meta.env.PROD` so Vite dev HMR is unaffected): precaches app shell + icons, serves `/assets/*` (JS/CSS/external Rapier `.wasm`) cache-first, network-first navigation fallback, and on-demand caching for optional `/models/*.glb` assets.

### Verification Results (Actual)
- Added `tests/state/graphicsSettings.test.ts` (3 tests) and `tests/controls/tiltController.test.ts` (3 tests).
- `npm run typecheck && npm run lint && npm test && npm run build`: PASS (**11 files / 47/47 tests** in `519 ms`; `vite build` in `299 ms`).
- Production preview check (`verify_m6.mjs` in headless Chromium):
  - `swRegistered`: `"activated"` right on first load!
  - Desktop Quality cycle: `HIGH → BALANCED → LOW`, persisted cleanly to `just-drive:settings:v1`.
  - Mobile emulated default (`390×844`, `hasTouch: true`): `QUALITY BALANCED`.
  - `dist/manifest.webmanifest`, `dist/sw.js`, and all 4 PNG icons verified present.
  - Screenshots verified: `m6-desktop-menu.png`, `m6-mobile-menu.png`, `m6-pause-menu.png`, `ERRORS: []`.
- **Honesty note:** Mobile verification used Playwright emulation (`390×844`). Real physical iOS Safari (tilt permission, home-screen install) and Android Chrome testing are still pending.

## 2026-12-25 — Release Finalization (`Just Drive` v1.0)
- Added subtle bottom-right **`Built by aakk23`** link (`https://github.com/aakk23`) on `src/ui/StartMenu.tsx` + `src/index.css` (3D model credits kept in `docs/ASSET_CREDITS.md`).
- Added `Prompts/` to `.gitignore` so duplicate draft GLBs/screenshots stay out of git while `public/models/*.glb` remain tracked.
- Added `vercel.json` with `application/wasm` header for external Rapier WASM, `model/gltf-binary` for GLBs, `no-cache` for `/sw.js`, and SPA fallback rewrite.
- Verified: `npm run typecheck && npm run lint && npm test && npm run build` PASS (**11 files / 47/47 tests** in `699 ms`; `vite build` in `338 ms`). Live Chromium screenshots confirm `Built by aakk23` visible cleanly in bottom-right on desktop & mobile (`ERRORS: []`).
