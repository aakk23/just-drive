import { useCallback, useEffect, useRef } from 'react';
import type { TouchControlAction } from '../controls/TouchController.ts';
import type { GameEngine } from '../engine/GameEngine.ts';
import { useGameStore } from '../state/gameStore.ts';
import { BoostIcon, BrakePedalIcon, GasPedalIcon } from './Icons.tsx';

interface TouchControlsProps {
  engineRef: React.RefObject<GameEngine | null>;
}

type PedalZoneId = 'boost' | 'brake' | 'throttle';

interface CachedRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const MAX_WHEEL_DEG = 125;
const DEADZONE_DEG = 2.0;
const WHEEL_HUB_BLEND_RADIUS_PX = 28;
const WHEEL_DRAG_FULL_LOCK_PX = 82;
const SLIDER_MAX_TRAVEL_PX = 76;
const SLIDER_DEADZONE_PX = 3;
const PEDAL_HIT_SLOP_PX = 14;

function wrapAngleRad(delta: number): number {
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function degToNormalizedSteer(deg: number): number {
  const abs = Math.abs(deg);
  if (abs <= DEADZONE_DEG) {
    return 0;
  }
  const scaled = (abs - DEADZONE_DEG) / (MAX_WHEEL_DEG - DEADZONE_DEG);
  return Math.sign(deg) * clamp(scaled, 0, 1);
}

function sliderOffsetToSteer(offsetPx: number): number {
  const abs = Math.abs(offsetPx);
  if (abs <= SLIDER_DEADZONE_PX) {
    return 0;
  }
  const scaled = (abs - SLIDER_DEADZONE_PX) / (SLIDER_MAX_TRAVEL_PX - SLIDER_DEADZONE_PX);
  return Math.sign(offsetPx) * clamp(scaled, 0, 1);
}

function pedalZoneToActions(zone: PedalZoneId | null): readonly TouchControlAction[] {
  switch (zone) {
    case 'boost':
      // VehicleDynamics requires throttle > 0.1 for boost to engage, so pressing/sliding onto Boost keeps throttle active.
      return ['throttle', 'boost'];
    case 'throttle':
      return ['throttle'];
    case 'brake':
      return ['brake'];
    default:
      return [];
  }
}

function pointInRect(x: number, y: number, r: CachedRect, pad: number): boolean {
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}

/**
 * Multitouch-safe mobile driving controls styled in the Horizon Lightbar aesthetic:
 * - Single-smoothing pipeline: pointer events push raw target steering in [-1, 1] straight
 *   to TouchController -> InputManager -> VehicleDynamics (which owns steering smoothing).
 * - Visual transforms are coalesced via requestAnimationFrame with zero per-move DOM attribute writes.
 * - Shared right-side pedal tracking zone enables simultaneous Gas + Boost and seamless
 *   Gas -> Boost / Gas -> Brake thumb sliding without setPointerCapture trapping.
 */
export function TouchControls({ engineRef }: TouchControlsProps) {
  const started = useGameStore((s) => s.started);
  const paused = useGameStore((s) => s.paused);
  const steeringStyle = useGameStore((s) => s.touchSteeringStyle);

  // Steering refs
  const steerShellRef = useRef<HTMLDivElement | null>(null);
  const wheelRotorRef = useRef<HTMLDivElement | null>(null);
  const sliderThumbRef = useRef<HTMLDivElement | null>(null);
  const sliderFillRef = useRef<HTMLDivElement | null>(null);

  const activeSteerPointerRef = useRef<number | null>(null);
  const centerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragAnchorXRef = useRef<number>(0);
  const dragStartDegRef = useRef<number>(0);
  const lastPointRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastAngleRadRef = useRef<number>(0);
  const wheelDegRef = useRef<number>(0);
  const sliderPxRef = useRef<number>(0);

  const visualRafRef = useRef<number | null>(null);
  const springRafRef = useRef<number | null>(null);
  const lastSpringTsRef = useRef<number>(0);

  // Right-side pedal zone refs
  const pedalZoneRef = useRef<HTMLDivElement | null>(null);
  const boostElRef = useRef<HTMLDivElement | null>(null);
  const brakeElRef = useRef<HTMLDivElement | null>(null);
  const throttleElRef = useRef<HTMLDivElement | null>(null);
  const pedalRectsRef = useRef<Partial<Record<PedalZoneId, CachedRect>>>({});
  const pedalPointersRef = useRef<Map<number, PedalZoneId | null>>(new Map());

  const flushVisualFrame = useCallback(() => {
    visualRafRef.current = null;
    if (steeringStyle === 'slider') {
      const px = sliderPxRef.current;
      if (sliderThumbRef.current) {
        sliderThumbRef.current.style.transform = `translate3d(${px.toFixed(1)}px, 0, 0)`;
      }
      if (sliderFillRef.current) {
        const pct = Math.abs(px) / SLIDER_MAX_TRAVEL_PX;
        const leftPct = px < 0 ? 50 - pct * 50 : 50;
        sliderFillRef.current.style.left = `${leftPct.toFixed(1)}%`;
        sliderFillRef.current.style.width = `${(pct * 50).toFixed(1)}%`;
      }
    } else if (wheelRotorRef.current) {
      wheelRotorRef.current.style.transform = `translate3d(0, 0, 0) rotate(${wheelDegRef.current.toFixed(1)}deg)`;
    }
  }, [steeringStyle]);

  const scheduleVisualUpdate = useCallback(() => {
    if (visualRafRef.current !== null) {
      return;
    }
    visualRafRef.current = window.requestAnimationFrame(flushVisualFrame);
  }, [flushVisualFrame]);

  const stopSteeringRafs = useCallback(() => {
    if (springRafRef.current !== null) {
      window.cancelAnimationFrame(springRafRef.current);
      springRafRef.current = null;
    }
    if (visualRafRef.current !== null) {
      window.cancelAnimationFrame(visualRafRef.current);
      visualRafRef.current = null;
    }
  }, []);

  const refreshPedalRects = useCallback(() => {
    const next: Partial<Record<PedalZoneId, CachedRect>> = {};
    const read = (el: HTMLDivElement | null): CachedRect | undefined => {
      if (!el) return undefined;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const b = read(boostElRef.current);
    const br = read(brakeElRef.current);
    const th = read(throttleElRef.current);
    if (b) next.boost = b;
    if (br) next.brake = br;
    if (th) next.throttle = th;
    pedalRectsRef.current = next;
  }, []);

  const refreshSteerCenter = useCallback(() => {
    const el = steerShellRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      centerRef.current = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    }
  }, []);

  const syncPedalVisuals = useCallback(() => {
    let boostOn = false;
    let brakeOn = false;
    let throttleOn = false;
    for (const zone of pedalPointersRef.current.values()) {
      if (zone === 'boost') {
        boostOn = true;
        throttleOn = true;
      } else if (zone === 'throttle') {
        throttleOn = true;
      } else if (zone === 'brake') {
        brakeOn = true;
      }
    }
    if (boostElRef.current) {
      boostElRef.current.dataset.pressed = boostOn ? 'true' : 'false';
    }
    if (brakeElRef.current) {
      brakeElRef.current.dataset.pressed = brakeOn ? 'true' : 'false';
    }
    if (throttleElRef.current) {
      throttleElRef.current.dataset.pressed = throttleOn ? 'true' : 'false';
    }
  }, []);

  const hitTestPedal = useCallback((clientX: number, clientY: number, current: PedalZoneId | null): PedalZoneId | null => {
    const rects = pedalRectsRef.current;
    // Exact hits first (boost above gas, brake left of gas).
    if (rects.boost && pointInRect(clientX, clientY, rects.boost, 6)) {
      return 'boost';
    }
    if (rects.brake && pointInRect(clientX, clientY, rects.brake, 6)) {
      return 'brake';
    }
    if (rects.throttle && pointInRect(clientX, clientY, rects.throttle, 6)) {
      return 'throttle';
    }
    // Generous slop margin for the currently held pedal so tiny thumb drift never drops input.
    if (current && rects[current] && pointInRect(clientX, clientY, rects[current]!, PEDAL_HIT_SLOP_PX)) {
      return current;
    }
    // Secondary slop pass if sliding across the small gap between Boost/Gas or Brake/Gas.
    if (rects.boost && pointInRect(clientX, clientY, rects.boost, PEDAL_HIT_SLOP_PX)) {
      return 'boost';
    }
    if (rects.brake && pointInRect(clientX, clientY, rects.brake, PEDAL_HIT_SLOP_PX)) {
      return 'brake';
    }
    if (rects.throttle && pointInRect(clientX, clientY, rects.throttle, PEDAL_HIT_SLOP_PX)) {
      return 'throttle';
    }
    return null;
  }, []);

  const clearAllPedals = useCallback(() => {
    for (const pointerId of pedalPointersRef.current.keys()) {
      engineRef.current?.setTouchActions(pointerId, []);
    }
    pedalPointersRef.current.clear();
    syncPedalVisuals();
  }, [engineRef, syncPedalVisuals]);

  const startSpringReturn = useCallback(() => {
    stopSteeringRafs();
    lastSpringTsRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.25, Math.max(0.001, (now - lastSpringTsRef.current) / 1000));
      lastSpringTsRef.current = now;
      const decay = Math.pow(0.0004, dt);

      if (steeringStyle === 'slider') {
        const next = sliderPxRef.current * decay;
        if (Math.abs(next) < 0.6) {
          sliderPxRef.current = 0;
          flushVisualFrame();
          engineRef.current?.setTouchSteering(null);
          springRafRef.current = null;
          return;
        }
        sliderPxRef.current = next;
        flushVisualFrame();
        engineRef.current?.setTouchSteering(sliderOffsetToSteer(next));
        springRafRef.current = window.requestAnimationFrame(step);
        return;
      }

      const next = wheelDegRef.current * decay;
      if (Math.abs(next) < 0.6) {
        wheelDegRef.current = 0;
        flushVisualFrame();
        engineRef.current?.setTouchSteering(null);
        springRafRef.current = null;
        return;
      }
      wheelDegRef.current = next;
      flushVisualFrame();
      engineRef.current?.setTouchSteering(degToNormalizedSteer(next));
      springRafRef.current = window.requestAnimationFrame(step);
    };

    springRafRef.current = window.requestAnimationFrame(step);
  }, [engineRef, flushVisualFrame, steeringStyle, stopSteeringRafs]);

  const resetSteeringImmediate = useCallback(() => {
    stopSteeringRafs();
    activeSteerPointerRef.current = null;
    wheelDegRef.current = 0;
    sliderPxRef.current = 0;
    flushVisualFrame();
    if (steerShellRef.current) {
      delete steerShellRef.current.dataset.active;
    }
    engineRef.current?.setTouchSteering(null);
  }, [engineRef, flushVisualFrame, stopSteeringRafs]);

  // --- Steering pointer handlers ---
  const handleSteerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeSteerPointerRef.current !== null) {
      return;
    }
    e.preventDefault();
    stopSteeringRafs();
    if (centerRef.current.x === 0 && centerRef.current.y === 0) {
      refreshSteerCenter();
    }
    const { x: cx, y: cy } = centerRef.current;
    dragAnchorXRef.current = e.clientX;
    dragStartDegRef.current = wheelDegRef.current;
    lastPointRef.current = { x: e.clientX, y: e.clientY };
    lastAngleRadRef.current = Math.atan2(e.clientY - cy, e.clientX - cx);
    activeSteerPointerRef.current = e.pointerId;
    e.currentTarget.dataset.active = 'true';

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if browser disallows capture for synthetic events.
    }

    if (steeringStyle === 'slider') {
      const nextPx = clamp(e.clientX - cx, -SLIDER_MAX_TRAVEL_PX, SLIDER_MAX_TRAVEL_PX);
      sliderPxRef.current = nextPx;
      engineRef.current?.setTouchSteering(sliderOffsetToSteer(nextPx));
      scheduleVisualUpdate();
    } else {
      engineRef.current?.setTouchSteering(degToNormalizedSteer(wheelDegRef.current));
    }
  };

  const handleSteerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeSteerPointerRef.current !== e.pointerId) {
      return;
    }
    e.preventDefault();

    const coalesced =
      typeof e.nativeEvent.getCoalescedEvents === 'function'
        ? e.nativeEvent.getCoalescedEvents()
        : null;
    const samples: ReadonlyArray<{ clientX: number; clientY: number }> =
      coalesced && coalesced.length > 0 ? coalesced : [e];

    if (steeringStyle === 'slider') {
      const last = samples[samples.length - 1]!;
      const nextPx = clamp(last.clientX - centerRef.current.x, -SLIDER_MAX_TRAVEL_PX, SLIDER_MAX_TRAVEL_PX);
      sliderPxRef.current = nextPx;
      engineRef.current?.setTouchSteering(sliderOffsetToSteer(nextPx));
      scheduleVisualUpdate();
      return;
    }

    let nextDeg = wheelDegRef.current;

    if (steeringStyle === 'wheel_drag') {
      const last = samples[samples.length - 1]!;
      const deltaX = last.clientX - dragAnchorXRef.current;
      nextDeg = clamp(
        dragStartDegRef.current + (deltaX / WHEEL_DRAG_FULL_LOCK_PX) * MAX_WHEEL_DEG,
        -MAX_WHEEL_DEG,
        MAX_WHEEL_DEG,
      );
    } else {
      // Upgraded Analog Wheel: process every coalesced sub-frame sample and smoothly blend
      // angular tracking (outer rim) with linear horizontal drag near the hub (r < 28 px).
      const { x: cx, y: cy } = centerRef.current;
      for (const pt of samples) {
        const dx = pt.clientX - cx;
        const dy = pt.clientY - cy;
        const dist = Math.hypot(dx, dy);
        const linearDeltaDeg = ((pt.clientX - lastPointRef.current.x) / WHEEL_DRAG_FULL_LOCK_PX) * MAX_WHEEL_DEG;
        const angle = Math.atan2(dy, dx);
        const angularDeltaDeg = (wrapAngleRad(angle - lastAngleRadRef.current) * 180) / Math.PI;
        lastPointRef.current = { x: pt.clientX, y: pt.clientY };
        lastAngleRadRef.current = angle;

        const angularWeight = clamp(dist / WHEEL_HUB_BLEND_RADIUS_PX, 0, 1);
        const blendedDelta = angularDeltaDeg * angularWeight + linearDeltaDeg * (1 - angularWeight);
        nextDeg = clamp(nextDeg + blendedDelta, -MAX_WHEEL_DEG, MAX_WHEEL_DEG);
      }
    }

    wheelDegRef.current = nextDeg;
    // Push raw target steering directly; VehicleDynamics owns physics smoothing (single smoothing stage).
    engineRef.current?.setTouchSteering(degToNormalizedSteer(nextDeg));
    scheduleVisualUpdate();
  };

  const handleSteerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeSteerPointerRef.current !== e.pointerId) {
      return;
    }
    e.preventDefault();
    activeSteerPointerRef.current = null;
    if (steerShellRef.current) {
      delete steerShellRef.current.dataset.active;
    }
    startSpringReturn();
  };

  // --- Shared right-side pedal tracking zone handlers (zero forced reflows, zero button haptics) ---
  const handlePedalZoneDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!pedalRectsRef.current.throttle) {
      refreshPedalRects();
    }
    const zone = hitTestPedal(e.clientX, e.clientY, null);
    pedalPointersRef.current.set(e.pointerId, zone);
    engineRef.current?.setTouchActions(e.pointerId, pedalZoneToActions(zone));
    syncPedalVisuals();
  };

  const handlePedalZoneMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pedalPointersRef.current.has(e.pointerId)) {
      return;
    }
    e.preventDefault();
    const prevZone = pedalPointersRef.current.get(e.pointerId) ?? null;
    const nextZone = hitTestPedal(e.clientX, e.clientY, prevZone);
    if (nextZone === prevZone) {
      return;
    }
    pedalPointersRef.current.set(e.pointerId, nextZone);
    engineRef.current?.setTouchActions(e.pointerId, pedalZoneToActions(nextZone));
    syncPedalVisuals();
  };

  const handlePedalZoneUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pedalPointersRef.current.has(e.pointerId)) {
      return;
    }
    e.preventDefault();
    pedalPointersRef.current.delete(e.pointerId);
    engineRef.current?.setTouchActions(e.pointerId, []);
    syncPedalVisuals();
  };

  useEffect(() => {
    const clearAll = () => {
      resetSteeringImmediate();
      clearAllPedals();
      engineRef.current?.clearTouchControls();
    };
    const handleVisibility = () => {
      if (document.hidden) {
        clearAll();
      }
    };
    const handleResize = () => {
      refreshPedalRects();
      refreshSteerCenter();
    };

    window.addEventListener('blur', clearAll);
    window.addEventListener('orientationchange', clearAll);
    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', clearAll);
      window.removeEventListener('orientationchange', clearAll);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearAll();
    };
  }, [clearAllPedals, engineRef, refreshPedalRects, refreshSteerCenter, resetSteeringImmediate]);

  useEffect(() => {
    if (paused || !started) {
      resetSteeringImmediate();
      clearAllPedals();
      pedalRectsRef.current = {};
      centerRef.current = { x: 0, y: 0 };
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      refreshPedalRects();
      refreshSteerCenter();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [clearAllPedals, paused, refreshPedalRects, refreshSteerCenter, resetSteeringImmediate, started, steeringStyle]);

  if (!started || paused) {
    return null;
  }

  return (
    <div className="touch-controls" data-testid="touch-controls">
      {steeringStyle === 'slider' ? (
        <div
          ref={steerShellRef}
          className="touch-slider-shell"
          data-testid="touch-slider"
          role="slider"
          aria-label="Steering slider"
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={0}
          onPointerDown={handleSteerDown}
          onPointerMove={handleSteerMove}
          onPointerUp={handleSteerUp}
          onPointerCancel={handleSteerUp}
          onLostPointerCapture={handleSteerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="touch-slider-track">
            <div className="touch-slider-center-mark" />
            <div ref={sliderFillRef} className="touch-slider-fill" />
            <div ref={sliderThumbRef} className="touch-slider-thumb" />
          </div>
        </div>
      ) : (
        <div
          ref={steerShellRef}
          className="touch-wheel-shell"
          data-testid="touch-wheel"
          data-mode={steeringStyle}
          role="slider"
          aria-label={steeringStyle === 'wheel_drag' ? 'Steering wheel (horizontal drag)' : 'Steering wheel'}
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={0}
          onPointerDown={handleSteerDown}
          onPointerMove={handleSteerMove}
          onPointerUp={handleSteerUp}
          onPointerCancel={handleSteerUp}
          onLostPointerCapture={handleSteerUp}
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
      )}

      <div
        ref={pedalZoneRef}
        className="touch-right-zone"
        data-testid="touch-pedal-zone"
        onPointerDown={handlePedalZoneDown}
        onPointerMove={handlePedalZoneMove}
        onPointerUp={handlePedalZoneUp}
        onPointerCancel={handlePedalZoneUp}
        onLostPointerCapture={handlePedalZoneUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="touch-right-stack">
          <div
            ref={boostElRef}
            className="touch-btn touch-boost"
            data-testid="touch-boost"
            role="button"
            aria-label="Boost"
          >
            <BoostIcon size={24} />
          </div>
          <div className="touch-pedals-row">
            <div
              ref={brakeElRef}
              className="touch-btn touch-brake"
              data-testid="touch-brake"
              role="button"
              aria-label="Brake"
            >
              <BrakePedalIcon size={38} />
            </div>
            <div
              ref={throttleElRef}
              className="touch-btn touch-gas"
              data-testid="touch-throttle"
              role="button"
              aria-label="Throttle"
            >
              <GasPedalIcon size={38} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
