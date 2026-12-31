import { useCallback, useEffect, useRef } from 'react';
import type { TouchControlAction } from '../controls/TouchController.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';

interface TouchControlsProps {
  engineRef: React.RefObject<GameEngine | null>;
}

const MAX_WHEEL_DEG = 125;
const DEADZONE_DEG = 2.0;

function wrapAngleRad(delta: number): number {
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

function degToNormalizedSteer(deg: number): number {
  const abs = Math.abs(deg);
  if (abs <= DEADZONE_DEG) {
    return 0;
  }
  const scaled = (abs - DEADZONE_DEG) / (MAX_WHEEL_DEG - DEADZONE_DEG);
  return Math.sign(deg) * Math.min(1, Math.max(0, scaled));
}

function BrakeIcon() {
  return (
    <svg viewBox="0 0 48 48" width="38" height="38" fill="none" aria-hidden="true">
      <rect
        x="8"
        y="9"
        width="32"
        height="30"
        rx="6"
        stroke="currentColor"
        strokeWidth="2.4"
      />
      <line x1="15" y1="18" x2="33" y2="18" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <line x1="15" y1="24" x2="33" y2="24" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <line x1="15" y1="30" x2="33" y2="30" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

function GasIcon() {
  return (
    <svg viewBox="0 0 48 64" width="40" height="54" fill="none" aria-hidden="true">
      <rect
        x="10"
        y="6"
        width="28"
        height="52"
        rx="7"
        stroke="currentColor"
        strokeWidth="2.4"
      />
      <path
        d="M17 20l7-7 7 7"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line x1="17" y1="30" x2="31" y2="30" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <line x1="17" y1="38" x2="31" y2="38" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <line x1="17" y1="46" x2="31" y2="46" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function BoostIcon() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
      <path d="M13.2 2.2 4.8 13.1h5.6l-1.6 8.7 8.4-10.9h-5.6l1.6-8.7Z" />
    </svg>
  );
}

interface PedalPadProps {
  action: Exclude<TouchControlAction, 'left' | 'right'>;
  ariaLabel: string;
  className: string;
  testId: string;
  icon: React.ReactNode;
  onPress: (pointerId: number, action: TouchControlAction) => void;
  onRelease: (pointerId: number) => void;
}

function PedalPad({
  action,
  ariaLabel,
  className,
  testId,
  icon,
  onPress,
  onRelease,
}: PedalPadProps) {
  const handleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if browser disallows capture for synthetic events.
    }
    e.currentTarget.dataset.pressed = 'true';
    onPress(e.pointerId, action);
  };

  const handleUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    delete e.currentTarget.dataset.pressed;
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
      aria-label={ariaLabel}
    >
      {icon}
    </button>
  );
}

/**
 * Multitouch-safe mobile driving controls:
 * - Analog rotatable steering wheel on the left (pointer-angle unwrapping + spring return)
 * - Wider icon-only Brake & Throttle pedals on the right
 */
export function TouchControls({ engineRef }: TouchControlsProps) {
  const started = useGameStore((s) => s.started);
  const paused = useGameStore((s) => s.paused);

  const wheelOuterRef = useRef<HTMLDivElement | null>(null);
  const wheelRotorRef = useRef<HTMLDivElement | null>(null);
  const activeWheelPointerRef = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastAngleRadRef = useRef<number>(0);
  const wheelDegRef = useRef<number>(0);
  const springRafRef = useRef<number | null>(null);
  const lastSpringTsRef = useRef<number>(0);

  const applyWheelVisual = useCallback((deg: number) => {
    if (wheelRotorRef.current) {
      wheelRotorRef.current.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    }
    if (wheelOuterRef.current) {
      wheelOuterRef.current.dataset.steering = String(Math.round(deg));
    }
  }, []);

  const stopSpring = useCallback(() => {
    if (springRafRef.current !== null) {
      window.cancelAnimationFrame(springRafRef.current);
      springRafRef.current = null;
    }
  }, []);

  const startSpringReturn = useCallback(() => {
    stopSpring();
    lastSpringTsRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.25, Math.max(0.001, (now - lastSpringTsRef.current) / 1000));
      lastSpringTsRef.current = now;

      // Exponential spring return (~150ms wall-clock from full lock back to center).
      const next = wheelDegRef.current * Math.pow(0.0005, dt);
      if (Math.abs(next) < 0.6) {
        wheelDegRef.current = 0;
        applyWheelVisual(0);
        engineRef.current?.setTouchSteering(null);
        springRafRef.current = null;
        return;
      }

      wheelDegRef.current = next;
      applyWheelVisual(next);
      engineRef.current?.setTouchSteering(degToNormalizedSteer(next));
      springRafRef.current = window.requestAnimationFrame(step);
    };

    springRafRef.current = window.requestAnimationFrame(step);
  }, [applyWheelVisual, engineRef, stopSpring]);

  const resetWheelImmediate = useCallback(() => {
    stopSpring();
    activeWheelPointerRef.current = null;
    wheelDegRef.current = 0;
    applyWheelVisual(0);
    if (wheelOuterRef.current) {
      delete wheelOuterRef.current.dataset.active;
    }
    engineRef.current?.setTouchSteering(null);
  }, [applyWheelVisual, engineRef, stopSpring]);

  const handleWheelDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeWheelPointerRef.current !== null) {
      return;
    }
    e.preventDefault();
    stopSpring();
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    centerRef.current = { x: cx, y: cy };
    lastAngleRadRef.current = Math.atan2(e.clientY - cy, e.clientX - cx);
    activeWheelPointerRef.current = e.pointerId;
    e.currentTarget.dataset.active = 'true';

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if browser disallows capture for synthetic events.
    }
    engineRef.current?.setTouchSteering(degToNormalizedSteer(wheelDegRef.current));
  };

  const handleWheelMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeWheelPointerRef.current !== e.pointerId) {
      return;
    }
    e.preventDefault();
    const { x: cx, y: cy } = centerRef.current;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    // Ignore tiny jitter right over the dead-center horn pad.
    if (dx * dx + dy * dy < 64) {
      return;
    }
    const angle = Math.atan2(dy, dx);
    const deltaRad = wrapAngleRad(angle - lastAngleRadRef.current);
    lastAngleRadRef.current = angle;

    const nextDeg = Math.max(
      -MAX_WHEEL_DEG,
      Math.min(MAX_WHEEL_DEG, wheelDegRef.current + (deltaRad * 180) / Math.PI),
    );
    wheelDegRef.current = nextDeg;
    applyWheelVisual(nextDeg);
    engineRef.current?.setTouchSteering(degToNormalizedSteer(nextDeg));
  };

  const handleWheelUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeWheelPointerRef.current !== e.pointerId) {
      return;
    }
    e.preventDefault();
    activeWheelPointerRef.current = null;
    if (wheelOuterRef.current) {
      delete wheelOuterRef.current.dataset.active;
    }
    startSpringReturn();
  };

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
    const clear = () => {
      resetWheelImmediate();
      engineRef.current?.clearTouchControls();
    };
    window.addEventListener('blur', clear);
    window.addEventListener('orientationchange', clear);
    return () => {
      window.removeEventListener('blur', clear);
      window.removeEventListener('orientationchange', clear);
      clear();
    };
  }, [engineRef, resetWheelImmediate]);

  useEffect(() => {
    if (paused || !started) {
      resetWheelImmediate();
    }
  }, [paused, resetWheelImmediate, started]);

  if (!started || paused) {
    return null;
  }

  return (
    <div className="touch-controls" data-testid="touch-controls">
      <div
        ref={wheelOuterRef}
        className="touch-wheel-shell"
        data-testid="touch-wheel"
        role="slider"
        aria-label="Steering wheel"
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={0}
        onPointerDown={handleWheelDown}
        onPointerMove={handleWheelMove}
        onPointerUp={handleWheelUp}
        onPointerCancel={handleWheelUp}
        onLostPointerCapture={handleWheelUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        {/* Fixed outer reference bezel & 12 o'clock center mark */}
        <svg className="touch-wheel-bezel" viewBox="0 0 140 140" aria-hidden="true">
          <circle
            cx="70"
            cy="70"
            r="66"
            fill="none"
            stroke="rgba(148, 163, 184, 0.22)"
            strokeWidth="1.5"
            strokeDasharray="3 5"
          />
          <line x1="70" y1="2" x2="70" y2="10" stroke="#60a5fa" strokeWidth="2.4" strokeLinecap="round" />
        </svg>

        {/* Rotating 3-spoke sport wheel */}
        <div ref={wheelRotorRef} className="touch-wheel-rotor">
          <svg viewBox="0 0 140 140" className="touch-wheel-svg" aria-hidden="true">
            <defs>
              <radialGradient id="wheelHubGrad" cx="50%" cy="38%" r="65%">
                <stop offset="0%" stopColor="rgba(30, 41, 59, 0.94)" />
                <stop offset="100%" stopColor="rgba(8, 12, 22, 0.96)" />
              </radialGradient>
            </defs>
            {/* Outer rim */}
            <circle
              cx="70"
              cy="70"
              r="52"
              fill="none"
              stroke="rgba(226, 232, 240, 0.34)"
              strokeWidth="14"
            />
            <circle
              cx="70"
              cy="70"
              r="52"
              fill="none"
              stroke="rgba(15, 23, 42, 0.72)"
              strokeWidth="10"
            />
            {/* Top 12 o'clock centering stripe */}
            <rect
              x="67"
              y="11"
              width="6"
              height="14"
              rx="2.5"
              fill="#60a5fa"
            />
            {/* 3 sport spokes */}
            <path d="M22 65 L54 67 L54 75 L22 77 Z" fill="rgba(51, 65, 85, 0.9)" />
            <path d="M118 65 L86 67 L86 75 L118 77 Z" fill="rgba(51, 65, 85, 0.9)" />
            <path d="M62 84 L78 84 L74 122 L66 122 Z" fill="rgba(51, 65, 85, 0.9)" />
            {/* Metallic spoke accents */}
            <line x1="27" y1="71" x2="50" y2="71" stroke="rgba(226, 232, 240, 0.35)" strokeWidth="1.6" strokeLinecap="round" />
            <line x1="90" y1="71" x2="113" y2="71" stroke="rgba(226, 232, 240, 0.35)" strokeWidth="1.6" strokeLinecap="round" />
            <line x1="70" y1="88" x2="70" y2="114" stroke="rgba(226, 232, 240, 0.3)" strokeWidth="1.6" strokeLinecap="round" />
            {/* Center horn pad */}
            <circle
              cx="70"
              cy="70"
              r="18"
              fill="url(#wheelHubGrad)"
              stroke="rgba(203, 213, 225, 0.34)"
              strokeWidth="1.6"
            />
            <circle cx="70" cy="70" r="6" fill="none" stroke="rgba(96, 165, 250, 0.72)" strokeWidth="1.6" />
          </svg>
        </div>
      </div>

      <div className="touch-group touch-right">
        <div className="touch-right-stack">
          <PedalPad
            action="boost"
            ariaLabel="Boost"
            className="touch-btn touch-boost"
            testId="touch-boost"
            icon={<BoostIcon />}
            onPress={handlePress}
            onRelease={handleRelease}
          />
          <div className="touch-pedals-row">
            <PedalPad
              action="brake"
              ariaLabel="Brake"
              className="touch-btn touch-brake"
              testId="touch-brake"
              icon={<BrakeIcon />}
              onPress={handlePress}
              onRelease={handleRelease}
            />
            <PedalPad
              action="throttle"
              ariaLabel="Throttle"
              className="touch-btn touch-gas"
              testId="touch-throttle"
              icon={<GasIcon />}
              onPress={handlePress}
              onRelease={handleRelease}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
