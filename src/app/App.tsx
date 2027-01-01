import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from '../auth/AuthProvider.tsx';
import { GameEngine } from '../engine/GameEngine.ts';
import {
  enterImmersiveMode,
  exitNativeApp,
  isNativeAndroid,
  registerNativeLifecycleListeners,
} from '../platform/nativeBridge.ts';
import { useGameStore } from '../state/gameStore.ts';
import { useAndroidUpdaterStore } from '../updater/apkUpdateService.ts';
import { AchievementToast } from '../ui/AchievementToast.tsx';
import { ContextFallback } from '../ui/ContextFallback.tsx';
import { HUD } from '../ui/HUD.tsx';
import { LoadingScreen } from '../ui/LoadingScreen.tsx';
import { OrientationOverlay } from '../ui/OrientationOverlay.tsx';
import { StartMenu } from '../ui/StartMenu.tsx';
import { TouchControls } from '../ui/TouchControls.tsx';

// Lazy-load secondary overlays & auth/hub dialogs so first paint stays minimal.
const PauseMenu = lazy(() =>
  import('../ui/PauseMenu.tsx').then((m) => ({ default: m.PauseMenu })),
);
const GraphicsSettingsDialog = lazy(() =>
  import('../ui/GraphicsSettingsDialog.tsx').then((m) => ({ default: m.GraphicsSettingsDialog })),
);
const DiagnosticsOverlay = lazy(() =>
  import('../ui/DiagnosticsOverlay.tsx').then((m) => ({ default: m.DiagnosticsOverlay })),
);
const LoginDialog = lazy(() =>
  import('../ui/auth/LoginDialog.tsx').then((m) => ({ default: m.LoginDialog })),
);
const CreateAccountDialog = lazy(() =>
  import('../ui/auth/CreateAccountDialog.tsx').then((m) => ({ default: m.CreateAccountDialog })),
);
const ProfileSetupDialog = lazy(() =>
  import('../ui/auth/ProfileSetupDialog.tsx').then((m) => ({ default: m.ProfileSetupDialog })),
);
const AccountMenu = lazy(() =>
  import('../ui/auth/AccountMenu.tsx').then((m) => ({ default: m.AccountMenu })),
);
const GuestMigrationDialog = lazy(() =>
  import('../ui/auth/GuestMigrationDialog.tsx').then((m) => ({ default: m.GuestMigrationDialog })),
);
const StatsDialog = lazy(() =>
  import('../ui/StatsDialog.tsx').then((m) => ({ default: m.StatsDialog })),
);
const LeaderboardTab = lazy(() =>
  import('../ui/LeaderboardTab.tsx').then((m) => ({ default: m.LeaderboardTab })),
);
const AndroidUpdateDialog = lazy(() =>
  import('../ui/AndroidUpdateDialog.tsx').then((m) => ({ default: m.AndroidUpdateDialog })),
);

function LazyOverlays({ engineRef }: { engineRef: React.RefObject<GameEngine | null> }) {
  const paused = useGameStore((s) => s.paused);
  const graphicsOpen = useGameStore((s) => s.graphicsOpen);
  const diagnosticsOpen = useGameStore((s) => s.diagnosticsOpen);
  const statsOpen = useGameStore((s) => s.statsOpen);
  const {
    loginOpen,
    createAccountOpen,
    onboardingOpen,
    accountMenuOpen,
    migrationPrompt,
    equipCosmeticRemote,
  } = useAuth();

  return (
    <Suspense fallback={null}>
      {paused && <PauseMenu engineRef={engineRef} />}
      {graphicsOpen && <GraphicsSettingsDialog engineRef={engineRef} />}
      {diagnosticsOpen && <DiagnosticsOverlay engineRef={engineRef} />}
      {loginOpen && <LoginDialog />}
      {createAccountOpen && <CreateAccountDialog />}
      {onboardingOpen && <ProfileSetupDialog />}
      {accountMenuOpen && <AccountMenu />}
      {migrationPrompt && <GuestMigrationDialog />}
      {statsOpen && (
        <StatsDialog
          engineRef={engineRef}
          leaderboardSlot={
            <Suspense fallback={<div className="award-empty">Loading rankings…</div>}>
              <LeaderboardTab />
            </Suspense>
          }
          onEquipTitle={(id) => void equipCosmeticRemote('title', id).catch(() => {})}
          onEquipEmblem={(id) => void equipCosmeticRemote('emblem', id).catch(() => {})}
        />
      )}
    </Suspense>
  );
}

function NativeLifecycleBridge({ engineRef }: { engineRef: React.RefObject<GameEngine | null> }) {
  const {
    loginOpen,
    createAccountOpen,
    accountMenuOpen,
    closeLogin,
    closeCreateAccount,
    closeAccountMenu,
  } = useAuth();
  const [exitHintVisible, setExitHintVisible] = useState(false);
  const lastBackTsRef = useRef(0);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void enterImmersiveMode();
    if (isNativeAndroid()) {
      void useAndroidUpdaterStore.getState().hydrate();
    }
  }, []);

  useEffect(() => {
    const cleanup = registerNativeLifecycleListeners({
      onBackButton: () => {
        const store = useGameStore.getState();
        if (store.graphicsOpen) {
          store.setGraphicsOpen(false);
          return;
        }
        if (store.diagnosticsOpen) {
          store.toggleDiagnostics();
          return;
        }
        if (store.statsOpen) {
          store.setStatsOpen(false);
          return;
        }
        if (loginOpen) {
          closeLogin();
          return;
        }
        if (createAccountOpen) {
          closeCreateAccount();
          return;
        }
        if (accountMenuOpen) {
          closeAccountMenu();
          return;
        }
        if (store.started && !store.paused) {
          engineRef.current?.clearTouchControls();
          engineRef.current?.setPaused(true);
          return;
        }
        if (store.started && store.paused) {
          engineRef.current?.setPaused(false);
          return;
        }
        if (isNativeAndroid()) {
          const now = Date.now();
          if (now - lastBackTsRef.current < 2200) {
            exitNativeApp();
          } else {
            lastBackTsRef.current = now;
            setExitHintVisible(true);
            if (exitTimerRef.current !== null) {
              window.clearTimeout(exitTimerRef.current);
            }
            exitTimerRef.current = window.setTimeout(() => {
              setExitHintVisible(false);
              exitTimerRef.current = null;
            }, 2200);
          }
        }
      },
      onPauseBackground: () => {
        const engine = engineRef.current;
        if (!engine) return;
        engine.clearTouchControls();
        if (useGameStore.getState().started && !useGameStore.getState().paused) {
          engine.setPaused(true);
        }
      },
      onResumeForeground: () => {
        if (isNativeAndroid()) {
          void useAndroidUpdaterStore.getState().checkForUpdates({ manual: false });
        }
      },
    });
    return () => {
      cleanup();
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, [accountMenuOpen, closeAccountMenu, closeCreateAccount, closeLogin, createAccountOpen, engineRef, loginOpen]);

  if (!exitHintVisible) {
    return null;
  }
  return (
    <div className="native-exit-toast" role="status" aria-live="polite">
      Press back again to exit
    </div>
  );
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const {
      setRendererState,
      setContextRecoveryTimedOut,
      setLoadingProgress,
      setStarted,
      incrementDriveCount,
      recordDistanceProgress,
      recordMetricsDelta,
      resetCurrentRunMeters,
      setPaused,
      setCameraMode,
      setHeadlightsOn,
      setWeatherMode,
      setScenery,
      setGraphicsPreset,
      setFpsLimit,
      setTrafficDensity,
      setPlayerCarColor,
      setTiltState,
      setWrongWayUi,
    } = useGameStore.getState();

    const engine = new GameEngine(canvas, {
      onRendererStatusChange: (status, message) => setRendererState(status, message),
      onContextRecoveryTimeout: () => setContextRecoveryTimedOut(true),
      onLoadingProgress: (progress, ready) => setLoadingProgress(progress, ready),
      onStartedChange: (started) => setStarted(started),
      onDriveStarted: () => incrementDriveCount(),
      onDistanceProgress: (prevMeters, nextMeters) => recordDistanceProgress(prevMeters, nextMeters),
      onMetricsDelta: (delta) => recordMetricsDelta(delta),
      onRunReset: () => resetCurrentRunMeters(),
      onPausedChange: (paused) => setPaused(paused),
      onCameraModeChange: (mode) => setCameraMode(mode),
      onHeadlightsChange: (on) => setHeadlightsOn(on),
      onWeatherModeChange: (mode) => setWeatherMode(mode),
      onSceneryChange: (scenery) => setScenery(scenery),
      onGraphicsPresetChange: (preset) => setGraphicsPreset(preset),
      onFpsLimitChange: (limit) => setFpsLimit(limit),
      onTrafficDensityChange: (density) => setTrafficDensity(density),
      onPlayerCarColorChange: (color) => setPlayerCarColor(color),
      onTiltChange: (enabled, msg) => setTiltState(enabled, msg),
      onWrongWayUiChange: (visible, msg, blackout) => setWrongWayUi(visible, msg, blackout),
    });
    engineRef.current = engine;
    engine.init();

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <AuthProvider engineRef={engineRef}>
      <main className="app-root">
        <canvas ref={canvasRef} className="render-canvas" data-testid="render-canvas" />
        <StartMenu engineRef={engineRef} />
        <HUD engineRef={engineRef} />
        <TouchControls engineRef={engineRef} />
        <OrientationOverlay />
        <ContextFallback />
        <LoadingScreen />
        <LazyOverlays engineRef={engineRef} />
        <NativeLifecycleBridge engineRef={engineRef} />
        {isNativeAndroid() && (
          <Suspense fallback={null}>
            <AndroidUpdateDialog />
          </Suspense>
        )}
        <AchievementToast engineRef={engineRef} />
      </main>
    </AuthProvider>
  );
}
