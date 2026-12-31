import { useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from '../auth/AuthProvider.tsx';
import { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';
import { AccountMenu } from '../ui/auth/AccountMenu.tsx';
import { CreateAccountDialog } from '../ui/auth/CreateAccountDialog.tsx';
import { GuestMigrationDialog } from '../ui/auth/GuestMigrationDialog.tsx';
import { LoginDialog } from '../ui/auth/LoginDialog.tsx';
import { ProfileSetupDialog } from '../ui/auth/ProfileSetupDialog.tsx';
import { AchievementToast } from '../ui/AchievementToast.tsx';
import { LeaderboardTab } from '../ui/LeaderboardTab.tsx';
import { StatsDialog } from '../ui/StatsDialog.tsx';
import { ContextFallback } from '../ui/ContextFallback.tsx';
import { DiagnosticsOverlay } from '../ui/DiagnosticsOverlay.tsx';
import { HUD } from '../ui/HUD.tsx';
import { OrientationOverlay } from '../ui/OrientationOverlay.tsx';
import { PauseMenu } from '../ui/PauseMenu.tsx';
import { StartMenu } from '../ui/StartMenu.tsx';
import { TouchControls } from '../ui/TouchControls.tsx';

function StatsHubConnector({ engineRef }: { engineRef: React.RefObject<GameEngine | null> }) {
  const { equipCosmeticRemote } = useAuth();
  return (
    <StatsDialog
      engineRef={engineRef}
      leaderboardSlot={<LeaderboardTab />}
      onEquipTitle={(id) => void equipCosmeticRemote('title', id).catch(() => {})}
      onEquipEmblem={(id) => void equipCosmeticRemote('emblem', id).catch(() => {})}
    />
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
        <DiagnosticsOverlay engineRef={engineRef} />
        <TouchControls engineRef={engineRef} />
        <PauseMenu engineRef={engineRef} />
        <OrientationOverlay />
        <ContextFallback />
        <LoginDialog />
        <CreateAccountDialog />
        <ProfileSetupDialog />
        <AccountMenu />
        <GuestMigrationDialog />
        <StatsHubConnector engineRef={engineRef} />
        <AchievementToast engineRef={engineRef} />
      </main>
    </AuthProvider>
  );
}
