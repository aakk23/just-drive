import { useCallback, useEffect } from 'react';
import type { TouchControlAction } from '../controls/TouchController.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';

interface TouchControlsProps {
  engineRef: React.RefObject<GameEngine | null>;
}

interface TouchPadProps {
  action: TouchControlAction;
  label: string;
  className: string;
  testId: string;
  onPress: (pointerId: number, action: TouchControlAction) => void;
  onRelease: (pointerId: number) => void;
}

function TouchPad({ action, label, className, testId, onPress, onRelease }: TouchPadProps) {
  const handleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if browser disallows capture for synthetic events.
    }
    onPress(e.pointerId, action);
  };

  const handleUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onRelease(e.pointerId);
  };

  return (
    <button
      type="button"
      className={className}
      data-testid={testId}
      onPointerDown={handleDown}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onLostPointerCapture={handleUp}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={label}
    >
      {label}
    </button>
  );
}

/**
 * Multitouch-safe on-screen controls using Pointer Events keyed by pointerId.
 * touch-action: none is scoped strictly to these driving buttons.
 */
export function TouchControls({ engineRef }: TouchControlsProps) {
  const started = useGameStore((s) => s.started);
  const handlePress = useCallback(
    (pointerId: number, action: TouchControlAction) => {
      engineRef.current?.setTouchControl(pointerId, action);
    },
    [engineRef],
  );

  const handleRelease = useCallback(
    (pointerId: number) => {
      engineRef.current?.setTouchControl(pointerId, null);
    },
    [engineRef],
  );

  useEffect(() => {
    const clear = () => engineRef.current?.clearTouchControls();
    window.addEventListener('blur', clear);
    window.addEventListener('orientationchange', clear);
    return () => {
      window.removeEventListener('blur', clear);
      window.removeEventListener('orientationchange', clear);
      clear();
    };
  }, [engineRef]);

  if (!started) {
    return null;
  }

  return (
    <div className="touch-controls" data-testid="touch-controls">
      <div className="touch-group touch-left">
        <TouchPad
          action="left"
          label="◀"
          className="touch-btn touch-steer"
          testId="touch-left"
          onPress={handlePress}
          onRelease={handleRelease}
        />
        <TouchPad
          action="right"
          label="▶"
          className="touch-btn touch-steer"
          testId="touch-right"
          onPress={handlePress}
          onRelease={handleRelease}
        />
      </div>
      <div className="touch-group touch-right">
        <TouchPad
          action="brake"
          label="BRK"
          className="touch-btn touch-brake"
          testId="touch-brake"
          onPress={handlePress}
          onRelease={handleRelease}
        />
        <TouchPad
          action="throttle"
          label="GAS"
          className="touch-btn touch-gas"
          testId="touch-throttle"
          onPress={handlePress}
          onRelease={handleRelease}
        />
      </div>
    </div>
  );
}
