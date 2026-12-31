import { create } from 'zustand';
import type { RendererStatus } from '../diagnostics/types.ts';
import type { CameraMode } from '../engine/CameraManager.ts';
import type { PlayerCarColorId } from '../vehicle/vehicleColors.ts';
import type { WeatherMode } from '../weather/WeatherManager.ts';
import type { SceneryId } from '../world/types.ts';
import {
  loadUserSettings,
  saveUserSettings,
  type GraphicsPresetId,
  type TrafficDensityId,
} from './graphicsSettings.ts';
import {
  applyRunProgress,
  loadDriveRecords,
  saveDriveRecords,
  type DriveRecords,
} from './driveRecords.ts';
import { progressService } from '../progress/progressService.ts';
import {
  applyMetricsDelta,
  loadPlayerMetrics,
  savePlayerMetrics,
  type MetricsDelta,
  type PlayerMetrics,
} from '../progress/playerMetrics.ts';
import {
  loadLocalNickname,
  saveLocalNickname,
} from '../progress/nickname.ts';

interface GameUiState {
  rendererStatus: RendererStatus;
  statusMessage: string | null;
  contextRecoveryTimedOut: boolean;
  diagnosticsOpen: boolean;
  audioOpen: boolean;
  statsOpen: boolean;
  started: boolean;
  paused: boolean;
  cameraMode: CameraMode;
  headlightsOn: boolean;
  weatherMode: WeatherMode;
  scenery: SceneryId;
  graphicsPreset: GraphicsPresetId;
  trafficDensity: TrafficDensityId;
  playerCarColor: PlayerCarColorId;
  tiltSteeringEnabled: boolean;
  tiltMessage: string | null;
  records: DriveRecords;
  metrics: PlayerMetrics;
  nickname: string | null;
  currentRunMeters: number;
  newBestReached: boolean;
  wrongWayVisible: boolean;
  sinisterMessage: string | null;
  blackoutOpacity: number;
  setRendererState: (status: RendererStatus, message: string | null) => void;
  setContextRecoveryTimedOut: (timedOut: boolean) => void;
  toggleDiagnostics: () => void;
  toggleAudioPanel: () => void;
  toggleStatsMenu: () => void;
  setStatsOpen: (open: boolean) => void;
  setStarted: (started: boolean) => void;
  setPaused: (paused: boolean) => void;
  setCameraMode: (mode: CameraMode) => void;
  setHeadlightsOn: (on: boolean) => void;
  setWeatherMode: (mode: WeatherMode) => void;
  setScenery: (scenery: SceneryId) => void;
  setGraphicsPreset: (preset: GraphicsPresetId) => void;
  setTrafficDensity: (density: TrafficDensityId) => void;
  setPlayerCarColor: (color: PlayerCarColorId) => void;
  setTiltState: (enabled: boolean, message: string | null) => void;
  incrementDriveCount: () => void;
  recordDistanceProgress: (prevRunMeters: number, nextRunMeters: number) => void;
  replaceRecords: (records: DriveRecords) => void;
  recordMetricsDelta: (delta: MetricsDelta) => void;
  replaceMetrics: (metrics: PlayerMetrics) => void;
  setNickname: (nickname: string | null) => void;
  resetCurrentRunMeters: () => void;
  clearNewBestFlag: () => void;
  setWrongWayUi: (visible: boolean, sinisterMessage: string | null, blackoutOpacity?: number) => void;
}

const initialSettings = loadUserSettings();

export const useGameStore = create<GameUiState>((set) => ({
  rendererStatus: 'pending',
  statusMessage: null,
  contextRecoveryTimedOut: false,
  diagnosticsOpen: false, // Closed by default so the cockpit highway view stays minimal & cinematic
  audioOpen: false,
  statsOpen: false,
  started: false,
  paused: false,
  cameraMode: 'chase',
  headlightsOn: true,
  weatherMode: 'dynamic',
  scenery: initialSettings.scenery,
  graphicsPreset: initialSettings.graphicsPreset,
  trafficDensity: initialSettings.trafficDensity,
  playerCarColor: initialSettings.playerCarColor,
  tiltSteeringEnabled: false, // Must be explicitly re-enabled after permission check on iOS
  tiltMessage: null,
  records: loadDriveRecords(),
  metrics: loadPlayerMetrics(),
  nickname: loadLocalNickname(),
  currentRunMeters: 0,
  newBestReached: false,
  wrongWayVisible: false,
  sinisterMessage: null,
  blackoutOpacity: 0,
  setRendererState: (rendererStatus, statusMessage) =>
    set((state) => {
      if (state.rendererStatus === rendererStatus && state.statusMessage === statusMessage) {
        return state;
      }
      return {
        rendererStatus,
        statusMessage,
        contextRecoveryTimedOut:
          rendererStatus === 'context_lost' ? state.contextRecoveryTimedOut : false,
      };
    }),
  setContextRecoveryTimedOut: (contextRecoveryTimedOut) => set({ contextRecoveryTimedOut }),
  toggleDiagnostics: () => set((state) => ({ diagnosticsOpen: !state.diagnosticsOpen })),
  toggleAudioPanel: () => set((state) => ({ audioOpen: !state.audioOpen })),
  toggleStatsMenu: () => set((state) => ({ statsOpen: !state.statsOpen })),
  setStatsOpen: (statsOpen) => set({ statsOpen }),
  setStarted: (started) => {
    if (!started) {
      void progressService.completeActiveSession();
    }
    set({ started });
  },
  setPaused: (paused) => {
    if (paused) {
      void progressService.completeActiveSession();
    }
    set({ paused });
  },
  setCameraMode: (cameraMode) => {
    void progressService.recordSettingPatch({ cameraMode });
    set({ cameraMode });
  },
  setHeadlightsOn: (headlightsOn) => set({ headlightsOn }),
  setWeatherMode: (weatherMode) => set({ weatherMode }),
  setScenery: (scenery) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
      });
      void progressService.recordSettingPatch({ preferredMap: scenery });
      return { scenery };
    }),
  setGraphicsPreset: (graphicsPreset) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
      });
      void progressService.recordSettingPatch({ settings: { graphicsPreset } });
      return { graphicsPreset };
    }),
  setTrafficDensity: (trafficDensity) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity,
        playerCarColor: state.playerCarColor,
      });
      void progressService.recordSettingPatch({ settings: { trafficDensity } });
      return { trafficDensity };
    }),
  setPlayerCarColor: (playerCarColor) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor,
      });
      void progressService.recordSettingPatch({ selectedVehicleColor: playerCarColor });
      return { playerCarColor };
    }),
  setTiltState: (tiltSteeringEnabled, tiltMessage) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
      });
      void progressService.recordSettingPatch({ settings: { tiltSteeringEnabled } });
      return { tiltSteeringEnabled, tiltMessage };
    }),
  incrementDriveCount: () =>
    set((state) => {
      const next: DriveRecords = {
        ...state.records,
        totalDrives: state.records.totalDrives + 1,
      };
      saveDriveRecords(next);
      void progressService.startDriveSession(state.scenery);
      return { records: next, currentRunMeters: 0, newBestReached: false };
    }),
  recordDistanceProgress: (prevRunMeters, nextRunMeters) =>
    set((state) => {
      const result = applyRunProgress(state.records, prevRunMeters, nextRunMeters);
      void progressService.updateActiveSessionDistance(nextRunMeters);
      if (!result.changed) {
        return { currentRunMeters: Math.max(state.currentRunMeters, nextRunMeters) };
      }
      saveDriveRecords(result.records);
      return {
        records: result.records,
        currentRunMeters: Math.max(state.currentRunMeters, nextRunMeters),
        newBestReached:
          state.newBestReached || (result.newBest && state.records.bestRunMeters >= 100),
      };
    }),
  replaceRecords: (records) => {
    saveDriveRecords(records);
    set({ records });
  },
  recordMetricsDelta: (delta) =>
    set((state) => {
      const { next, changed } = applyMetricsDelta(state.metrics, delta);
      if (!changed) return state;
      savePlayerMetrics(next);
      return { metrics: next };
    }),
  replaceMetrics: (metrics) => {
    savePlayerMetrics(metrics);
    set({ metrics });
  },
  setNickname: (nickname) => {
    saveLocalNickname(nickname);
    set({ nickname });
  },
  resetCurrentRunMeters: () => {
    void progressService.completeActiveSession();
    set({ currentRunMeters: 0, newBestReached: false });
  },
  clearNewBestFlag: () => set({ newBestReached: false }),
  setWrongWayUi: (wrongWayVisible, sinisterMessage, blackoutOpacity = 0) =>
    set((state) => {
      if (
        state.wrongWayVisible === wrongWayVisible &&
        state.sinisterMessage === sinisterMessage &&
        Math.abs(state.blackoutOpacity - blackoutOpacity) < 0.005
      ) {
        return state;
      }
      return { wrongWayVisible, sinisterMessage, blackoutOpacity };
    }),
}));
