import { describe, expect, it } from 'vitest';
import { GameLoop } from '../../src/engine/GameLoop.ts';
import {
  FIXED_DT,
  MAX_FRAME_DELTA,
  MAX_STEPS_PER_FRAME,
} from '../../src/physics/PhysicsConfig.ts';

describe('GameLoop fixed-timestep & overflow handling', () => {
  it('sets maxAccumulator to exactly maxStepsPerFrame * fixedDt (83.33 ms at 60 Hz / 5 steps)', () => {
    const loop = new GameLoop({ onFixedUpdate: () => {}, onRender: () => {} });
    expect(loop.fixedDt).toBeCloseTo(1 / 60, 8);
    expect(loop.maxStepsPerFrame).toBe(5);
    expect(loop.maxAccumulator).toBeCloseTo(5 / 60, 8);
    expect(loop.maxAccumulator).toBeLessThan(MAX_FRAME_DELTA);
  });

  it('executes exact 1 step per 16.6667 ms frame without overflow', () => {
    let fixedCount = 0;
    const alphas: number[] = [];
    const loop = new GameLoop({
      onFixedUpdate: () => {
        fixedCount += 1;
      },
      onRender: (alpha) => {
        alphas.push(alpha);
      },
    });

    const stepMs = FIXED_DT * 1000;
    loop.tick(0); // baseline frame
    expect(fixedCount).toBe(0);

    loop.tick(stepMs * 1.01);
    expect(fixedCount).toBe(1);
    expect(loop.overflowCount).toBe(0);
    expect(loop.droppedTimeMs).toBe(0);
    expect(alphas.at(-1)).toBeGreaterThanOrEqual(0);
    expect(alphas.at(-1)).toBeLessThan(1);
  });

  it('discards excess backlog above maxAccumulator (500 ms tab stall -> clamped 100 ms -> capped 83.33 ms)', () => {
    let fixedCount = 0;
    const loop = new GameLoop({
      onFixedUpdate: () => {
        fixedCount += 1;
      },
      onRender: () => {},
    });

    loop.tick(1000);
    const stats = loop.tick(1500); // 500 ms stall

    expect(stats.stepsExecuted).toBe(MAX_STEPS_PER_FRAME);
    expect(fixedCount).toBe(MAX_STEPS_PER_FRAME);
    expect(stats.overflowOccurred).toBe(true);
    // Clamped 100 ms minus 83.3333 ms capacity = ~16.6667 ms discarded.
    expect(stats.droppedSeconds).toBeCloseTo(MAX_FRAME_DELTA - MAX_STEPS_PER_FRAME * FIXED_DT, 5);
    expect(stats.accumulatorSeconds).toBeLessThan(FIXED_DT);
    expect(loop.overflowCount).toBe(1);
    expect(loop.droppedTimeMs).toBeCloseTo((MAX_FRAME_DELTA - MAX_STEPS_PER_FRAME * FIXED_DT) * 1000, 2);

    // Next normal frame executes exactly 1 step — no lingering catch-up debt.
    const next = loop.tick(1500 + FIXED_DT * 1000 + 0.1);
    expect(next.stepsExecuted).toBe(1);
    expect(next.overflowOccurred).toBe(false);
  });

  it('ignores non-positive and NaN timestamps safely', () => {
    let fixedCount = 0;
    const loop = new GameLoop({
      onFixedUpdate: () => {
        fixedCount += 1;
      },
      onRender: () => {},
    });

    loop.tick(100);
    const backward = loop.tick(50);
    expect(backward.stepsExecuted).toBe(0);
    expect(fixedCount).toBe(0);

    const nan = loop.tick(Number.NaN);
    expect(nan.stepsExecuted).toBe(0);
    expect(fixedCount).toBe(0);
  });

  it('resets clock and accumulator on pause/resume so no burst occurs', () => {
    let fixedCount = 0;
    const loop = new GameLoop({
      onFixedUpdate: () => {
        fixedCount += 1;
      },
      onRender: () => {},
    });

    loop.start();
    loop.tick(0);
    loop.tick(10); // accumulates 10 ms (< 16.67 ms)
    expect(loop.currentAccumulator).toBeCloseTo(0.01, 5);

    loop.pause();
    expect(loop.currentAccumulator).toBe(0);
    const pausedTick = loop.tick(5000);
    expect(pausedTick.stepsExecuted).toBe(0);

    loop.resume();
    const firstAfterResume = loop.tick(5000);
    expect(firstAfterResume.stepsExecuted).toBe(0);
    expect(fixedCount).toBe(0);

    const secondAfterResume = loop.tick(5000 + FIXED_DT * 1000 + 0.2);
    expect(secondAfterResume.stepsExecuted).toBe(1);
    expect(fixedCount).toBe(1);
    loop.stop();
  });

  it('passes stepsExecuted to onRender callback accurately', () => {
    const reported: number[] = [];
    const loop = new GameLoop({
      onFixedUpdate: () => {},
      onRender: (_alpha, _dt, stepsExecuted) => {
        reported.push(stepsExecuted);
      },
    });

    loop.tick(0);
    loop.tick(34); // ~2 steps
    expect(reported).toEqual([0, 2]);
  });

  it('caps target FPS cleanly with jitter slack while keeping physics fixed-timestep', () => {
    const loop = new GameLoop({ onFixedUpdate: () => {}, onRender: () => {} });
    expect(loop.getTargetFps()).toBe(0);
    expect(loop.shouldRenderAt(100)).toBe(true);

    loop.setTargetFps(30);
    expect(loop.getTargetFps()).toBe(30);
    expect(loop.shouldRenderAt(0)).toBe(true);

    // Simulate internal lastRafRenderMs behavior by running a fake 60 Hz frame check via rAF
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;
    const cbs: Array<FrameRequestCallback> = [];
    globalThis.requestAnimationFrame = (cb) => {
      cbs.push(cb);
      return cbs.length;
    };
    globalThis.cancelAnimationFrame = () => {};

    let renders = 0;
    const capped = new GameLoop({
      onFixedUpdate: () => {},
      onRender: () => {
        renders += 1;
      },
    });
    capped.setTargetFps(30);
    capped.start();

    // Feed 120 Hz frames (every 8.33 ms) over ~100 ms -> should render ~3-4 frames instead of 13.
    for (let i = 0; i <= 12; i += 1) {
      const cb = cbs.shift();
      cb?.(i * (1000 / 120));
    }
    capped.stop();

    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancel;

    expect(renders).toBeLessThanOrEqual(4);
    expect(renders).toBeGreaterThanOrEqual(3);
  });
});
