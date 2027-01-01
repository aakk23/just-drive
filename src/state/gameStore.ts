import { create } from 'zustand';
import type { RendererStatus } from '../diagnostics/types.ts';
import type { CameraMode } from '../engine/CameraManager.ts';
import type { PlayerCarColorId } from '../vehicle/vehicleColors.ts';
import type { WeatherMode } from '../weather/WeatherManager.ts';
import type { SceneryId } from '../world/types.ts';
import {
  loadUserSettings,
  saveUserSettings,
  type FpsLimitId,
  type GraphicsPresetId,
  type TouchSteeringStyle,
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
import type { UnlockedAchievementRecord } from '../progress/achievementCatalog.ts';
import {
  buildEvaluationInput,
  evaluateAchievements,
  mergeUnlockedAchievements,
} from '../progress/achievements.ts';
import {
  isEmblemUnlocked,
  isTitleUnlocked,
  loadEquippedCosmetics,
  resolveSafeEmblemId,
  resolveSafePaintColor,
  resolveSafeTitleId,
  saveEquippedCosmetics,
  type DriverTitleId,
  type EquippedCosmetics,
  type ProfileEmblemId,
} from '../progress/cosmeticRewards.ts';

export interface AchievementToastItem {
  id: string;
  achievementId: string;
  isHidden: boolean;
}

export type HubTabId = 'overview' | 'awards' | 'leaderboard' | 'account';

interface GameUiState {
  rendererStatus: RendererStatus;
  statusMessage: string | null;
  contextRecoveryTimedOut: boolean;
  loadingProgress: number;
  assetsReady: boolean;
  diagnosticsOpen: boolean;
  graphicsOpen: boolean;
  statsOpen: boolean;
  statsTab: HubTabId;
  started: boolean;
  paused: boolean;
  cameraMode: CameraMode;
  headlightsOn: boolean;
  weatherMode: WeatherMode;
  scenery: SceneryId;
  graphicsPreset: GraphicsPresetId;
  fpsLimit: FpsLimitId;
  trafficDensity: TrafficDensityId;
  playerCarColor: PlayerCarColorId;
  touchSteeringStyle: TouchSteeringStyle;
  tiltSteeringEnabled: boolean;
  tiltMessage: string | null;
  records: DriveRecords;
  metrics: PlayerMetrics;
  nickname: string | null;
  anonTag: string | null;
  showOnLeaderboard: boolean;
  unlockedAchievements: UnlockedAchievementRecord[];
  equippedCosmetics: EquippedCosmetics;
  toastQueue: AchievementToastItem[];
  unreadAwardsCount: number;
  currentRunMeters: number;
  newBestReached: boolean;
  wrongWayVisible: boolean;
  sinisterMessage: string | null;
  blackoutOpacity: number;
  setRendererState: (status: RendererStatus, message: string | null) => void;
  setContextRecoveryTimedOut: (timedOut: boolean) => void;
  setLoadingProgress: (progress: number, ready: boolean) => void;
  toggleDiagnostics: () => void;
  setGraphicsOpen: (open: boolean) => void;
  toggleStatsMenu: () => void;
  setStatsOpen: (open: boolean) => void;
  setStatsTab: (tab: HubTabId) => void;
  openStatsTab: (tab: HubTabId) => void;
  setStarted: (started: boolean) => void;
  setPaused: (paused: boolean) => void;
  setCameraMode: (mode: CameraMode) => void;
  setHeadlightsOn: (on: boolean) => void;
  setWeatherMode: (mode: WeatherMode) => void;
  setScenery: (scenery: SceneryId) => void;
  setGraphicsPreset: (preset: GraphicsPresetId) => void;
  setFpsLimit: (fpsLimit: FpsLimitId) => void;
  setTrafficDensity: (density: TrafficDensityId) => void;
  setPlayerCarColor: (color: PlayerCarColorId) => void;
  setTouchSteeringStyle: (style: TouchSteeringStyle) => void;
  setTiltState: (enabled: boolean, message: string | null) => void;
  incrementDriveCount: () => void;
  recordDistanceProgress: (prevRunMeters: number, nextRunMeters: number) => void;
  replaceRecords: (records: DriveRecords) => void;
  recordMetricsDelta: (delta: MetricsDelta) => void;
  replaceMetrics: (metrics: PlayerMetrics) => void;
  setNickname: (nickname: string | null) => void;
  setProfileMeta: (patch: { anonTag?: string | null; showOnLeaderboard?: boolean }) => void;
  hydrateLocalAchievements: (records: readonly UnlockedAchievementRecord[], isSignedIn: boolean) => void;
  mergeRemoteAchievements: (remote: readonly UnlockedAchievementRecord[]) => void;
  evaluateLocalAchievements: (opts?: { silent?: boolean; isSignedIn?: boolean }) => void;
  shiftAchievementToast: () => void;
  clearUnreadAwards: () => void;
  setEquippedTitle: (titleId: DriverTitleId) => void;
  setEquippedEmblem: (emblemId: ProfileEmblemId) => void;
  resetAchievementsAndCosmetics: () => void;
  resetCurrentRunMeters: () => void;
  clearNewBestFlag: () => void;
  setWrongWayUi: (visible: boolean, sinisterMessage: string | null, blackoutOpacity?: number) => void;
}

const initialSettings = loadUserSettings();

export const useGameStore = create<GameUiState>((set) => ({
  rendererStatus: 'pending',
  statusMessage: null,
  contextRecoveryTimedOut: false,
  loadingProgress: 15,
  assetsReady: false,
  diagnosticsOpen: false, // Closed by default so the cockpit highway view stays minimal & cinematic
  graphicsOpen: false,
  statsOpen: false,
  statsTab: 'overview',
  started: false,
  paused: false,
  cameraMode: 'chase',
  headlightsOn: true,
  weatherMode: 'dynamic',
  scenery: initialSettings.scenery,
  graphicsPreset: initialSettings.graphicsPreset,
  fpsLimit: initialSettings.fpsLimit,
  trafficDensity: initialSettings.trafficDensity,
  playerCarColor: initialSettings.playerCarColor,
  touchSteeringStyle: initialSettings.touchSteeringStyle,
  tiltSteeringEnabled: false, // Must be explicitly re-enabled after permission check on iOS
  tiltMessage: null,
  records: loadDriveRecords(),
  metrics: loadPlayerMetrics(),
  nickname: loadLocalNickname(),
  anonTag: null,
  showOnLeaderboard: true,
  unlockedAchievements: [],
  equippedCosmetics: loadEquippedCosmetics(),
  toastQueue: [],
  unreadAwardsCount: 0,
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
  setLoadingProgress: (loadingProgress, assetsReady) =>
    set((state) => {
      const clamped = Math.max(state.loadingProgress, Math.min(100, Math.round(loadingProgress)));
      if (state.loadingProgress === clamped && state.assetsReady === assetsReady) {
        return state;
      }
      return {
        loadingProgress: assetsReady ? 100 : clamped,
        assetsReady: state.assetsReady || assetsReady,
      };
    }),
  toggleDiagnostics: () => set((state) => ({ diagnosticsOpen: !state.diagnosticsOpen })),
  setGraphicsOpen: (graphicsOpen) => set({ graphicsOpen }),
  toggleStatsMenu: () => set((state) => ({ statsOpen: !state.statsOpen })),
  setStatsOpen: (statsOpen) => set({ statsOpen }),
  setStatsTab: (statsTab) => set({ statsTab }),
  openStatsTab: (statsTab) => set({ statsOpen: true, statsTab }),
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
        fpsLimit: state.fpsLimit,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
        touchSteeringStyle: state.touchSteeringStyle,
      });
      void progressService.recordSettingPatch({ preferredMap: scenery });
      return { scenery };
    }),
  setGraphicsPreset: (graphicsPreset) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset,
        fpsLimit: state.fpsLimit,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
        touchSteeringStyle: state.touchSteeringStyle,
      });
      void progressService.recordSettingPatch({ settings: { graphicsPreset } });
      return { graphicsPreset };
    }),
  setFpsLimit: (fpsLimit) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        fpsLimit,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
        touchSteeringStyle: state.touchSteeringStyle,
      });
      return { fpsLimit };
    }),
  setTrafficDensity: (trafficDensity) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        fpsLimit: state.fpsLimit,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity,
        playerCarColor: state.playerCarColor,
        touchSteeringStyle: state.touchSteeringStyle,
      });
      void progressService.recordSettingPatch({ settings: { trafficDensity } });
      return { trafficDensity };
    }),
  setPlayerCarColor: (playerCarColor) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        fpsLimit: state.fpsLimit,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor,
        touchSteeringStyle: state.touchSteeringStyle,
      });
      void progressService.recordSettingPatch({ selectedVehicleColor: playerCarColor });
      return { playerCarColor };
    }),
  setTouchSteeringStyle: (touchSteeringStyle) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        fpsLimit: state.fpsLimit,
        tiltSteeringEnabled: state.tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
        touchSteeringStyle,
      });
      return { touchSteeringStyle };
    }),
  setTiltState: (tiltSteeringEnabled, tiltMessage) =>
    set((state) => {
      saveUserSettings({
        graphicsPreset: state.graphicsPreset,
        fpsLimit: state.fpsLimit,
        tiltSteeringEnabled,
        scenery: state.scenery,
        trafficDensity: state.trafficDensity,
        playerCarColor: state.playerCarColor,
        touchSteeringStyle: state.touchSteeringStyle,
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
      queueMicrotask(() => useGameStore.getState().evaluateLocalAchievements());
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
    queueMicrotask(() => useGameStore.getState().evaluateLocalAchievements({ silent: true }));
  },
  recordMetricsDelta: (delta) =>
    set((state) => {
      const { next, changed } = applyMetricsDelta(state.metrics, delta);
      if (!changed) return state;
      savePlayerMetrics(next);
      queueMicrotask(() => useGameStore.getState().evaluateLocalAchievements());
      return { metrics: next };
    }),
  replaceMetrics: (metrics) => {
    savePlayerMetrics(metrics);
    set({ metrics });
    queueMicrotask(() => useGameStore.getState().evaluateLocalAchievements({ silent: true }));
  },
  setNickname: (nickname) => {
    saveLocalNickname(nickname);
    set({ nickname });
  },
  setProfileMeta: (patch) =>
    set((state) => ({
      anonTag: patch.anonTag !== undefined ? patch.anonTag : state.anonTag,
      showOnLeaderboard:
        patch.showOnLeaderboard !== undefined
          ? patch.showOnLeaderboard
          : state.showOnLeaderboard,
    })),
  hydrateLocalAchievements: (localRecords, isSignedIn) =>
    set((state) => {
      const merged = mergeUnlockedAchievements(state.unlockedAchievements, localRecords);
      const map = new Map(merged.map((r) => [r.achievementId, r]));
      const input = buildEvaluationInput(state.records, state.metrics, progressService.getSessions());
      const backfill = evaluateAchievements(input, map, isSignedIn);
      if (backfill.length > 0) {
        void progressService.repo.saveUnlockedAchievements(backfill);
      }
      const nextList = backfill.length > 0 ? mergeUnlockedAchievements(merged, backfill) : merged;
      const unlockedIds = new Set(nextList.map((r) => r.achievementId));
      const safeCosmetics: EquippedCosmetics = {
        titleId: resolveSafeTitleId(state.equippedCosmetics.titleId, unlockedIds),
        emblemId: resolveSafeEmblemId(state.equippedCosmetics.emblemId, unlockedIds),
      };
      const safeColor = resolveSafePaintColor(state.playerCarColor, unlockedIds);
      if (
        safeCosmetics.titleId !== state.equippedCosmetics.titleId ||
        safeCosmetics.emblemId !== state.equippedCosmetics.emblemId
      ) {
        saveEquippedCosmetics(safeCosmetics);
      }
      return {
        unlockedAchievements: nextList,
        equippedCosmetics: safeCosmetics,
        playerCarColor: safeColor,
      };
    }),
  mergeRemoteAchievements: (remote) =>
    set((state) => {
      const merged = mergeUnlockedAchievements(state.unlockedAchievements, remote);
      void progressService.repo.saveUnlockedAchievements(merged);
      const unlockedIds = new Set(merged.map((r) => r.achievementId));
      const safeCosmetics: EquippedCosmetics = {
        titleId: resolveSafeTitleId(state.equippedCosmetics.titleId, unlockedIds),
        emblemId: resolveSafeEmblemId(state.equippedCosmetics.emblemId, unlockedIds),
      };
      if (
        safeCosmetics.titleId !== state.equippedCosmetics.titleId ||
        safeCosmetics.emblemId !== state.equippedCosmetics.emblemId
      ) {
        saveEquippedCosmetics(safeCosmetics);
      }
      return {
        unlockedAchievements: merged,
        equippedCosmetics: safeCosmetics,
        playerCarColor: resolveSafePaintColor(state.playerCarColor, unlockedIds),
      };
    }),
  evaluateLocalAchievements: (opts) =>
    set((state) => {
      const silent = opts?.silent ?? false;
      const isSignedIn = opts?.isSignedIn ?? Boolean(progressService.getAuthenticatedUserId());
      const map = new Map(state.unlockedAchievements.map((r) => [r.achievementId, r]));
      const input = buildEvaluationInput(state.records, state.metrics, progressService.getSessions());
      const newly = evaluateAchievements(input, map, isSignedIn);
      if (newly.length === 0) {
        return state;
      }
      void progressService.repo.saveUnlockedAchievements(newly);
      const nextList = mergeUnlockedAchievements(state.unlockedAchievements, newly);
      const newToasts: AchievementToastItem[] = silent
        ? []
        : newly.map((r) => ({
            id: `${r.achievementId}:${r.unlockedAt}`,
            achievementId: r.achievementId,
            isHidden: r.isHidden,
          }));
      return {
        unlockedAchievements: nextList,
        toastQueue: [...state.toastQueue, ...newToasts],
        unreadAwardsCount: silent ? state.unreadAwardsCount : state.unreadAwardsCount + newly.length,
      };
    }),
  shiftAchievementToast: () =>
    set((state) => ({
      toastQueue: state.toastQueue.slice(1),
    })),
  clearUnreadAwards: () =>
    set((state) => (state.unreadAwardsCount === 0 ? state : { unreadAwardsCount: 0 })),
  setEquippedTitle: (titleId) =>
    set((state) => {
      const unlockedIds = new Set(state.unlockedAchievements.map((r) => r.achievementId));
      if (!isTitleUnlocked(titleId, unlockedIds)) {
        return state;
      }
      const next: EquippedCosmetics = { ...state.equippedCosmetics, titleId };
      saveEquippedCosmetics(next);
      return { equippedCosmetics: next };
    }),
  setEquippedEmblem: (emblemId) =>
    set((state) => {
      const unlockedIds = new Set(state.unlockedAchievements.map((r) => r.achievementId));
      if (!isEmblemUnlocked(emblemId, unlockedIds)) {
        return state;
      }
      const next: EquippedCosmetics = { ...state.equippedCosmetics, emblemId };
      saveEquippedCosmetics(next);
      return { equippedCosmetics: next };
    }),
  resetAchievementsAndCosmetics: () => {
    const defaults: EquippedCosmetics = { titleId: 'none', emblemId: 'standard' };
    saveEquippedCosmetics(defaults);
    set({
      unlockedAchievements: [],
      equippedCosmetics: defaults,
      toastQueue: [],
      unreadAwardsCount: 0,
    });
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
