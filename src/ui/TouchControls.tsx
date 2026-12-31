import { useCallback, useEffect, useRef } from 'react';
import type { TouchControlAction } from '../controls/TouchController.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';
import { BoostIcon, BrakePedalIcon, GasPedalIcon } from './Icons.tsx';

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
 * Multitouch-safe mobile driving controls styled in the Horizon Lightbar aesthetic:
 * - Analog rotatable 3-spoke sport steering wheel with Guards Red 12 o'clock stripe
 * - Minimal glass Boost, Brake, and Throttle pads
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
        <svg className="touch-wheel-bezel" viewBox="0 0 140 140" aria-hidden="true">
          <circle
            cx="70"
            cy="70"
            r="66"
            fill="none"
            stroke="rgba(243, 241, 237, 0.16)"
            strokeWidth="1.2"
            strokeDasharray="3 5"
          />
          <line x1="70" y1="2" x2="70" y2="10" stroke="#ff3126" strokeWidth="2.4" strokeLinecap="round" />
        </svg>

        <div ref={wheelRotorRef} className="touch-wheel-rotor">
          <svg viewBox="0 0 140 140" className="touch-wheel-svg" aria-hidden="true">
            <defs>
              <radialGradient id="wheelHubGrad" cx="50%" cy="38%" r="65%">
                <stop offset="0%" stopColor="rgba(22, 26, 36, 0.96)" />
                <stop offset="100%" stopColor="rgba(6, 8, 14, 0.98)" />
              </radialGradient>
            </defs>
            <circle
              cx="70"
              cy="70"
              r="52"
              fill="none"
              stroke="rgba(243, 241, 237, 0.34)"
              strokeWidth="13"
            />
            <circle
              cx="70"
              cy="70"
              r="52"
              fill="none"
              stroke="rgba(9, 12, 18, 0.84)"
              strokeWidth="9"
            />
            {/* Signature Guards Red 12 o'clock center marker */}
            <rect x="67" y="12" width="6" height="12" rx="2.5" fill="#ff3126" />
            <path d="M22 65 L54 67 L54 75 L22 77 Z" fill="rgba(24, 28, 38, 0.92)" />
            <path d="M118 65 L86 67 L86 75 L118 77 Z" fill="rgba(24, 28, 38, 0.92)" />
            <path d="M62 84 L78 84 L74 122 L66 122 Z" fill="rgba(24, 28, 38, 0.92)" />
            <line x1="27" y1="71" x2="50" y2="71" stroke="rgba(243, 241, 237, 0.28)" strokeWidth="1.4" strokeLinecap="round" />
            <line x1="90" y1="71" x2="113" y2="71" stroke="rgba(243, 241, 237, 0.28)" strokeWidth="1.4" strokeLinecap="round" />
            <line x1="70" y1="88" x2="70" y2="114" stroke="rgba(243, 241, 237, 0.24)" strokeWidth="1.4" strokeLinecap="round" />
            <circle
              cx="70"
              cy="70"
              r="18"
              fill="url(#wheelHubGrad)"
              stroke="rgba(243, 241, 237, 0.28)"
              strokeWidth="1.5"
            />
            <line x1="60" y1="70" x2="80" y2="70" stroke="#ff3126" strokeWidth="2.1" strokeLinecap="round" />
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
            icon={<BoostIcon size={24} />}
            onPress={handlePress}
            onRelease={handleRelease}
          />
          <div className="touch-pedals-row">
            <PedalPad
              action="brake"
              ariaLabel="Brake"
              className="touch-btn touch-brake"
              testId="touch-brake"
              icon={<BrakePedalIcon size={38} />}
              onPress={handlePress}
              onRelease={handleRelease}
            />
            <PedalPad
              action="throttle"
              ariaLabel="Throttle"
              className="touch-btn touch-gas"
              testId="touch-throttle"
              icon={<GasPedalIcon size={38} />}
              onPress={handlePress}
              onRelease={handleRelease}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
