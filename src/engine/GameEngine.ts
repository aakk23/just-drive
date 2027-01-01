import { AudioManager } from '../audio/AudioManager.ts';
import type { AudioLayer, AudioSnapshot } from '../audio/types.ts';
import { InputManager } from '../controls/InputManager.ts';
import type { TouchControlAction } from '../controls/TouchController.ts';
import { DiagnosticsCollector } from '../diagnostics/diagnostics.ts';
import type { DiagnosticsSnapshot, RendererStatus } from '../diagnostics/types.ts';
import { GhostFigure } from '../easterEgg/GhostFigure.ts';
import { WrongWaySystem } from '../easterEgg/WrongWaySystem.ts';
import { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import { DEFAULT_VEHICLE_CONFIG } from '../vehicle/VehicleConfig.ts';
import type { MetricsDelta } from '../progress/playerMetrics.ts';
import type { PlayerCarColorId } from '../vehicle/vehicleColors.ts';
import { VehicleDynamics, type VehicleTelemetry } from '../vehicle/VehicleDynamics.ts';
import { WeatherManager, type WeatherMode } from '../weather/WeatherManager.ts';
import { DEFAULT_WORLD_SEED, SCENERY_OPTIONS, type SceneryId } from '../world/types.ts';
import {
  GRAPHICS_PRESETS,
  getNextGraphicsPreset,
  getNextTrafficDensity,
  loadUserSettings,
  type FpsLimitId,
  type GraphicsPresetId,
  type TrafficDensityId,
} from '../state/graphicsSettings.ts';
import { CameraManager, type CameraMode } from './CameraManager.ts';
import { GameLoop } from './GameLoop.ts';
import { Renderer } from './Renderer.ts';
import { SceneManager } from './SceneManager.ts';

export interface EngineUiCallbacks {
  onRendererStatusChange: (status: RendererStatus, message: string | null) => void;
  onContextRecoveryTimeout: () => void;
  onLoadingProgress?: (progress: number, ready: boolean) => void;
  onStartedChange: (started: boolean) => void;
  onDriveStarted: () => void;
  onDistanceProgress: (prevRunMeters: number, nextRunMeters: number) => void;
  onRunReset: () => void;
  onMetricsDelta?: (delta: MetricsDelta) => void;
  onPausedChange: (paused: boolean) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onHeadlightsChange: (on: boolean) => void;
  onWeatherModeChange: (mode: WeatherMode) => void;
  onSceneryChange: (scenery: SceneryId) => void;
  onGraphicsPresetChange: (preset: GraphicsPresetId) => void;
  onFpsLimitChange?: (fpsLimit: FpsLimitId) => void;
  onTrafficDensityChange: (density: TrafficDensityId) => void;
  onPlayerCarColorChange: (color: PlayerCarColorId) => void;
  onTiltChange: (enabled: boolean, message: string | null) => void;
  onWrongWayUiChange: (visible: boolean, sinisterMessage: string | null, blackoutOpacity?: number) => void;
}

const CONTEXT_RECOVERY_TIMEOUT_MS = 6000;
const ASSET_LOADING_FALLBACK_MS = 15000;

export class GameEngine {
  readonly diagnostics = new DiagnosticsCollector();
  readonly audio = new AudioManager();
  private readonly renderer: Renderer;
  private readonly sceneManager: SceneManager;
  private readonly cameraManager: CameraManager;
  private readonly physicsWorld = new PhysicsWorld();
  private readonly vehicleDynamics = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
  private readonly weatherManager = new WeatherManager();
  private readonly wrongWay = new WrongWaySystem();
  private readonly ghostFigure = new GhostFigure();
  private ghostOpacity = 0;
  private encounterFogFactor = 0;
  private encounterAudioLevel = 0;
  private preEncounterCameraMode: CameraMode | null = null;
  private pendingCockpitVisualSwitch = false;
  private prevTelemetry: VehicleTelemetry | null = null;
  private currTelemetry: VehicleTelemetry | null = null;
  private readonly inputManager: InputManager;
  private readonly gameLoop: GameLoop;
  private readonly uiCallbacks: EngineUiCallbacks;
  private recoveryTimerId: number | null = null;
  private loadingFallbackTimerId: number | null = null;
  private started = false;
  private userPaused = false;
  private prevSpeedMs = 0;
  private validRunMeters = 0;
  private lastTelemetryMeters = 0;
  private lastRecordedRunMeters = 0;
  private pendingReverseMeters = 0;
  private pendingMapMeters = 0;
  private sessionTopSpeedKmh = 0;
  private lastFlushedTopSpeedKmh = 0;
  private carCrashCooldownS = 0;
  private railCrashCooldownS = 0;
  private recentCarCrashTimerS = 0;
  private graphicsPreset: GraphicsPresetId;
  private fpsLimit: FpsLimitId;
  private trafficDensity: TrafficDensityId;
  private playerCarColor: PlayerCarColorId;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, uiCallbacks: EngineUiCallbacks) {
    this.uiCallbacks = uiCallbacks;
    const initialSettings = loadUserSettings();
    this.graphicsPreset = initialSettings.graphicsPreset;
    this.fpsLimit = initialSettings.fpsLimit;
    this.trafficDensity = initialSettings.trafficDensity;
    this.playerCarColor = initialSettings.playerCarColor;

    this.renderer = new Renderer(canvas, this.diagnostics.renderer, {
      onContextLost: () => this.handleContextLost(),
      onContextRestored: () => this.handleContextRestored(),
      onFatalError: (message) => {
        this.clearRecoveryTimer();
        this.diagnostics.physics.status = this.physicsWorld.isReady ? 'paused' : 'idle';
        this.uiCallbacks.onRendererStatusChange(this.diagnostics.renderer.status, message);
      },
    });

    this.sceneManager = new SceneManager(DEFAULT_WORLD_SEED, initialSettings.scenery);
    this.sceneManager.trafficManager.setDensity(this.trafficDensity);
    this.cameraManager = new CameraManager(this.renderer.getAspect());

    this.inputManager = new InputManager({
      onToggleCamera: () => this.toggleCamera(),
      onToggleHeadlights: () => this.toggleHeadlights(),
      onTogglePause: () => this.togglePause(),
      onResetVehicle: () => this.resetVehicleToNearestRoad(),
    });

    this.gameLoop = new GameLoop({
      onFixedUpdate: (fixedDt) => this.fixedUpdate(fixedDt),
      onRender: (alpha, clampedDt, stepsExecuted) => this.renderFrame(alpha, clampedDt, stepsExecuted),
    });
  }

  init(): void {
    this.uiCallbacks.onLoadingProgress?.(18, false);
    let physicsDone = false;
    let vehicleDone = false;
    let readySignaled = false;

    const emitProgress = () => {
      if (this.disposed || readySignaled) return;
      const pct = 18 + (physicsDone ? 32 : 0) + (vehicleDone ? 40 : 0);
      this.uiCallbacks.onLoadingProgress?.(pct, false);
    };

    const finalizeLoading = () => {
      if (this.disposed || readySignaled) return;
      readySignaled = true;
      if (this.loadingFallbackTimerId !== null) {
        window.clearTimeout(this.loadingFallbackTimerId);
        this.loadingFallbackTimerId = null;
      }
      this.uiCallbacks.onLoadingProgress?.(96, false);
      // Wait two animation frames so the real hero Porsche + world paint cleanly before fade-out.
      window.requestAnimationFrame(() => {
        if (this.disposed) return;
        window.requestAnimationFrame(() => {
          if (!this.disposed) {
            this.uiCallbacks.onLoadingProgress?.(100, true);
          }
        });
      });
    };

    this.loadingFallbackTimerId = window.setTimeout(() => {
      finalizeLoading();
    }, ASSET_LOADING_FALLBACK_MS);

    const physicsPromise = this.initPhysics().finally(() => {
      physicsDone = true;
      emitProgress();
    });

    const rendererOk = this.renderer.init();
    this.sceneManager.vehicleVisuals.setBodyColor(this.playerCarColor);
    let vehiclePromise: Promise<void> = Promise.resolve();

    if (rendererOk && this.renderer.threeRenderer) {
      this.applyGraphicsPreset(this.graphicsPreset, false);
      this.sceneManager.attachRenderer(this.renderer.threeRenderer);
      this.uiCallbacks.onLoadingProgress?.(28, false);
      vehiclePromise = this.sceneManager.vehicleVisuals.tryLoadGlbSedan().then((loaded) => {
        if (!this.disposed && loaded) {
          this.sceneManager.vehicleVisuals.setCameraMode(this.cameraManager.getMode());
        }
        if (!this.disposed) {
          this.diagnostics.physics.vehicleVisualMode =
            this.sceneManager.vehicleVisuals.getVisualMode();
          // Defer traffic GLB downloads until hero vehicle finishes so critical assets win bandwidth.
          const startTraffic = () => {
            if (!this.disposed) {
              this.sceneManager.preloadTrafficModels();
            }
          };
          if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(startTraffic, { timeout: 2500 });
          } else {
            window.setTimeout(startTraffic, 600);
          }
        }
      }).finally(() => {
        vehicleDone = true;
        emitProgress();
      });
    } else {
      vehicleDone = true;
      finalizeLoading();
    }

    if (rendererOk) {
      void Promise.all([physicsPromise, vehiclePromise]).then(() => {
        finalizeLoading();
      });
    }
    this.cameraManager.updateAspect(this.renderer.getAspect());
    this.uiCallbacks.onRendererStatusChange(
      this.diagnostics.renderer.status,
      this.diagnostics.renderer.lastError,
    );

    const s = this.sceneManager.worldStreamer.getSpawnPoint();
    this.sceneManager.vehicleVisuals.root.position.set(s.position.x, s.position.y, s.position.z);
    this.sceneManager.vehicleVisuals.root.quaternion.set(
      s.rotation.x,
      s.rotation.y,
      s.rotation.z,
      s.rotation.w,
    );

    this.sceneManager.scene.add(this.ghostFigure.group);
    this.updateWorldDiagnostics();

    if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
      (window as unknown as Record<string, unknown>).__endlessNightDriveE2E = {
        advanceWrongWayMeters: (meters: number) => {
          this.wrongWay.forceAdvanceMeters(meters);
        },
        advanceEncounterSec: (seconds: number) => {
          this.wrongWay.forceAdvanceEncounterSec(seconds);
        },
        faceWrongWay: () => {
          const state = this.physicsWorld.getChassisState();
          if (!state) return;
          const { frame } = this.sceneManager.worldStreamer.sampleNearestRoadFrame(state.position);
          const spawn = this.sceneManager.worldStreamer.spline.frameToSpawnPoint(
            { ...frame, yaw: frame.yaw + Math.PI, grade: -frame.grade },
            -1.8,
          );
          const localPos = this.sceneManager.worldStreamer.rebaser.toLocal(spawn.position);
          this.physicsWorld.resetVehicleTo({ ...spawn, position: localPos });
          this.cameraManager.reset();
        },
        getWrongWayState: () => ({
          phase: this.wrongWay.getPhase(),
          meters: this.wrongWay.getWrongWayMeters(),
          encounterActive: this.wrongWay.isEncounterActive(),
          usedFallback: this.wrongWay.getUsedStraightFallback(),
          validRunMeters: this.validRunMeters,
          cameraMode: this.cameraManager.getMode(),
        }),
      };
    }

    if (rendererOk) {
      window.addEventListener('pointerdown', this.handleFirstUserGesture, { passive: true });
      window.addEventListener('keydown', this.handleGlobalAudioKey);
      window.addEventListener('beforeunload', this.handleBeforeUnload);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.syncLoopTargetFps();
      this.gameLoop.start();
    }
  }

  setTouchControl(pointerId: number, action: TouchControlAction | null): void {
    if (action === null) {
      this.inputManager.touch.release(pointerId);
    } else {
      this.inputManager.touch.press(pointerId, action);
    }
  }

  setTouchActions(pointerId: number, actions: readonly TouchControlAction[]): void {
    this.inputManager.touch.pressActions(pointerId, actions);
  }

  setTouchSteering(value: number | null): void {
    this.inputManager.touch.setSteering(value);
  }

  clearTouchControls(): void {
    this.inputManager.touch.clear();
  }

  setCameraMode(mode: CameraMode): void {
    if (this.wrongWay.isEncounterActive() || this.cameraManager.getMode() === mode) {
      return;
    }
    this.cameraManager.setMode(mode);
    this.sceneManager.vehicleVisuals.setCameraMode(mode);
    this.audio.playUiClick();
    this.uiCallbacks.onCameraModeChange(mode);
  }

  toggleCamera(): void {
    if (this.wrongWay.isEncounterActive()) {
      return;
    }
    const mode = this.cameraManager.toggleMode();
    this.sceneManager.vehicleVisuals.setCameraMode(mode);
    this.audio.playUiClick();
    this.uiCallbacks.onCameraModeChange(mode);
  }

  setHeadlights(on: boolean): void {
    if (this.sceneManager.vehicleVisuals.getHeadlightsOn() === on) {
      return;
    }
    this.sceneManager.vehicleVisuals.setHeadlights(on);
    this.audio.playUiClick();
    this.uiCallbacks.onHeadlightsChange(on);
  }

  toggleHeadlights(): void {
    const next = !this.sceneManager.vehicleVisuals.getHeadlightsOn();
    this.sceneManager.vehicleVisuals.setHeadlights(next);
    this.audio.playUiClick();
    this.uiCallbacks.onHeadlightsChange(next);
  }

  setWeatherMode(mode: WeatherMode): void {
    if (this.weatherManager.getMode() === mode) {
      return;
    }
    this.weatherManager.setMode(mode, 1.2);
    this.audio.playUiClick();
    this.uiCallbacks.onWeatherModeChange(mode);
    this.updateWorldDiagnostics();
  }

  cycleWeather(): void {
    const mode = this.weatherManager.cycleMode();
    this.audio.playUiClick();
    this.uiCallbacks.onWeatherModeChange(mode);
    this.updateWorldDiagnostics();
  }

  /** Scenery switching is locked to the Start Menu so the road spline never swaps mid-drive. */
  cycleScenery(): void {
    if (this.started) {
      return;
    }
    const cur = this.sceneManager.getScenery();
    const idx = SCENERY_OPTIONS.findIndex((o) => o.id === cur);
    const next = SCENERY_OPTIONS[(idx + 1) % SCENERY_OPTIONS.length]!.id;
    this.setScenery(next);
  }

  setScenery(scenery: SceneryId): void {
    if (this.started || this.sceneManager.getScenery() === scenery) {
      return;
    }
    this.sceneManager.setScenery(scenery);
    this.resetVehicle();
    this.audio.playUiClick();
    this.uiCallbacks.onSceneryChange(scenery);
    this.updateWorldDiagnostics();
  }

  cycleGraphicsPreset(): void {
    this.applyGraphicsPreset(getNextGraphicsPreset(this.graphicsPreset), true);
  }

  applyGraphicsPreset(presetId: GraphicsPresetId, playClick = true): void {
    this.graphicsPreset = presetId;
    const preset = GRAPHICS_PRESETS[presetId];
    this.renderer.setQualitySettings(
      preset.maxPixelRatio,
      preset.shadowsEnabled,
      preset.shadowUpdateIntervalMs === 0,
    );
    this.sceneManager.applyGraphicsPreset(preset, this.renderer.threeRenderer ?? undefined);
    if (playClick) {
      this.audio.playUiClick();
    }
    this.uiCallbacks.onGraphicsPresetChange(presetId);
  }

  setFpsLimit(fpsLimit: FpsLimitId, playClick = true): void {
    this.fpsLimit = fpsLimit;
    this.syncLoopTargetFps();
    if (playClick) {
      this.audio.playUiClick();
    }
    this.uiCallbacks.onFpsLimitChange?.(fpsLimit);
  }

  private syncLoopTargetFps(): void {
    // Keep the idle Start Menu cool at 30 FPS; use the player's chosen FPS limit while driving.
    this.gameLoop.setTargetFps(this.started ? this.fpsLimit : 30);
  }

  cycleTrafficDensity(): void {
    this.setTrafficDensity(getNextTrafficDensity(this.trafficDensity), true);
  }

  setTrafficDensity(density: TrafficDensityId, playClick = true): void {
    if (this.trafficDensity === density) {
      return;
    }
    this.trafficDensity = density;
    this.sceneManager.trafficManager.setDensity(density);
    if (playClick) {
      this.audio.playUiClick();
    }
    this.uiCallbacks.onTrafficDensityChange(density);
    this.updateWorldDiagnostics();
  }

  setPlayerCarColor(color: PlayerCarColorId, playClick = true): void {
    if (this.playerCarColor === color) {
      return;
    }
    this.playerCarColor = color;
    this.sceneManager.vehicleVisuals.setBodyColor(color);
    if (playClick) {
      this.audio.playUiClick();
    }
    this.uiCallbacks.onPlayerCarColorChange(color);
  }

  async toggleTiltSteering(): Promise<void> {
    this.audio.playUiClick();
    if (this.inputManager.tilt.isEnabled()) {
      this.inputManager.tilt.disable();
      this.uiCallbacks.onTiltChange(false, null);
      return;
    }
    const result = await this.inputManager.tilt.enable();
    if (result.enabled) {
      this.uiCallbacks.onTiltChange(true, 'Tilt active — hold phone upright and tap Calibrate.');
    } else {
      this.uiCallbacks.onTiltChange(false, result.reason ?? 'Tilt unavailable.');
    }
  }

  calibrateTiltSteering(): void {
    this.inputManager.tilt.calibrate();
    this.audio.playUiClick();
  }

  getAudioSnapshot(): AudioSnapshot {
    return this.audio.getSnapshot();
  }

  setAudioVolume(layer: AudioLayer, value: number): void {
    this.audio.setVolume(layer, value);
  }

  toggleAudioMute(): boolean {
    return this.audio.toggleMute();
  }

  startDrive(): void {
    if (this.disposed || this.started) {
      return;
    }
    this.audio.unlock();
    this.audio.playUiClick();
    this.tryLockLandscape();
    this.started = true;
    this.userPaused = false;
    this.syncLoopTargetFps();
    this.lastRecordedRunMeters = 0;
    this.validRunMeters = 0;
    this.lastTelemetryMeters = 0;
    this.clearWrongWaySequence();
    this.inputManager.clearAll();
    this.inputManager.attach();
    if (!this.renderer.isContextLost && !document.hidden) {
      this.gameLoop.resume();
      this.audio.resumeFromPause();
      if (this.physicsWorld.isReady) {
        this.diagnostics.physics.status = 'stepping';
      }
    }
    this.uiCallbacks.onDriveStarted();
    this.uiCallbacks.onPausedChange(false);
    this.uiCallbacks.onStartedChange(true);
  }

  returnToMenu(): void {
    if (this.disposed) {
      return;
    }
    this.flushDistanceRecord();
    this.audio.playUiClick();
    this.started = false;
    this.userPaused = false;
    this.syncLoopTargetFps();
    this.inputManager.clearAll();
    this.inputManager.detach();
    this.resetVehicle();
    this.audio.suspendForPause();
    if (!this.renderer.isContextLost && !document.hidden) {
      this.gameLoop.resume();
    }
    this.uiCallbacks.onPausedChange(false);
    this.uiCallbacks.onStartedChange(false);
  }

  togglePause(): void {
    if (this.renderer.isContextLost || !this.started) {
      return;
    }
    this.setPaused(!this.userPaused);
  }

  setPaused(paused: boolean): void {
    if (!this.started && paused) {
      return;
    }
    this.userPaused = paused;
    if (paused) {
      this.flushDistanceRecord();
      this.inputManager.clearAll();
      this.gameLoop.pause();
      this.audio.suspendForPause();
      if (this.physicsWorld.isReady) {
        this.diagnostics.physics.status = 'paused';
      }
    } else if (!this.renderer.isContextLost && !document.hidden) {
      this.gameLoop.resume();
      this.audio.resumeFromPause();
      if (this.physicsWorld.isReady) {
        this.diagnostics.physics.status = 'stepping';
      }
    }
    this.uiCallbacks.onPausedChange(this.userPaused);
  }

  /** Recovers the car onto the nearest road lane while keeping run progress & traffic intact. */
  resetVehicleToNearestRoad(): void {
    if (!this.physicsWorld.isReady) {
      return;
    }
    this.inputManager.clearAll();
    const currentPos =
      this.physicsWorld.getChassisState()?.position ??
      this.currTelemetry?.position ?? { x: 0, y: 0, z: 0 };
    const spawn = this.sceneManager.worldStreamer.findNearestRoadSpawn(currentPos);
    this.sceneManager.trafficManager.clearNear(spawn.position, 20);
    this.clearWrongWaySequence();
    this.physicsWorld.syncTrafficColliders(this.sceneManager.trafficManager.getColliderTargets());
    this.physicsWorld.resetVehicleTo(spawn);
    this.vehicleDynamics.reset(true);
    this.cameraManager.reset();
    this.gameLoop.resetClock();
    this.prevSpeedMs = 0;

    const zeroInput = { throttle: 0, brake: 0, steering: 0, handbrake: 0 };
    const snap = this.vehicleDynamics.update(this.gameLoop.fixedDt, zeroInput, this.physicsWorld);
    this.prevTelemetry = snap;
    this.currTelemetry = snap;
    if (snap) {
      this.updatePhysicsDiagnostics(snap);
      this.sceneManager.syncVehicle(snap, performance.now(), snap, 1);
    }
    this.updateWorldDiagnostics();
  }

  /** Full reset back to the starting point (used for Start Menu & scenery switches). */
  resetVehicle(): void {
    if (!this.physicsWorld.isReady) {
      return;
    }
    this.flushDistanceRecord();
    this.lastRecordedRunMeters = 0;
    this.validRunMeters = 0;
    this.lastTelemetryMeters = 0;
    this.clearWrongWaySequence();
    this.uiCallbacks.onRunReset();
    this.inputManager.clearAll();
    const spawn = this.sceneManager.worldStreamer.reset();
    this.sceneManager.trafficManager.reset();
    this.physicsWorld.clearTrafficColliders();
    this.physicsWorld.resetVehicleTo(spawn);
    this.vehicleDynamics.reset();
    this.cameraManager.reset();
    this.gameLoop.resetClock();

    const zeroInput = { throttle: 0, brake: 0, steering: 0, handbrake: 0 };
    const snap = this.vehicleDynamics.update(this.gameLoop.fixedDt, zeroInput, this.physicsWorld);
    this.prevTelemetry = snap;
    this.currTelemetry = snap;
    if (snap) {
      this.updatePhysicsDiagnostics(snap);
      this.sceneManager.syncVehicle(snap, performance.now(), snap, 1);
    }
    this.updateWorldDiagnostics();
  }

  getDiagnosticsSnapshot(): DiagnosticsSnapshot {
    this.diagnostics.physics.fixedDtMs = this.gameLoop.fixedDt * 1000;
    this.diagnostics.physics.totalSteps = this.gameLoop.totalSteps;
    this.diagnostics.physics.accumulatorMs = this.gameLoop.currentAccumulator * 1000;
    this.diagnostics.physics.overflowCount = this.gameLoop.overflowCount;
    this.diagnostics.physics.droppedTimeMs = this.gameLoop.droppedTimeMs;
    this.updateWorldDiagnostics();
    return this.diagnostics.getSnapshot();
  }

  private async initPhysics(): Promise<void> {
    this.diagnostics.rapier.status = 'loading';
    this.diagnostics.rapier.version = this.physicsWorld.version;
    this.diagnostics.rapier.wasmMode = this.physicsWorld.wasmMode;
    this.diagnostics.rapier.lastError = null;

    try {
      const spawn = this.sceneManager.worldStreamer.getSpawnPoint();
      const durationMs = await this.physicsWorld.init(spawn, DEFAULT_VEHICLE_CONFIG.chassisSpec);
      if (this.disposed) {
        return;
      }
      // Attach Rapier collider bridge and populate colliders for initial window.
      this.sceneManager.worldStreamer.attachColliderBridge(this.physicsWorld);

      this.diagnostics.rapier.status = 'ready';
      this.diagnostics.rapier.initDurationMs = durationMs;
      this.diagnostics.physics.status =
        this.renderer.isContextLost || this.userPaused ? 'paused' : 'stepping';
      this.updateWorldDiagnostics();
    } catch (err) {
      if (this.disposed) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      this.diagnostics.rapier.status = 'error';
      this.diagnostics.rapier.lastError = message;
      this.diagnostics.physics.status = 'error';
      this.diagnostics.physics.lastError = `Physics init failed: ${message}`;
    }
  }

  private fixedUpdate(fixedDt: number): void {
    if (!this.physicsWorld.isReady) {
      return;
    }

    try {
      const encounterLocked = this.wrongWay.isEncounterActive();
      const input =
        this.started && !encounterLocked
          ? this.inputManager.read()
          : { throttle: 0, brake: 0, steering: 0, handbrake: 1, boost: 0 };
      const telemetry = this.vehicleDynamics.update(fixedDt, input, this.physicsWorld);
      if (encounterLocked) {
        this.physicsWorld.dampEncounterStop(fixedDt);
      }
      const stepMs = this.physicsWorld.step(fixedDt);

      this.diagnostics.physics.status = 'stepping';
      this.diagnostics.physics.lastStepDurationMs = stepMs;

      if (telemetry) {
        this.prevTelemetry = this.currTelemetry ?? telemetry;
        this.currTelemetry = telemetry;

        // 1. Stream endless road + forest segments as the player advances.
        const postStepState = this.physicsWorld.getChassisState();
        const localPos = postStepState ? postStepState.position : telemetry.position;
        this.sceneManager.worldStreamer.update(localPos);

        // 2. Wrong-way detection & sinister easter-egg state machine (isolated module).
        let nearestRoadFrame: ReturnType<typeof this.sceneManager.worldStreamer.sampleNearestRoadFrame> | null = null;
        if (this.carCrashCooldownS > 0) this.carCrashCooldownS = Math.max(0, this.carCrashCooldownS - fixedDt);
        if (this.railCrashCooldownS > 0) this.railCrashCooldownS = Math.max(0, this.railCrashCooldownS - fixedDt);
        if (this.recentCarCrashTimerS > 0) this.recentCarCrashTimerS = Math.max(0, this.recentCarCrashTimerS - fixedDt);

        if (this.started) {
          nearestRoadFrame = this.sceneManager.worldStreamer.sampleNearestRoadFrame(localPos);
          const { frame } = nearestRoadFrame;
          const spline = this.sceneManager.worldStreamer.spline;
          const straightAheadOk = this.wrongWay.isRoadAheadStraight(
            frame.s,
            (s) => spline.curvatureAt(s),
          );
          const wwResult = this.wrongWay.update({
            dt: fixedDt,
            velocity: postStepState ? postStepState.linearVelocity : { x: 0, y: 0, z: 0 },
            roadFrame: frame,
            isReversing: telemetry.isReversing,
            straightAheadOk,
          });
          this.ghostOpacity = wwResult.ghostOpacity;
          this.encounterFogFactor = wwResult.encounterFogFactor;
          this.encounterAudioLevel = wwResult.encounterAudioLevel;
          this.sceneManager.setEncounterFogFactor(this.encounterFogFactor);
          this.uiCallbacks.onWrongWayUiChange(
            wwResult.wrongWayActive,
            wwResult.sinisterMessage,
            wwResult.blackoutOpacity,
          );

          if (wwResult.triggerOminousCue) {
            this.audio.playOminousCue();
          }

          if (wwResult.triggerEncounter) {
            this.uiCallbacks.onMetricsDelta?.({ ghostEncounters: 1 });
            this.spawnWrongWayEncounter(frame.s, localPos);
          }

          if (wwResult.triggerCockpitTransition) {
            this.preEncounterCameraMode = this.cameraManager.getMode();
            if (this.preEncounterCameraMode === 'chase') {
              this.cameraManager.startEncounterCockpitTransition(0.95);
              this.pendingCockpitVisualSwitch = true;
              this.uiCallbacks.onCameraModeChange('cockpit');
            }
          }

          // Protected distance accounting: only credit legitimate forward spline progress.
          const rawDelta = Math.max(0, telemetry.distanceMeters - this.lastTelemetryMeters);
          this.lastTelemetryMeters = telemetry.distanceMeters;
          const isLegitimateForward =
            !wwResult.suppressDistanceRecords && this.wrongWay.shouldCountDistance();
          if (isLegitimateForward) {
            this.validRunMeters += rawDelta;
            this.pendingMapMeters += rawDelta;
          }

          // Track reverse distance & legitimate top speed (exclude wrong-way, encounter lock & physics spikes).
          if (!encounterLocked) {
            if (telemetry.forwardSpeedMs < -0.25) {
              this.pendingReverseMeters += Math.abs(telemetry.forwardSpeedMs) * fixedDt;
            }
            if (
              isLegitimateForward &&
              telemetry.forwardSpeedMs > 0 &&
              telemetry.speedKmh <= 250 &&
              telemetry.speedKmh > this.sessionTopSpeedKmh
            ) {
              this.sessionTopSpeedKmh = telemetry.speedKmh;
            }
          }

          if (wwResult.triggerBlackoutReset) {
            this.resetVehicleBehindBlackout();
            return;
          }
        }

        // 3. Advance rare spline-following traffic (suppressed during the 10 s ghost encounter).
        let trafficImpacted = false;
        if (!this.wrongWay.isEncounterActive()) {
          this.sceneManager.trafficManager.update(
            fixedDt,
            this.sceneManager.worldStreamer.segmentIndex,
            localPos,
          );
          const trafficStates = this.physicsWorld.syncTrafficColliders(
            this.sceneManager.trafficManager.getColliderTargets(),
          );
          trafficImpacted = this.sceneManager.trafficManager.applyPhysicsStates(
            trafficStates,
            fixedDt,
          );
          if (trafficImpacted) {
            this.audio.playImpact(0.75);
            if (this.started && this.carCrashCooldownS <= 0) {
              this.carCrashCooldownS = 0.65;
              this.recentCarCrashTimerS = 0.55;
              this.uiCallbacks.onMetricsDelta?.({ carCrashes: 1 });
            }
          }
          if (this.started) {
            const passEvents = this.sceneManager.trafficManager.detectPassEvents(
              localPos,
              telemetry.headingRad,
              fixedDt,
            );
            if (passEvents.length > 0) {
              const isCockpit = this.cameraManager.getMode() === 'cockpit';
              const wetness = this.weatherManager.getState().wetness;
              for (const ev of passEvents) {
                this.audio.playVehiclePass(ev, { isCockpit, wetness });
              }
            }
          }
        }

        // 4. Atomic origin rebase keeps Rapier, meshes, camera & interpolation near (0,0,0) forever.
        const shift = this.sceneManager.worldStreamer.rebaser.checkAndComputeShift(localPos);
        if (shift) {
          this.physicsWorld.translateChassisBy(shift);
          this.sceneManager.applyRebaseShift(shift);
          this.ghostFigure.shiftBy(shift);
          if (this.prevTelemetry) {
            this.prevTelemetry.position.x += shift.x;
            this.prevTelemetry.position.y += shift.y;
            this.prevTelemetry.position.z += shift.z;
          }
          if (this.currTelemetry) {
            this.currTelemetry.position.x += shift.x;
            this.currTelemetry.position.y += shift.y;
            this.currTelemetry.position.z += shift.z;
          }
          this.cameraManager.shiftBy(shift);
        }

        this.updatePhysicsDiagnostics(this.currTelemetry);
        this.updateWorldDiagnostics();

        // Persist valid forward distance & buffered metrics in ~10 m increments (wrong-way/reverse excluded from records).
        if (
          this.started &&
          (this.validRunMeters - this.lastRecordedRunMeters >= 10 ||
            this.pendingReverseMeters >= 5)
        ) {
          this.flushDistanceRecord();
        }

        // Detect sudden impact deceleration (barrier/tree/traffic hit) for subtle thump audio & guardrail metrics.
        const speedDrop = this.prevSpeedMs - this.currTelemetry.speedMs;
        if (!encounterLocked && speedDrop > 2.6 && this.currTelemetry.brakeApplied < 0.5) {
          this.audio.playImpact(Math.min(1, speedDrop / 9));
        }
        if (
          this.started &&
          !encounterLocked &&
          !trafficImpacted &&
          this.recentCarCrashTimerS <= 0 &&
          this.railCrashCooldownS <= 0 &&
          speedDrop > 1.8 &&
          this.currTelemetry.brakeApplied < 0.5 &&
          nearestRoadFrame
        ) {
          const rf = nearestRoadFrame.frame;
          const roadLocal = this.sceneManager.worldStreamer.rebaser.toLocal(rf.position);
          const lateralDist = Math.abs(
            (localPos.x - roadLocal.x) * rf.right.x + (localPos.z - roadLocal.z) * rf.right.z,
          );
          // Guardrail sits at HALF_ROAD (3.6 m) + 1.55 m = 5.15 m; car corner contacts around >= 3.75 m.
          if (lateralDist >= 3.75) {
            this.railCrashCooldownS = 0.9;
            this.uiCallbacks.onMetricsDelta?.({ railCrashes: 1 });
          }
        }
        this.prevSpeedMs = this.currTelemetry.speedMs;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.diagnostics.physics.status = 'error';
      this.diagnostics.physics.lastError = message;
    }
  }

  private updateWorldDiagnostics(): void {
    const p = this.diagnostics.physics;
    const w = this.weatherManager.getState();
    p.activeSegments = this.sceneManager.worldStreamer.activeSegmentCount;
    p.currentSegmentIndex = this.sceneManager.worldStreamer.segmentIndex;
    p.rebaseCount = this.sceneManager.worldStreamer.rebaser.count;
    p.trafficCount = this.sceneManager.trafficManager.count;
    p.weatherMode = w.mode;
    p.weatherType = w.type;
    p.rainfall = w.rainfall;
    p.wetness = w.wetness;
    p.vehicleVisualMode = this.sceneManager.vehicleVisuals.getVisualMode();
    p.audioStatus = this.audio.getSnapshot().status;
  }

  private updatePhysicsDiagnostics(telemetry: VehicleTelemetry): void {
    const p = this.diagnostics.physics;
    p.groundedWheels = telemetry.groundedWheelCount;
    p.speedKmh = telemetry.speedKmh;
    p.gear = telemetry.gear;
    p.rpm = telemetry.rpm;
    p.steerDeg = (telemetry.centerSteerAngleRad * 180) / Math.PI;
    p.headingDeg = (telemetry.headingRad * 180) / Math.PI;
    p.pitchDeg = (telemetry.pitchRad * 180) / Math.PI;
    p.rollDeg = (telemetry.rollRad * 180) / Math.PI;
    p.distanceMeters = this.started ? this.validRunMeters : telemetry.distanceMeters;
    p.boostCharge = telemetry.boostCharge;
    p.boostActive = telemetry.boostActive;
    p.posZ = telemetry.position.z;
    p.compressionMm[0] = telemetry.wheels[0].compression * 1000;
    p.compressionMm[1] = telemetry.wheels[1].compression * 1000;
    p.compressionMm[2] = telemetry.wheels[2].compression * 1000;
    p.compressionMm[3] = telemetry.wheels[3].compression * 1000;
  }

  private renderFrame(alpha: number, clampedDtSeconds: number, stepsExecuted: number): void {
    if (this.disposed || this.renderer.isContextLost) {
      return;
    }

    if (this.physicsWorld.isReady) {
      this.diagnostics.physics.stepsLastFrame = stepsExecuted;
    }

    this.cameraManager.updateAspect(this.renderer.getAspect());
    const dt = clampedDtSeconds || 1 / 60;
    const weather = this.weatherManager.update(dt);
    const telemetry = this.currTelemetry;
    if (telemetry) {
      this.sceneManager.syncVehicle(telemetry, performance.now(), this.prevTelemetry, alpha);
      this.sceneManager.vehicleVisuals.root.updateMatrixWorld(true);
      if (this.pendingCockpitVisualSwitch && this.cameraManager.getTransitionProgress() >= 0.65) {
        this.sceneManager.vehicleVisuals.setCameraMode('cockpit');
        this.pendingCockpitVisualSwitch = false;
      }
      this.cameraManager.update(
        dt,
        this.sceneManager.vehicleVisuals.cockpitAnchor,
        this.sceneManager.vehicleVisuals.root,
        telemetry,
      );
    } else if (this.cameraManager.getMode() === 'chase') {
      const p = this.sceneManager.vehicleVisuals.root.position;
      this.cameraManager.camera.position.set(p.x, p.y + 1.92, p.z + 5.65);
      this.cameraManager.camera.lookAt(p.x, p.y + 0.55, p.z - 12);
    } else {
      this.sceneManager.vehicleVisuals.cockpitAnchor.getWorldPosition(this.cameraManager.camera.position);
      this.sceneManager.vehicleVisuals.cockpitAnchor.getWorldQuaternion(this.cameraManager.camera.quaternion);
      this.cameraManager.camera.rotateX(-0.056);
    }
    const isCockpit = this.cameraManager.getMode() === 'cockpit';
    this.sceneManager.applyWeather(weather, dt, telemetry, isCockpit);
    this.ghostFigure.update(dt, this.ghostOpacity);
    const wiperState = this.sceneManager.windshieldEffects.getWiperState();
    this.audio.update({
      speedKmh: telemetry?.speedKmh ?? 0,
      rpm: telemetry?.rpm ?? 780,
      gear: telemetry?.gear ?? 1,
      throttle: telemetry?.throttleApplied ?? 0,
      brake: telemetry?.brakeApplied ?? 0,
      rainfall: weather.rainfall,
      wetness: weather.wetness,
      isCockpit,
      wiperActive: wiperState.active,
      wiperPhaseRad: wiperState.phaseRad,
      boostActive: telemetry?.boostActive ?? false,
      boostCharge: telemetry?.boostCharge ?? 1,
      encounterAudioLevel: this.encounterAudioLevel,
      encounterPhase: this.wrongWay.getPhase(),
      encounterStopped: this.wrongWay.getPhase() === 'encounter' && (telemetry?.speedMs ?? 0) < 1.2,
    });

    const nowMs = performance.now();
    if (this.renderer.threeRenderer) {
      this.sceneManager.updateShadowsIfNeeded(this.renderer.threeRenderer, nowMs);
    }

    if (isCockpit && this.sceneManager.vehicleVisuals.usesGlbInterior() && this.renderer.threeRenderer) {
      this.sceneManager.updateMirrors(this.renderer.threeRenderer, nowMs);
    }

    this.renderer.render(this.sceneManager.scene, this.cameraManager.camera);

    const threeRenderer = this.renderer.threeRenderer;
    if (threeRenderer) {
      const info = threeRenderer.info;
      this.diagnostics.gpu.drawCalls = info.render.calls;
      this.diagnostics.gpu.triangles = info.render.triangles;
      this.diagnostics.gpu.geometries = info.memory.geometries;
      this.diagnostics.gpu.textures = info.memory.textures;
      this.diagnostics.gpu.programs = info.programs?.length ?? 0;
      this.diagnostics.gpu.pixelRatio = threeRenderer.getPixelRatio();
    }

    this.diagnostics.recordFrameTiming(clampedDtSeconds * 1000);

    if (this.diagnostics.renderer.status === 'ready') {
      this.uiCallbacks.onRendererStatusChange('ready', null);
    }
  }

  private handleContextLost(): void {
    this.inputManager.clearAll();
    this.gameLoop.pause();
    this.diagnostics.resetFrameTiming();
    if (this.physicsWorld.isReady) {
      this.diagnostics.physics.status = 'paused';
    }
    this.uiCallbacks.onRendererStatusChange(
      'context_lost',
      'WebGL2 graphics context was interrupted. Attempting to restore automatically…',
    );
    this.clearRecoveryTimer();
    this.recoveryTimerId = window.setTimeout(() => {
      if (!this.disposed && this.renderer.isContextLost) {
        this.uiCallbacks.onContextRecoveryTimeout();
      }
    }, CONTEXT_RECOVERY_TIMEOUT_MS);
  }

  private handleContextRestored(): void {
    this.clearRecoveryTimer();
    this.sceneManager.handleContextRestored(this.renderer.threeRenderer ?? undefined);
    this.ghostFigure.handleContextRestored();
    this.gameLoop.resetClock();
    if (!this.userPaused && !document.hidden) {
      this.gameLoop.resume();
      if (this.physicsWorld.isReady) {
        this.diagnostics.physics.status = 'stepping';
      }
    }
    this.uiCallbacks.onRendererStatusChange('restored', null);
  }

  private spawnWrongWayEncounter(currentS: number, playerLocalPos: { x: number; y: number; z: number }): void {
    const spline = this.sceneManager.worldStreamer.spline;
    const rebaser = this.sceneManager.worldStreamer.rebaser;
    const sampleFrameAt = (s: number) => {
      const segIdx = Math.floor(s / spline.segmentLength);
      const frames = spline.sampleSegmentFrames(segIdx);
      const localFrac = Math.max(0, Math.min(1, (s - segIdx * spline.segmentLength) / spline.segmentLength));
      const idx = Math.round(localFrac * (frames.length - 1));
      return frames[idx]!;
    };

    const ghostS = currentS - this.wrongWay.config.ghostSpawnAheadM;
    const barrierS =
      currentS - (this.wrongWay.config.ghostSpawnAheadM - this.wrongWay.config.barrierBufferBeforeGhostM);
    const ghostFrame = sampleFrameAt(ghostS);
    const barrierFrame = sampleFrameAt(barrierS);
    const ghostLocal = rebaser.toLocal(ghostFrame.position);
    const barrierLocal = rebaser.toLocal(barrierFrame.position);

    // Clear nearby traffic & colliders so nothing interrupts the 10-second sequence.
    this.sceneManager.trafficManager.clearNear(playerLocalPos, 90);
    this.physicsWorld.syncTrafficColliders(this.sceneManager.trafficManager.getColliderTargets());

    // Place ghostly figure dead-center on the road facing the player, with invisible barrier right in front.
    this.ghostFigure.showAt(ghostLocal, { x: playerLocalPos.x, z: playerLocalPos.z });
    this.physicsWorld.setTemporaryBarrier(
      { x: barrierLocal.x, y: barrierLocal.y + 1.2, z: barrierLocal.z },
      barrierFrame.yaw,
      { x: 9.0, y: 2.2, z: 0.6 },
    );
    this.inputManager.clearAll();
  }

  /** Respawns cleanly at the starting point behind the pure-black cut without aborting the blackout fade-in. */
  private resetVehicleBehindBlackout(): void {
    if (!this.physicsWorld.isReady) {
      return;
    }
    this.flushDistanceRecord();
    this.lastRecordedRunMeters = 0;
    this.validRunMeters = 0;
    this.lastTelemetryMeters = 0;
    this.ghostOpacity = 0;
    this.encounterFogFactor = 0;
    this.encounterAudioLevel = 0;
    this.pendingCockpitVisualSwitch = false;
    this.cameraManager.cancelEncounterTransition();
    this.sceneManager.setEncounterFogFactor(0);
    this.ghostFigure.hide();
    this.physicsWorld.clearTemporaryBarrier();
    this.audio.resetGhostAudio();
    if (this.preEncounterCameraMode !== null) {
      const restoreMode = this.preEncounterCameraMode;
      this.preEncounterCameraMode = null;
      this.cameraManager.setMode(restoreMode);
      this.sceneManager.vehicleVisuals.setCameraMode(restoreMode);
      this.uiCallbacks.onCameraModeChange(restoreMode);
    }
    this.uiCallbacks.onRunReset();
    this.inputManager.clearAll();
    const spawn = this.sceneManager.worldStreamer.reset();
    this.sceneManager.trafficManager.reset();
    this.physicsWorld.clearTrafficColliders();
    this.physicsWorld.resetVehicleTo(spawn);
    this.vehicleDynamics.reset();
    this.cameraManager.reset();
    this.gameLoop.resetClock();
    this.prevSpeedMs = 0;

    const zeroInput = { throttle: 0, brake: 0, steering: 0, handbrake: 0 };
    const snap = this.vehicleDynamics.update(this.gameLoop.fixedDt, zeroInput, this.physicsWorld);
    this.prevTelemetry = snap;
    this.currTelemetry = snap;
    if (snap) {
      this.updatePhysicsDiagnostics(snap);
      this.sceneManager.syncVehicle(snap, performance.now(), snap, 1);
    }
    this.updateWorldDiagnostics();
  }

  private clearWrongWaySequence(): void {
    this.wrongWay.reset();
    this.ghostOpacity = 0;
    this.encounterFogFactor = 0;
    this.encounterAudioLevel = 0;
    this.pendingCockpitVisualSwitch = false;
    this.cameraManager.cancelEncounterTransition();
    this.sceneManager.setEncounterFogFactor(0);
    this.ghostFigure.hide();
    this.physicsWorld.clearTemporaryBarrier();
    this.audio.resetGhostAudio();
    if (this.preEncounterCameraMode !== null) {
      const restoreMode = this.preEncounterCameraMode;
      this.preEncounterCameraMode = null;
      this.cameraManager.setMode(restoreMode);
      this.sceneManager.vehicleVisuals.setCameraMode(restoreMode);
      this.uiCallbacks.onCameraModeChange(restoreMode);
    }
    this.uiCallbacks.onWrongWayUiChange(false, null, 0);
  }

  private flushDistanceRecord(): void {
    if (!this.started) {
      return;
    }
    const next = this.validRunMeters;
    if (next > this.lastRecordedRunMeters) {
      this.uiCallbacks.onDistanceProgress(this.lastRecordedRunMeters, next);
      this.lastRecordedRunMeters = next;
    }

    const rev = this.pendingReverseMeters;
    const mapDist = this.pendingMapMeters;
    const topCand =
      this.sessionTopSpeedKmh > this.lastFlushedTopSpeedKmh ? this.sessionTopSpeedKmh : 0;
    if (rev > 0 || mapDist > 0 || topCand > 0) {
      this.pendingReverseMeters = 0;
      this.pendingMapMeters = 0;
      if (topCand > 0) {
        this.lastFlushedTopSpeedKmh = topCand;
      }
      this.uiCallbacks.onMetricsDelta?.({
        reverseDistanceMeters: rev > 0 ? rev : undefined,
        mapId: mapDist > 0 ? this.sceneManager.getScenery() : undefined,
        mapDistanceMeters: mapDist > 0 ? mapDist : undefined,
        topSpeedKmh: topCand > 0 ? topCand : undefined,
      });
    }
  }

  private readonly handleBeforeUnload = (): void => {
    this.flushDistanceRecord();
  };

  private readonly handleFirstUserGesture = (): void => {
    if (this.started) {
      this.audio.unlock();
    }
  };

  private readonly handleGlobalAudioKey = (event: KeyboardEvent): void => {
    if (!this.started) {
      return;
    }
    this.audio.unlock();
    if (event.code === 'KeyM' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
      this.audio.toggleMute();
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) {
      return;
    }
    if (document.hidden) {
      this.flushDistanceRecord();
      this.inputManager.clearAll();
      this.gameLoop.pause();
      this.audio.suspendForPause();
      if (this.physicsWorld.isReady) {
        this.diagnostics.physics.status = 'paused';
      }
    } else if (!this.renderer.isContextLost && !this.userPaused) {
      this.gameLoop.resume();
      if (this.started) {
        this.audio.resumeFromPause();
      }
      if (this.physicsWorld.isReady) {
        this.diagnostics.physics.status = 'stepping';
      }
    }
  };

  private tryLockLandscape(): void {
    if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) {
      return;
    }
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
      | undefined;
    if (orientation?.lock) {
      void orientation.lock('landscape').catch(() => {
        // Browsers like iOS Safari reject orientation.lock outside fullscreen/PWA mode.
        // OrientationOverlay handles portrait guidance gracefully as a fallback.
      });
    }
  }

  private clearRecoveryTimer(): void {
    if (this.recoveryTimerId !== null) {
      window.clearTimeout(this.recoveryTimerId);
      this.recoveryTimerId = null;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.flushDistanceRecord();
    this.disposed = true;
    this.clearRecoveryTimer();
    if (this.loadingFallbackTimerId !== null) {
      window.clearTimeout(this.loadingFallbackTimerId);
      this.loadingFallbackTimerId = null;
    }
    this.inputManager.detach();
    window.removeEventListener('pointerdown', this.handleFirstUserGesture);
    window.removeEventListener('keydown', this.handleGlobalAudioKey);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.gameLoop.stop();
    if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
      delete (window as unknown as Record<string, unknown>).__endlessNightDriveE2E;
    }
    this.ghostFigure.dispose();
    this.audio.dispose();
    this.sceneManager.dispose();
    this.renderer.dispose();
    this.physicsWorld.dispose();
  }
}
