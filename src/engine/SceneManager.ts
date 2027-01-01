import * as THREE from 'three';
import { CityValley } from '../environment/CityValley.ts';
import { MOON_DIR, MOUNTAIN_MOON_DIR, NightSky } from '../environment/NightSky.ts';
import {
  createAsphaltTextures,
  createMoonlitEnvTexture,
  createShoulderTexture,
  type AsphaltTextureSet,
} from '../environment/ProceduralTextures.ts';
import { createSharedForestAssets, type SharedForestAssets } from '../environment/TreeManager.ts';
import { TrafficManager } from '../traffic/TrafficManager.ts';
import type { VehicleTelemetry } from '../vehicle/VehicleDynamics.ts';
import { VehicleVisuals } from '../vehicle/VehicleVisuals.ts';
import { RainSystem } from '../weather/RainSystem.ts';
import type { WeatherState } from '../weather/WeatherManager.ts';
import { WindshieldEffects } from '../weather/WindshieldEffects.ts';
import type { SharedRoadAssets } from '../world/RoadSegment.ts';
import { WorldStreamer } from '../world/WorldStreamer.ts';
import {
  DEFAULT_SCENERY,
  DEFAULT_WORLD_SEED,
  type SceneryId,
  type Vec3,
} from '../world/types.ts';
import type { GraphicsPresetConfig } from '../state/graphicsSettings.ts';

/**
 * Moonlit forest highway scene (visual enhancement pass inspired by reference image):
 * - Gradient blue-black sky dome with wispy clouds, stars, and glowing full moon.
 * - Procedural night PMREM environment map for metallic sedan paint & damp asphalt sheen.
 * - Layered bluish-slate horizon mist and multi-depth dark pine ridge silhouettes.
 * - Textured damp asphalt with tire-track specular streaks, guardrails + amber reflectors.
 * - Tall Pacific-Northwest multi-tier evergreen forest, bushes, and mossy boulders.
 */
export class SceneManager {
  readonly scene: THREE.Scene;
  readonly worldGroup = new THREE.Group();
  readonly worldStreamer: WorldStreamer;
  readonly vehicleVisuals: VehicleVisuals;
  readonly rainSystem: RainSystem;
  readonly windshieldEffects: WindshieldEffects;
  readonly trafficManager: TrafficManager;

  private readonly roadAssets: SharedRoadAssets;
  private readonly forestAssets: SharedForestAssets;
  private readonly asphaltTextures: AsphaltTextureSet;
  private readonly shoulderTexture: THREE.CanvasTexture;
  private readonly mistTexture: THREE.CanvasTexture;
  private readonly chevronTexture: THREE.CanvasTexture;
  private readonly rockCliffTexture: THREE.CanvasTexture;
  private envTexture: THREE.Texture | null = null;
  private pixelRatio = 1;
  private scenery: SceneryId;
  private activeMoonDir = MOON_DIR.clone();

  private readonly nightSky: NightSky;
  private cityValley: CityValley | null = null;
  private mirrorFrameSkip = 1;
  private mirrorFrameCounter = 0;
  private mirrorUpdateIntervalMs = 0;
  private lastMirrorUpdateMs = 0;
  private shadowUpdateIntervalMs = 0;
  private lastShadowUpdateMs = 0;
  private lastShadowPos = new THREE.Vector3(Number.NaN, Number.NaN, Number.NaN);
  private detailedRoadEnabled = true;
  private readonly hemi: THREE.HemisphereLight;
  private readonly moonKey: THREE.DirectionalLight;
  private readonly normalFogColor = new THREE.Color('#0d1729');
  private readonly encounterFogColor = new THREE.Color('#192330');
  private encounterFogFactor = 0;
  private readonly mirrorRT: THREE.WebGLRenderTarget;
  private readonly mirrorCamera: THREE.PerspectiveCamera;
  private readonly mirrorCamPos = new THREE.Vector3();
  private readonly mirrorLookAt = new THREE.Vector3();
  private mirrorsEnabled = true;
  private readonly treelineRing: THREE.Mesh;
  private readonly ridgeRingNear: THREE.Mesh;
  private readonly ridgeRingFar: THREE.Mesh;
  private readonly mistRing: THREE.Mesh;
  private readonly localGeometries: THREE.BufferGeometry[] = [];
  private readonly localMaterials: THREE.Material[] = [];

  constructor(worldSeed: number = DEFAULT_WORLD_SEED, scenery: SceneryId = DEFAULT_SCENERY) {
    this.scenery = scenery;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#060c18');
    // Cool bluish-slate moonlit mist matching night forest atmosphere
    this.scene.fog = new THREE.FogExp2('#0d1729', 0.0064);

    // Gentle cool sky fill inside shadowed areas + soft diffused moonlight key light casting
    // feathery diagonal pine silhouettes across the highway asphalt.
    this.hemi = new THREE.HemisphereLight('#7a9fd4', '#0b111c', 0.96);
    this.scene.add(this.hemi);

    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth <= 900;
    this.moonKey = new THREE.DirectionalLight('#c8dcff', 0.62);
    this.moonKey.castShadow = true;
    const shadowSize = isMobileViewport ? 512 : 1024;
    this.moonKey.shadow.mapSize.set(shadowSize, shadowSize);
    this.moonKey.shadow.camera.near = 20;
    this.moonKey.shadow.camera.far = 260;
    this.moonKey.shadow.camera.left = -42;
    this.moonKey.shadow.camera.right = 42;
    this.moonKey.shadow.camera.top = 64;
    this.moonKey.shadow.camera.bottom = -28;
    this.moonKey.shadow.bias = -0.0005;
    this.moonKey.shadow.normalBias = 0.08;
    this.moonKey.shadow.radius = 4.5; // Silky soft diffused moonlit shadow penumbra
    this.moonKey.position.copy(MOON_DIR).multiplyScalar(140);
    this.moonKey.target.position.set(0, 0, -28);
    this.scene.add(this.moonKey, this.moonKey.target);

    this.scene.add(this.worldGroup);

    const asphaltRes = isMobileViewport ? 512 : 1024;
    this.asphaltTextures = createAsphaltTextures(asphaltRes);
    this.shoulderTexture = createShoulderTexture();
    this.mistTexture = this.createHorizontalMistBandTexture();
    this.chevronTexture = this.createChevronSignTexture();
    this.rockCliffTexture = this.createRockCliffTexture();

    this.roadAssets = this.createSharedRoadAssets();
    this.forestAssets = createSharedForestAssets(MOON_DIR);

    this.worldStreamer = new WorldStreamer(
      this.worldGroup,
      this.roadAssets,
      this.forestAssets,
      worldSeed,
      scenery,
    );
    this.worldStreamer.initInitialWindow();

    // --- Procedural Night Sky Dome, Detailed Moon + Halo, and Twinkling Starfield ---
    this.nightSky = new NightSky(isMobileViewport);
    if (scenery === 'mountain_pass') {
      this.activeMoonDir.copy(MOUNTAIN_MOON_DIR);
      this.nightSky.setMoonDir(this.activeMoonDir);
    }
    this.nightSky.addToScene(this.scene);

    // --- Panoramic Night City Valley Overlook (lazy-built only when Mountain Pass is active) ---
    if (scenery === 'mountain_pass') {
      this.ensureCityValley();
    }

    // --- 360° Distant Pine Treeline + Two Layered Alpine Mountain Ranges ---
    // Pushed far out past the near/mid fog fade (420 / 520 / 640 m) so approaching real 3D
    // roadside pines emerge naturally from FogExp2 instead of popping through a close 128 m wall!
    const treelineGeo = this.createMountainRingGeometry(
      420,
      144,
      28,
      16,
      1.3,
      true,
      '#060d16',
      '#0c1826',
    );
    const treelineMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: true,
    });
    this.treelineRing = new THREE.Mesh(treelineGeo, treelineMat);
    this.treelineRing.frustumCulled = false;
    this.scene.add(this.treelineRing);
    this.localGeometries.push(treelineGeo);
    this.localMaterials.push(treelineMat);

    const ridgeNearGeo = this.createMountainRingGeometry(
      520,
      128,
      64,
      44,
      0.5,
      false,
      '#091220',
      '#13243b',
    );
    const ridgeNearMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: true,
    });
    this.ridgeRingNear = new THREE.Mesh(ridgeNearGeo, ridgeNearMat);
    this.ridgeRingNear.frustumCulled = false;
    this.scene.add(this.ridgeRingNear);
    this.localGeometries.push(ridgeNearGeo);
    this.localMaterials.push(ridgeNearMat);

    const ridgeFarGeo = this.createMountainRingGeometry(
      640,
      128,
      104,
      68,
      2.4,
      false,
      '#0d1a2d',
      '#1c304c',
    );
    const ridgeFarMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: true,
    });
    this.ridgeRingFar = new THREE.Mesh(ridgeFarGeo, ridgeFarMat);
    this.ridgeRingFar.frustumCulled = false;
    this.scene.add(this.ridgeRingFar);
    this.localGeometries.push(ridgeFarGeo);
    this.localMaterials.push(ridgeFarMat);

    // --- 360° Ground-Hugging Moonlit Forest Mist Cylinder (softly distant with fog: true!) ---
    const mistGeo = new THREE.CylinderGeometry(390, 390, 72, 48, 1, true);
    const mistMat = new THREE.MeshBasicMaterial({
      map: this.mistTexture,
      transparent: true,
      opacity: 0.36,
      side: THREE.BackSide,
      depthWrite: false,
      fog: true,
    });
    this.mistRing = new THREE.Mesh(mistGeo, mistMat);
    this.mistRing.frustumCulled = false;
    this.scene.add(this.mistRing);
    this.localGeometries.push(mistGeo);
    this.localMaterials.push(mistMat);

    if (scenery === 'mountain_pass') {
      this.treelineRing.visible = false;
      this.ridgeRingNear.visible = false;
      this.ridgeRingFar.visible = false;
      this.mistRing.visible = false;
    }

    // --- Sculpted Touring Sedan + Cockpit + Lights ---
    this.vehicleVisuals = new VehicleVisuals();
    this.vehicleVisuals.setCameraMode('chase');
    this.scene.add(this.vehicleVisuals.root);

    // --- Single Shared Rear-View Mirror Render Target (cockpit only; zero chase cost) ---
    const mw = isMobileViewport ? 256 : 512;
    const mh = isMobileViewport ? 128 : 256;
    this.mirrorRT = new THREE.WebGLRenderTarget(mw, mh, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.mirrorCamera = new THREE.PerspectiveCamera(62, mw / mh, 0.5, 420);
    this.vehicleVisuals.setMirrorTexture(this.mirrorRT.texture);

    // --- Dynamic Weather Effects (Rain + Cockpit Wipers) ---
    this.rainSystem = new RainSystem(isMobileViewport);
    this.scene.add(this.rainSystem.mesh);

    this.windshieldEffects = new WindshieldEffects();
    this.vehicleVisuals.root.add(this.windshieldEffects.group);

    // --- Rare Ambient Spline-Following Traffic ---
    this.trafficManager = new TrafficManager(
      this.worldStreamer.spline,
      this.worldStreamer.rebaser,
      worldSeed,
    );
    this.scene.add(this.trafficManager.group);
  }

  getScenery(): SceneryId {
    return this.scenery;
  }

  setScenery(scenery: SceneryId): void {
    this.scenery = scenery;
    const isMountain = scenery === 'mountain_pass';
    this.activeMoonDir.copy(isMountain ? MOUNTAIN_MOON_DIR : MOON_DIR);
    this.nightSky.setMoonDir(this.activeMoonDir);
    this.treelineRing.visible = !isMountain;
    this.ridgeRingNear.visible = !isMountain;
    this.ridgeRingFar.visible = !isMountain;
    this.mistRing.visible = !isMountain;
    if (isMountain) {
      this.ensureCityValley().setVisible(true);
    } else {
      this.cityValley?.setVisible(false);
    }
    this.worldStreamer.setScenery(scenery);
    this.trafficManager.reset();
    if (isMountain) {
      const sp = this.worldStreamer.getSpawnPoint();
      this.cityValley?.update(sp.position, sp.position, 0);
    }
  }

  private ensureCityValley(): CityValley {
    if (!this.cityValley) {
      this.cityValley = new CityValley();
      this.cityValley.setVisible(true);
      this.scene.add(this.cityValley.group);
    }
    return this.cityValley;
  }

  setEncounterFogFactor(factor: number): void {
    this.encounterFogFactor = Math.max(0, Math.min(1, factor));
  }

  applyWeather(weather: WeatherState, dt: number, telemetry: VehicleTelemetry | null, isCockpit: boolean): void {
    const ef = this.encounterFogFactor;
    if (this.scene.fog instanceof THREE.FogExp2) {
      // Mountain Pass uses clearer crisp high-altitude air so the distant glowing city shines vividly!
      const baseDensity =
        this.scenery === 'mountain_pass' ? weather.fogDensity * 0.34 : weather.fogDensity;
      this.scene.fog.density = baseDensity + (0.056 - baseDensity) * ef;
      this.scene.fog.color.copy(this.normalFogColor).lerp(this.encounterFogColor, ef);
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.set('#060c18').lerp(this.encounterFogColor, ef * 0.72);
      }
    }

    // Smooth wet-road PBR reaction: darker damp albedo, glossier tire-track sheen, stronger moonlight/headlight bounce
    // (roughness floor 0.36 avoids the earlier 0.03 mirror-blowout hotspot).
    const asphaltMat = this.roadAssets.asphaltMat;
    const w = weather.wetness;
    asphaltMat.color.setRGB(
      0.58 - w * 0.32,
      0.64 - w * 0.33,
      0.72 - w * 0.32,
    );
    asphaltMat.roughness = 0.96 - w * 0.58; // 0.96 dry matte stone -> 0.38 soaking rain
    asphaltMat.metalness = 0.02 + w * 0.16;
    asphaltMat.envMapIntensity = 0.07 + w * 0.48;
    const normScale = 0.72 - w * 0.30; // tactile fine grain dry -> softer under rain water film
    asphaltMat.normalScale.set(normScale, normScale);
    this.vehicleVisuals.setWetness(w);
    this.vehicleVisuals.setFogScatter(ef);
    this.forestAssets.update(dt);

    // Dim moon, halo, stars, and moonlit shadow contrast gently under overcast storm clouds
    // and more deeply under supernatural encounter fog so headlights dominate the ghost reveal.
    const moonVis = Math.max(0.18, 1 - weather.cloudCoverage * 0.72);
    this.moonKey.intensity = 0.62 * (0.45 + 0.55 * moonVis) * (1 - ef * 0.78);
    this.hemi.intensity = 0.96 * (1 - ef * 0.56);
    this.nightSky.update(dt, weather.cloudCoverage, moonVis, this.pixelRatio, ef * 0.92);
    const mistMat = this.mistRing.material;
    if (mistMat instanceof THREE.MeshBasicMaterial) {
      mistMat.opacity = Math.min(0.86, 0.34 + Math.min(0.42, weather.fogDensity * 30) + ef * 0.36);
    }

    const pos = this.vehicleVisuals.root.position;
    if (this.scenery === 'mountain_pass') {
      const off = this.worldStreamer.rebaser.offset;
      const logicalPos = telemetry?.position
        ? {
            x: telemetry.position.x - off.x,
            y: telemetry.position.y - off.y,
            z: telemetry.position.z - off.z,
          }
        : {
            x: pos.x - off.x,
            y: pos.y - off.y,
            z: pos.z - off.z,
          };
      this.cityValley?.update(pos, logicalPos, dt, ef);
    }
    const heading = telemetry?.headingRad ?? 0;
    const speedMs = telemetry?.forwardSpeedMs ?? 0;
    this.rainSystem.update(dt, weather.rainfall, pos, heading, speedMs);
    this.windshieldEffects.setCompactCockpitFit(this.vehicleVisuals.usesGlbInterior());
    this.windshieldEffects.update(dt, weather.rainfall, isCockpit);
  }

  /** Attach procedural night PMREM environment reflections only to glossy materials. */
  attachRenderer(renderer: THREE.WebGLRenderer): void {
    this.pixelRatio = renderer.getPixelRatio();
    if (this.envTexture) {
      this.envTexture.dispose();
    }
    this.envTexture = createMoonlitEnvTexture(renderer);
    // Do NOT set scene.environment globally — scoping envMap avoids compiling heavy
    // ENVMAP_PMREM PBR shaders for matte trees, bushes, terrain, shoulders, and trim.
    this.roadAssets.asphaltMat.envMap = this.detailedRoadEnabled ? this.envTexture : null;
    this.roadAssets.asphaltMat.normalMap = this.detailedRoadEnabled
      ? this.asphaltTextures.normalMap
      : null;
    this.roadAssets.asphaltMat.needsUpdate = true;
    this.roadAssets.guardrailMat.envMap = this.envTexture;
    this.roadAssets.guardrailMat.envMapIntensity = 0.85;
    this.roadAssets.guardrailMat.needsUpdate = true;
    this.vehicleVisuals.setEnvMap(this.envTexture);
    this.trafficManager.setEnvMap(this.envTexture);
  }

  preloadTrafficModels(): void {
    void this.trafficManager.preloadModels();
  }

  syncVehicle(
    telemetry: VehicleTelemetry,
    nowMs: number,
    prevTelemetry?: VehicleTelemetry | null,
    alpha = 1,
  ): void {
    this.vehicleVisuals.sync(telemetry, nowMs, prevTelemetry, alpha);
    const p = this.vehicleVisuals.root.position;
    this.nightSky.followPosition(p.x, p.y, p.z);
    this.treelineRing.position.set(p.x, p.y - 4, p.z);
    this.ridgeRingNear.position.set(p.x, p.y - 7, p.z);
    this.ridgeRingFar.position.set(p.x, p.y - 10, p.z);
    this.mistRing.position.set(p.x, p.y + 8, p.z);

    // Keep moon shadow frustum centered ahead of the player and texel-snapped to prevent crawling.
    const sinY = Math.sin(telemetry.headingRad);
    const cosY = Math.cos(telemetry.headingRad);
    const snap = 0.5;
    const tx = Math.round((p.x - sinY * 28) / snap) * snap;
    const ty = Math.round(p.y / snap) * snap;
    const tz = Math.round((p.z - cosY * 28) / snap) * snap;
    this.moonKey.target.position.set(tx, ty, tz);
    this.moonKey.position.set(
      tx + this.activeMoonDir.x * 140,
      ty + this.activeMoonDir.y * 140,
      tz + this.activeMoonDir.z * 140,
    );
  }

  /** Applies graphics quality preset live (shadow map size, mirror RT resolution, rain count). */
  applyGraphicsPreset(preset: GraphicsPresetConfig, renderer?: THREE.WebGLRenderer): void {
    this.moonKey.castShadow = preset.shadowsEnabled;
    this.moonKey.shadow.radius = preset.shadowRadius;
    this.shadowUpdateIntervalMs = preset.shadowUpdateIntervalMs;
    this.lastShadowUpdateMs = 0;
    this.lastShadowPos.set(Number.NaN, Number.NaN, Number.NaN);
    if (
      this.moonKey.shadow.mapSize.x !== preset.shadowMapSize ||
      this.moonKey.shadow.mapSize.y !== preset.shadowMapSize
    ) {
      this.moonKey.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      this.moonKey.shadow.map?.dispose();
      this.moonKey.shadow.map = null;
    }

    this.mirrorsEnabled = preset.mirrorsEnabled;
    this.mirrorFrameSkip = preset.mirrorFrameSkip;
    this.mirrorUpdateIntervalMs = preset.mirrorUpdateIntervalMs;
    this.lastMirrorUpdateMs = 0;
    this.worldStreamer.setWindowSize(preset.segmentsAhead, preset.segmentsBehind);
    if (preset.mirrorsEnabled) {
      if (this.mirrorRT.width !== preset.mirrorWidth || this.mirrorRT.height !== preset.mirrorHeight) {
        this.mirrorRT.setSize(preset.mirrorWidth, preset.mirrorHeight);
        this.mirrorCamera.aspect = preset.mirrorWidth / preset.mirrorHeight;
        this.mirrorCamera.updateProjectionMatrix();
      }
      this.vehicleVisuals.setMirrorTexture(this.mirrorRT.texture);
    } else {
      this.vehicleVisuals.setMirrorTexture(null);
    }

    this.rainSystem.setDensityScale(preset.rainScale);

    // Strip tangent-space normalMap and PMREM envMap on Low preset to maximize battery/thermal savings.
    this.detailedRoadEnabled = preset.id !== 'low';
    const nextNormalMap = this.detailedRoadEnabled ? this.asphaltTextures.normalMap : null;
    const nextEnvMap = this.detailedRoadEnabled ? this.envTexture : null;
    if (
      this.roadAssets.asphaltMat.normalMap !== nextNormalMap ||
      this.roadAssets.asphaltMat.envMap !== nextEnvMap
    ) {
      this.roadAssets.asphaltMat.normalMap = nextNormalMap;
      this.roadAssets.asphaltMat.envMap = nextEnvMap;
      this.roadAssets.asphaltMat.needsUpdate = true;
    }

    if (renderer) {
      renderer.shadowMap.autoUpdate = preset.shadowsEnabled && preset.shadowUpdateIntervalMs === 0;
      renderer.shadowMap.needsUpdate = preset.shadowsEnabled;
      this.pixelRatio = renderer.getPixelRatio();
    }
  }

  /**
   * Time/distance-based shadow map updater so mobile Balanced preset never exceeds its
   * interval cap (~11 Hz max while driving, ~4 Hz idle) instead of re-rasterizing the
   * entire pine forest every single frame.
   */
  updateShadowsIfNeeded(renderer: THREE.WebGLRenderer, nowMs: number): void {
    if (!this.moonKey.castShadow || this.shadowUpdateIntervalMs <= 0) {
      return;
    }
    const p = this.vehicleVisuals.root.position;
    if (Number.isNaN(this.lastShadowPos.x)) {
      this.lastShadowUpdateMs = nowMs;
      this.lastShadowPos.copy(p);
      renderer.shadowMap.needsUpdate = true;
      return;
    }
    const elapsed = nowMs - this.lastShadowUpdateMs;
    if (elapsed < this.shadowUpdateIntervalMs) {
      return;
    }
    const movedSq = p.distanceToSquared(this.lastShadowPos);
    if (movedSq >= 0.25 || elapsed >= 250) {
      this.lastShadowUpdateMs = nowMs;
      this.lastShadowPos.copy(p);
      renderer.shadowMap.needsUpdate = true;
    }
  }

  /** Renders the rear highway/traffic into the shared Porsche interior mirror render target. */
  updateMirrors(renderer: THREE.WebGLRenderer, nowMs: number = performance.now()): void {
    if (!this.mirrorsEnabled) {
      return;
    }
    if (this.mirrorUpdateIntervalMs > 0) {
      if (this.lastMirrorUpdateMs > 0 && nowMs - this.lastMirrorUpdateMs < this.mirrorUpdateIntervalMs) {
        return;
      }
      this.lastMirrorUpdateMs = nowMs;
    } else {
      this.mirrorFrameCounter += 1;
      if (this.mirrorFrameSkip > 1 && this.mirrorFrameCounter % this.mirrorFrameSkip !== 0) {
        return;
      }
    }
    const carRoot = this.vehicleVisuals.root;
    carRoot.updateMatrixWorld(true);

    // Rear-facing camera just behind the Porsche rear deck looking straight back down the road.
    this.mirrorCamPos.set(0, 0.72, 2.15).applyMatrix4(carRoot.matrixWorld);
    this.mirrorLookAt.set(0, 0.42, 32).applyMatrix4(carRoot.matrixWorld);
    this.mirrorCamera.position.copy(this.mirrorCamPos);
    this.mirrorCamera.up.set(0, 1, 0);
    this.mirrorCamera.lookAt(this.mirrorLookAt);

    const prevVis = carRoot.visible;
    const prevAutoShadow = renderer.shadowMap.autoUpdate;
    carRoot.visible = false;
    renderer.shadowMap.autoUpdate = false;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.mirrorRT);
    renderer.render(this.scene, this.mirrorCamera);
    renderer.setRenderTarget(prevTarget);

    renderer.shadowMap.autoUpdate = prevAutoShadow;
    carRoot.visible = prevVis;
  }

  handleContextRestored(renderer?: THREE.WebGLRenderer): void {
    this.asphaltTextures.map.needsUpdate = true;
    this.asphaltTextures.roughnessMap.needsUpdate = true;
    this.asphaltTextures.normalMap.needsUpdate = true;
    this.shoulderTexture.needsUpdate = true;
    this.mistTexture.needsUpdate = true;
    this.chevronTexture.needsUpdate = true;
    this.rockCliffTexture.needsUpdate = true;
    this.nightSky.handleContextRestored();
    if (renderer) {
      this.attachRenderer(renderer);
    }
    this.vehicleVisuals.setMirrorTexture(this.mirrorRT.texture);
    for (const mat of this.localMaterials) {
      mat.needsUpdate = true;
    }
    this.roadAssets.asphaltMat.needsUpdate = true;
    this.roadAssets.shoulderMat.needsUpdate = true;
    this.roadAssets.terrainMat.needsUpdate = true;
    this.roadAssets.mountainTerrainMat.needsUpdate = true;
    this.roadAssets.edgeLineMat.needsUpdate = true;
    this.roadAssets.centerDashMat.needsUpdate = true;
    this.roadAssets.guardrailMat.needsUpdate = true;
    this.roadAssets.guardrailPostMat.needsUpdate = true;
    this.roadAssets.guardrailReflectorMat.needsUpdate = true;
    this.roadAssets.delineatorLeftMat.needsUpdate = true;
    this.roadAssets.delineatorRightMat.needsUpdate = true;
    this.roadAssets.chevronMat.needsUpdate = true;
    this.forestAssets.treeMaterial.needsUpdate = true;
    this.forestAssets.bushMaterial.needsUpdate = true;
    this.forestAssets.rockMaterial.needsUpdate = true;
    this.vehicleVisuals.handleContextRestored();
    this.rainSystem.handleContextRestored();
    this.windshieldEffects.handleContextRestored();
    this.trafficManager.handleContextRestored();
  }

  applyRebaseShift(delta: Vec3): void {
    this.worldStreamer.applyRebaseShift(delta);
    this.trafficManager.applyRebaseShift(delta);
    this.nightSky.applyRebaseShift(delta);
    this.treelineRing.position.x += delta.x;
    this.treelineRing.position.y += delta.y;
    this.treelineRing.position.z += delta.z;
    this.ridgeRingNear.position.x += delta.x;
    this.ridgeRingNear.position.y += delta.y;
    this.ridgeRingNear.position.z += delta.z;
    this.ridgeRingFar.position.x += delta.x;
    this.ridgeRingFar.position.y += delta.y;
    this.ridgeRingFar.position.z += delta.z;
    this.mistRing.position.x += delta.x;
    this.mistRing.position.y += delta.y;
    this.mistRing.position.z += delta.z;
    this.moonKey.position.x += delta.x;
    this.moonKey.position.y += delta.y;
    this.moonKey.position.z += delta.z;
    this.moonKey.target.position.x += delta.x;
    this.moonKey.target.position.y += delta.y;
    this.moonKey.target.position.z += delta.z;
  }

  dispose(): void {
    this.trafficManager.dispose();
    this.rainSystem.dispose();
    this.windshieldEffects.dispose();
    this.worldStreamer.dispose();
    this.vehicleVisuals.dispose();
    this.roadAssets.dispose();
    this.forestAssets.dispose();
    this.asphaltTextures.dispose();
    this.shoulderTexture.dispose();
    this.mistTexture.dispose();
    this.chevronTexture.dispose();
    this.rockCliffTexture.dispose();
    this.cityValley?.dispose();
    this.cityValley = null;
    this.nightSky.dispose();
    this.mirrorRT.dispose();
    this.envTexture?.dispose();
    this.envTexture = null;
    for (const geo of this.localGeometries) {
      geo.dispose();
    }
    for (const mat of this.localMaterials) {
      mat.dispose();
    }
    this.localGeometries.length = 0;
    this.localMaterials.length = 0;
    this.scene.clear();
  }

  private createSharedRoadAssets(): SharedRoadAssets {
    // Tactile moonlit asphalt with high-res mineral aggregate & tangent-space normalMap!
    const asphaltMat = new THREE.MeshStandardMaterial({
      color: '#a8b6c9',
      map: this.asphaltTextures.map,
      roughnessMap: this.asphaltTextures.roughnessMap,
      normalMap: this.asphaltTextures.normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.18,
    });
    const shoulderMat = new THREE.MeshLambertMaterial({
      color: '#8f9bab',
      map: this.shoulderTexture,
      side: THREE.DoubleSide,
    });
    const terrainMat = new THREE.MeshLambertMaterial({
      color: '#0c1520',
    });
    const mountainTerrainMat = new THREE.MeshLambertMaterial({
      color: '#dce4ef',
      map: this.rockCliffTexture,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    const edgeLineMat = new THREE.MeshLambertMaterial({
      color: '#dce6f5',
      emissive: '#586c87',
      emissiveIntensity: 0.45,
    });
    const centerDashMat = new THREE.MeshLambertMaterial({
      color: '#facc15',
      emissive: '#b4740d',
      emissiveIntensity: 0.58,
    });
    const guardrailMat = new THREE.MeshStandardMaterial({
      color: '#8f9fb5',
      roughness: 0.36,
      metalness: 0.72,
      side: THREE.DoubleSide,
    });
    const guardrailPostGeo = new THREE.BoxGeometry(0.11, 0.78, 0.11);
    const guardrailPostMat = new THREE.MeshLambertMaterial({
      color: '#4e5b6e',
    });
    const guardrailReflectorGeo = new THREE.BoxGeometry(0.06, 0.11, 0.28);
    const guardrailReflectorMat = new THREE.MeshBasicMaterial({ color: '#ff9f2e' });

    const delineatorGeo = new THREE.BoxGeometry(0.12, 1.05, 0.06);
    const delineatorLeftMat = new THREE.MeshLambertMaterial({
      color: '#b0bac7',
      emissive: '#f59e0b',
      emissiveIntensity: 0.95,
    });
    const delineatorRightMat = new THREE.MeshLambertMaterial({
      color: '#e2e8f0',
      emissive: '#ffaa3b',
      emissiveIntensity: 0.85,
    });
    const chevronGeo = new THREE.PlaneGeometry(1.15, 0.92);
    const chevronMat = new THREE.MeshBasicMaterial({
      map: this.chevronTexture,
      side: THREE.DoubleSide,
    });

    return {
      asphaltMat,
      shoulderMat,
      terrainMat,
      mountainTerrainMat,
      edgeLineMat,
      centerDashMat,
      guardrailMat,
      guardrailPostGeo,
      guardrailPostMat,
      guardrailReflectorGeo,
      guardrailReflectorMat,
      delineatorGeo,
      delineatorLeftMat,
      delineatorRightMat,
      chevronGeo,
      chevronMat,
      dispose() {
        asphaltMat.dispose();
        shoulderMat.dispose();
        terrainMat.dispose();
        mountainTerrainMat.dispose();
        edgeLineMat.dispose();
        centerDashMat.dispose();
        guardrailMat.dispose();
        guardrailPostGeo.dispose();
        guardrailPostMat.dispose();
        guardrailReflectorGeo.dispose();
        guardrailReflectorMat.dispose();
        delineatorGeo.dispose();
        delineatorLeftMat.dispose();
        delineatorRightMat.dispose();
        chevronGeo.dispose();
        chevronMat.dispose();
      },
    };
  }

  private createChevronSignTexture(): THREE.CanvasTexture {
    const w = 128;
    const h = 104;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#11151d';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffaa28';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    // Bold reflective amber chevron arrow pointing right (+X); mirrored for left hairpins.
    ctx.fillStyle = '#ffbf3c';
    ctx.beginPath();
    ctx.moveTo(28, 12);
    ctx.lineTo(66, 12);
    ctx.lineTo(106, h / 2);
    ctx.lineTo(66, h - 12);
    ctx.lineTo(28, h - 12);
    ctx.lineTo(68, h / 2);
    ctx.closePath();
    ctx.fill();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createHorizontalMistBandTexture(): THREE.CanvasTexture {
    const w = 128;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, 'rgba(30, 50, 82, 0.0)');
    grad.addColorStop(0.32, 'rgba(66, 94, 134, 0.22)');
    grad.addColorStop(0.62, 'rgba(84, 114, 152, 0.36)');
    grad.addColorStop(0.86, 'rgba(42, 62, 92, 0.18)');
    grad.addColorStop(1.0, 'rgba(18, 28, 44, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createRockCliffTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    let seed = 773311;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // High-value neutral granite grain so vertex colors + moonlight control final cliff brightness cleanly.
    ctx.fillStyle = '#aeb8c6';
    ctx.fillRect(0, 0, size, size);

    // Horizontal stratified rock bands & ledges
    for (let y = 0; y < size; y += 6) {
      const h = 4 + Math.floor(rand() * 14);
      const lum = Math.floor(148 + rand() * 82);
      ctx.fillStyle = `rgba(${lum - 6}, ${lum}, ${lum + 10}, ${(0.28 + rand() * 0.28).toFixed(2)})`;
      ctx.fillRect(0, y, size, h);
    }

    // Angular fracture crevices & shadowed rock facets
    for (let i = 0; i < 520; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 14 + rand() * 58;
      const h = 4 + rand() * 18;
      const dark = rand() < 0.56;
      ctx.fillStyle = dark ? 'rgba(52, 62, 78, 0.42)' : 'rgba(224, 232, 244, 0.24)';
      ctx.fillRect(x, y, w, h);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 14);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  private createMountainRingGeometry(
    radius: number,
    radialSegments: number,
    baseHeight: number,
    amplitude: number,
    phase: number,
    isTreeline: boolean,
    bottomHex: string,
    crestHex: string,
  ): THREE.BufferGeometry {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const bot = new THREE.Color(bottomHex);
    const top = new THREE.Color(crestHex);

    for (let i = 0; i <= radialSegments; i += 1) {
      const a = (i / radialSegments) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;

      let h: number;
      if (isTreeline) {
        // Jagged dense pine-spire silhouette directly behind roadside tree trunks.
        const rolling = Math.sin(a * 7 + phase) * 3.8 + Math.cos(a * 13 + phase * 1.4) * 2.2;
        const spire = Math.abs(Math.sin(a * 36 + phase * 2.1)) * (amplitude * 0.65)
                    + ((i % 3 === 0 ? 1 : 0.45) * amplitude * 0.35);
        h = baseHeight + rolling + spire;
      } else {
        // Sweeping layered alpine mountain ranges with craggy secondary peaks.
        const major = Math.pow(0.5 + 0.5 * Math.sin(a * 4 + phase), 1.35) * amplitude * 0.85;
        const ridge = Math.sin(a * 9 + phase * 1.7) * amplitude * 0.32
                    + Math.cos(a * 17 + phase * 2.3) * amplitude * 0.16
                    + Math.abs(Math.sin(a * 29 + phase)) * amplitude * 0.14;
        h = baseHeight + major + ridge;
      }

      positions.push(x, -18, z, x, h, z);
      colors.push(bot.r, bot.g, bot.b, top.r, top.g, top.b);
      if (i < radialSegments) {
        const b = i * 2;
        indices.push(b, b + 2, b + 1, b + 2, b + 3, b + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    return geo;
  }
}
