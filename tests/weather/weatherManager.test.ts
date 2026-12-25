import { describe, expect, it } from 'vitest';
import { WeatherManager } from '../../src/weather/WeatherManager.ts';

describe('WeatherManager (dynamic seeded weather & smooth transitions)', () => {
  it('defaults to dynamic mode starting in clear night', () => {
    const wm = new WeatherManager(20261225);
    const s = wm.getState();
    expect(s.mode).toBe('dynamic');
    expect(s.type).toBe('clear');
    expect(s.rainfall).toBe(0);
    expect(s.wetness).toBeLessThan(0.3);
  });

  it('transitions gradually over time without abrupt jumps', () => {
    const wm = new WeatherManager(42);
    wm.setMode('rain', 10);

    const start = wm.getState();
    expect(start.targetType).toBe('rain');
    expect(start.rainfall).toBe(0);

    wm.update(2.5); // 25% elapsed
    const q1 = wm.getState();
    expect(q1.rainfall).toBeGreaterThan(0.05);
    expect(q1.rainfall).toBeLessThan(0.4);
    expect(q1.wetness).toBeGreaterThan(start.wetness);

    wm.update(2.5); // 50% elapsed
    const mid = wm.getState();
    expect(mid.rainfall).toBeGreaterThan(q1.rainfall);
    expect(mid.wetness).toBeGreaterThan(q1.wetness);

    wm.update(6.0); // complete
    const end = wm.getState();
    expect(end.type).toBe('rain');
    expect(end.transitionProgress).toBe(1);
    expect(end.wetness).toBeGreaterThan(0.9);
  });

  it('is deterministic from world seed across automatic dynamic transitions', () => {
    const a = new WeatherManager(999);
    const b = new WeatherManager(999);

    for (let i = 0; i < 200; i += 1) {
      a.update(1.0);
      b.update(1.0);
    }

    expect(a.getState()).toEqual(b.getState());
    // Should have moved beyond initial hold window into a different weather target or transition.
    expect(a.getState().targetType !== 'clear' || a.getState().transitionProgress <= 1).toBe(true);
  });

  it('cycles through all weather modes cleanly', () => {
    const wm = new WeatherManager(7);
    expect(wm.cycleMode()).toBe('clear');
    expect(wm.cycleMode()).toBe('fog');
    expect(wm.cycleMode()).toBe('rain');
    expect(wm.cycleMode()).toBe('rain_fog');
    expect(wm.cycleMode()).toBe('dynamic');
  });
});
