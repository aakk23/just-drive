import { AudioManager } from '../audio/AudioManager.ts';
import type { AudioLayer, AudioSnapshot } from '../audio/types.ts';
import { InputManager } from '../controls/InputManager.ts';
import type { TouchControlAction } from '../controls/TouchController.ts';
import { DiagnosticsCollector } from '../diagnostics/diagnostics.ts';
import type { DiagnosticsSnapshot, RendererStatus } from '../diagnostics/types.ts';
import { PhysicsWorld } from '../physics/PhysicsWorld.ts';
import { DEFAULT_VEHICLE_CONFIG } from '../vehicle/VehicleConfig.ts';
import { VehicleDynamics, type VehicleTelemetry } from '../vehicle/VehicleDynamics.ts';
import { WeatherManager, type WeatherMode } from '../weather/WeatherManager.ts';
import { DEFAULT_WORLD_SEED, SCENERY_OPTIONS, type SceneryId } from '../world/types.ts';
import {
  GRAPHICS_PRESETS,
  getNextGraphicsPreset,
  loadUserSettings,
  type GraphicsPresetId,
} from '../state/graphicsSettings.ts';
import { CameraManager, type CameraMode } from './CameraManager.ts';
import { GameLoop } from './GameLoop.ts';
import { Renderer } from './Renderer.ts';
import { SceneManager } from './SceneManager.ts';

export interface EngineUiCallbacks {
  onRendererStatusChange: (status: RendererStatus, message: string | null) => void;
  onContextRecoveryTimeout: () => void;
  onStartedChange: (started: boolean) => void;
  onDriveStarted: () => void;
  onDistanceProgress: (prevRunMeters: number, nextRunMeters: number) => void;
  onRunReset: () => void;
  onPausedChange: (paused: boolean) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onHeadlightsChange: (on: boolean) => void;
  onWeatherModeChange: (mode: WeatherMode) => void;
  onSceneryChange: (scenery: SceneryId) => void;
  onGraphicsPresetChange: (preset: GraphicsPresetId) => void;
  onTiltChange: (enabled: boolean, message: string | null) => void;
}

const CONTEXT_RECOVERY_TIMEOUT_MS = 6000;

export class GameEngine {
  readonly diagnostics = new DiagnosticsCollector();
  readonly audio = new AudioManager();
  private readonly renderer: Renderer;
  private readonly sceneManager: SceneManager;
  private readonly cameraManager: CameraManager;
  private readonly physicsWorld = new PhysicsWorld();
  private readonly vehicleDynamics = new VehicleDynamics(DEFAULT_VEHICLE_CONFIG);
  private readonly weatherManager = new WeatherManager();
  private prevTelemetry: VehicleTelemetry | null = null;
  private currTelemetry: VehicleTelemetry | null = null;
  private readonly inputManager: InputManager;
  private readonly gameLoop: GameLoop;
  private readonly uiCallbacks: EngineUiCallbacks;
  private recoveryTimerId: number | null = null;
  private started = false;
  private userPaused = false;
  private prevSpeedMs = 0;
  private lastRecordedRunMeters = 0;
  private graphicsPreset: GraphicsPresetId;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, uiCallbacks: EngineUiCallbacks) {
    this.uiCallbacks = uiCallbacks;
    const initialSettings = loadUserSettings();
    this.graphicsPreset = initialSettings.graphicsPreset;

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
    void this.initPhysics();

    const rendererOk = this.renderer.init();
    if (rendererOk && this.renderer.threeRenderer) {
      this.applyGraphicsPreset(this.graphicsPreset, false);
      this.sceneManager.attachRenderer(this.renderer.threeRenderer);
      void this.sceneManager.vehicleVisuals.tryLoadGlbSedan().then((loaded) => {
        if (!this.disposed && loaded) {
          this.sceneManager.vehicleVisuals.setCameraMode(this.cameraManager.getMode());
        }
        if (!this.disposed) {
          this.diagnostics.physics.vehicleVisualMode =
            this.sceneManager.vehicleVisuals.getVisualMode();
        }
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

    this.updateWorldDiagnostics();

    if (rendererOk) {
      window.addEventListener('pointerdown', this.handleFirstUserGesture, { passive: true });
      window.addEventListener('keydown', this.handleGlobalAudioKey);
      window.addEventListener('beforeunload', this.handleBeforeUnload);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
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

  setTouchSteering(value: number | null): void {
    this.inputManager.touch.setSteering(value);
  }

  clearTouchControls(): void {
    this.inputManager.touch.clear();
  }

  setCameraMode(mode: CameraMode): void {
    if (this.cameraManager.getMode() === mode) {
      return;
    }
    this.cameraManager.setMode(mode);
    this.sceneManager.vehicleVisuals.setCameraMode(mode);
    this.audio.playUiClick();
    this.uiCallbacks.onCameraModeChange(mode);
  }

  toggleCamera(): void {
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
    this.renderer.setQualitySettings(preset.maxPixelRatio, preset.shadowsEnabled);
    this.sceneManager.applyGraphicsPreset(preset, this.renderer.threeRenderer ?? undefined);
    if (playClick) {
      this.audio.playUiClick();
    }
    this.uiCallbacks.onGraphicsPresetChange(presetId);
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
    this.lastRecordedRunMeters = 0;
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
      const input = this.started
        ? this.inputManager.read()
        : { throttle: 0, brake: 0, steering: 0, handbrake: 1 };
      const telemetry = this.vehicleDynamics.update(fixedDt, input, this.physicsWorld);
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

        // 2. Advance rare spline-following traffic and drive its dynamic 1,380 kg Rapier bodies.
        this.sceneManager.trafficManager.update(
          fixedDt,
          this.sceneManager.worldStreamer.segmentIndex,
          localPos,
        );
        const trafficStates = this.physicsWorld.syncTrafficColliders(
          this.sceneManager.trafficManager.getColliderTargets(),
        );
        const trafficImpacted = this.sceneManager.trafficManager.applyPhysicsStates(
          trafficStates,
          fixedDt,
        );
        if (trafficImpacted) {
          this.audio.playImpact(0.75);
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

        // 2. Atomic origin rebase keeps Rapier, meshes, camera & interpolation near (0,0,0) forever.
        const shift = this.sceneManager.worldStreamer.rebaser.checkAndComputeShift(localPos);
        if (shift) {
          this.physicsWorld.translateChassisBy(shift);
          this.sceneManager.applyRebaseShift(shift);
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

        // Persist distance progress in ~10 m increments while driving (flushed on pause/reset/unload).
        if (this.started && this.currTelemetry.distanceMeters - this.lastRecordedRunMeters >= 10) {
          this.flushDistanceRecord();
        }

        // Detect sudden impact deceleration (barrier/tree/traffic hit) for subtle thump audio.
        const speedDrop = this.prevSpeedMs - this.currTelemetry.speedMs;
        if (speedDrop > 2.6 && this.currTelemetry.brakeApplied < 0.5) {
          this.audio.playImpact(Math.min(1, speedDrop / 9));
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
    p.distanceMeters = telemetry.distanceMeters;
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
    });

    if (isCockpit && this.sceneManager.vehicleVisuals.usesGlbInterior() && this.renderer.threeRenderer) {
      this.sceneManager.updateMirrors(this.renderer.threeRenderer);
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
    this.gameLoop.resetClock();
    if (!this.userPaused && !document.hidden) {
      this.gameLoop.resume();
      if (this.physicsWorld.isReady) {
        this.diagnostics.physics.status = 'stepping';
      }
    }
    this.uiCallbacks.onRendererStatusChange('restored', null);
  }

  private flushDistanceRecord(): void {
    if (!this.started || !this.currTelemetry) {
      return;
    }
    const next = this.currTelemetry.distanceMeters;
    if (next > this.lastRecordedRunMeters) {
      this.uiCallbacks.onDistanceProgress(this.lastRecordedRunMeters, next);
      this.lastRecordedRunMeters = next;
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
    this.inputManager.detach();
    window.removeEventListener('pointerdown', this.handleFirstUserGesture);
    window.removeEventListener('keydown', this.handleGlobalAudioKey);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.gameLoop.stop();
    this.audio.dispose();
    this.sceneManager.dispose();
    this.renderer.dispose();
    this.physicsWorld.dispose();
  }
}
