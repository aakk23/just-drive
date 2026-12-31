import { Suspense, lazy, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from '../auth/AuthProvider.tsx';
import { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';
import { AchievementToast } from '../ui/AchievementToast.tsx';
import { ContextFallback } from '../ui/ContextFallback.tsx';
import { HUD } from '../ui/HUD.tsx';
import { OrientationOverlay } from '../ui/OrientationOverlay.tsx';
import { StartMenu } from '../ui/StartMenu.tsx';
import { TouchControls } from '../ui/TouchControls.tsx';

// Lazy-load secondary overlays & auth/hub dialogs so first paint stays minimal.
const PauseMenu = lazy(() =>
  import('../ui/PauseMenu.tsx').then((m) => ({ default: m.PauseMenu })),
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

function LazyOverlays({ engineRef }: { engineRef: React.RefObject<GameEngine | null> }) {
  const paused = useGameStore((s) => s.paused);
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
      setTrafficDensity,
      setPlayerCarColor,
      setTiltState,
      setWrongWayUi,
    } = useGameStore.getState();

    const engine = new GameEngine(canvas, {
      onRendererStatusChange: (status, message) => setRendererState(status, message),
      onContextRecoveryTimeout: () => setContextRecoveryTimedOut(true),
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
        <LazyOverlays engineRef={engineRef} />
        <AchievementToast engineRef={engineRef} />
      </main>
    </AuthProvider>
  );
}
