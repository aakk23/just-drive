# Endless Night Drive — Asset Strategy & Tracking

**Status:** Milestone 4 — **2019 Porsche 718 Boxster T** GLB (`public/models/porsche_718.glb`, exterior + interior) integrated; CC BY-NC-SA 4.0 credit recorded in `docs/ASSET_CREDITS.md`. All other assets procedural.

---

## 1. Asset Policy

- No third-party code, 3D model, texture, HDRI, font, or audio file may be committed to this repository until its exact license, attribution requirement, and compatibility are verified.
- Publicly viewable GitHub repositories without a clear `LICENSE` file are treated as **All Rights Reserved** and must **not** be copied.
- Every approved third-party asset must be recorded in [ASSET_CREDITS.md](./ASSET_CREDITS.md) with source URL, creator, license, attribution text, and modifications.
- The game must remain playable if optional audio or visual assets fail to load.

## 2. Candidate Asset Sources (Not Yet Selected)

| Category | Source | Planned Evaluation Criteria |
| --- | --- | --- |
| PBR road / asphalt / bark / rock textures | [ambientCG](https://ambientcg.com/) | CC0 license check, tileability, 1K/2K mobile budget, KTX2/Basis conversion potential. |
| HDRIs, night sky probes, props | [Poly Haven](https://polyhaven.com/) | CC0 license check, file size, low-res PMREM suitability for night lighting. |
| Vehicle / cockpit / tree GLB models | [Sketchfab](https://sketchfab.com/) | Per-asset license (CC0 / CC-BY only; exclude NC/ND), polygon budget, cockpit camera alignment, Draco/Meshopt compression. |
| Simple props / signage / prototyping | [Kenney](https://kenney.nl/) | CC0 license, clean low-poly silhouettes suitable for testing/prototyping. |
| Music & environmental audio | Original / properly licensed / authorized CC0/CC-BY | Commercial-safe license, loopability, loudness consistency, compressed OGG/MP3/M4A formats (iOS Safari compatibility). |

## 3. Open-Source Reference Candidates (Research Only — No Code/Assets Imported)

| Project | URL | Verified License Status | Reuse Verdict |
| --- | --- | --- | --- |
| `StarKnightt/nightdrive` | https://github.com/StarKnightt/nightdrive | No standalone `LICENSE` file detected via search (treat as **All Rights Reserved** until confirmed). | **Do not copy.** Inspect concepts only if needed. |
| `StarKnightt/coast-run` | https://github.com/StarKnightt/coast-run | Search metadata indicates **MIT** (must verify raw `LICENSE` file before any reuse). Targets **WebGPU**, not WebGL2 baseline. | **Reference only** unless WebGL2-compatible pattern is verified and `LICENSE` confirmed. |
| `nikunjsingh93/horizon-drive-threejs` | https://github.com/nikunjsingh93/horizon-drive-threejs | No verified root project `LICENSE` (one tire-squeal sample noted as CC0). | **Do not copy code.** Useful reference for architectural ideas (touch/PWA/fixed-step notes) pending license confirmation. |
| `ryanfitzpatrickio/san_verde` | https://github.com/ryanfitzpatrickio/san_verde | Exact `LICENSE` file unverified via search. Targets **WebGPU**. | **Do not copy.** High-risk mismatch for WebGL2 mobile-first scope. |
| Official Slow Roads (`slowroads.io`) | https://slowroads.io/ | **Proprietary / Closed Source** (explicit policy against self-hosting/redistribution). | **Strictly excluded.** |
| `pulkitxm/slow.voyage` | https://github.com/pulkitxm/slow.voyage | **MIT License** (bundled DM Sans & Manrope fonts under SIL OFL 1.1). Must verify raw `LICENSE` file before reusing any snippet. | **Best permissive reference** to study procedural road/terrain/adaptive-quality/touch ideas. |

## 4. Optional GLB Vehicle Integration Contract

Drop a verified CC0/CC-BY (or original) sedan model at **`public/models/sedan.glb`**. [GlbVehicleLoader.ts](../src/vehicle/GlbVehicleLoader.ts) loads it asynchronously with zero boot blocking:
- Orient forward along `-Z` (Three.js/Rapier convention).
- Auto-scales length to `~4.45 m` and seats wheels cleanly without modifying Rapier physics dimensions.
- Optional wheel node naming for live steering/spin animation: `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr` (case-insensitive substring match).
- If absent or unreadable, the app gracefully runs with the procedural sculpted sedan (`vehicleVisualMode: 'procedural'`).
- **Required before committing any external GLB:** record creator, URL, exact license, and attribution in [ASSET_CREDITS.md](./ASSET_CREDITS.md).

## 5. Planned Asset Budgets (Initial Targets — To Be Validated)

| Asset Class | Target Strategy |
| --- | --- |
| Initial app shell (M0) | Lightweight JS + separate Rapier WASM chunk; zero heavy GLBs or textures. |
| Asphalt / road PBR | Shared tiled PBR maps (1K–2K max), mipmapped, compressed (KTX2/Basis where supported). |
| Forest foliage | 2–4 tree variants, `InstancedMesh` + LODs; avoid unique draw calls per tree. |
| Vehicle & cockpit GLB | Single hero GLB with Draco or Meshopt compression; separate interior/exterior LODs if needed. |
| Audio | Stream/lazy-load music tracks outside critical boot path; respect iOS Safari M4A/AAC & MP3 support. |
