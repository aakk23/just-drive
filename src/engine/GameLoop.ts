import {
  FIXED_DT,
  MAX_ACCUMULATOR,
  MAX_FRAME_DELTA,
  MAX_STEPS_PER_FRAME,
} from '../physics/PhysicsConfig.ts';

export interface GameLoopCallbacks {
  onFixedUpdate: (fixedDt: number) => void;
  onRender: (alpha: number, rawDeltaSeconds: number, stepsExecuted: number) => void;
}

export interface TickStats {
  stepsExecuted: number;
  accumulatorSeconds: number;
  droppedSeconds: number;
  overflowOccurred: boolean;
  alpha: number;
}

export class GameLoop {
  readonly fixedDt: number;
  readonly maxStepsPerFrame: number;
  readonly maxFrameDelta: number;
  readonly maxAccumulator: number;

  private readonly callbacks: GameLoopCallbacks;
  private rafId: number | null = null;
  private running = false;
  private paused = false;
  private lastTimestampMs: number | null = null;
  private accumulator = 0;

  totalSteps = 0;
  overflowCount = 0;
  droppedTimeMs = 0;

  constructor(
    callbacks: GameLoopCallbacks,
    options?: {
      fixedDt?: number;
      maxStepsPerFrame?: number;
      maxFrameDelta?: number;
    },
  ) {
    this.callbacks = callbacks;
    this.fixedDt = options?.fixedDt ?? FIXED_DT;
    this.maxStepsPerFrame = options?.maxStepsPerFrame ?? MAX_STEPS_PER_FRAME;
    this.maxFrameDelta = options?.maxFrameDelta ?? MAX_FRAME_DELTA;
    // Exact capacity of maxStepsPerFrame steps (5 * 1/60s = 83.3333 ms).
    // Prevents persistent unconsumed catch-up debt.
    this.maxAccumulator = this.maxStepsPerFrame * this.fixedDt;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get currentAccumulator(): number {
    return this.accumulator;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.paused = false;
    this.resetClock();
    this.scheduleNextFrame();
  }

  stop(): void {
    this.running = false;
    this.paused = false;
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
    this.resetClock();
  }

  pause(): void {
    this.paused = true;
    this.resetClock();
  }

  resume(): void {
    if (!this.running) {
      return;
    }
    this.paused = false;
    this.resetClock();
  }

  resetClock(): void {
    this.lastTimestampMs = null;
    this.accumulator = 0;
  }

  /**
   * Deterministic tick entry point used both by requestAnimationFrame and unit tests.
   */
  tick(timestampMs: number): TickStats {
    if (this.paused) {
      return {
        stepsExecuted: 0,
        accumulatorSeconds: 0,
        droppedSeconds: 0,
        overflowOccurred: false,
        alpha: 0,
      };
    }

    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = timestampMs;
      this.callbacks.onRender(0, 0, 0);
      return {
        stepsExecuted: 0,
        accumulatorSeconds: this.accumulator,
        droppedSeconds: 0,
        overflowOccurred: false,
        alpha: 0,
      };
    }

    const rawDt = (timestampMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = timestampMs;

    let droppedSeconds = 0;
    let overflowOccurred = false;
    let clampedDt = 0;

    if (Number.isFinite(rawDt) && rawDt > 0) {
      clampedDt = Math.min(rawDt, this.maxFrameDelta);
      const nextAccumulator = this.accumulator + clampedDt;

      if (nextAccumulator > this.maxAccumulator) {
        droppedSeconds += nextAccumulator - this.maxAccumulator;
        overflowOccurred = true;
        this.accumulator = this.maxAccumulator;
      } else {
        this.accumulator = nextAccumulator;
      }
    }

    let stepsExecuted = 0;
    while (this.accumulator >= this.fixedDt && stepsExecuted < this.maxStepsPerFrame) {
      this.callbacks.onFixedUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
      stepsExecuted += 1;
      this.totalSteps += 1;
    }

    // Safety guard: discard any remaining unconsumed full step (e.g. FP overshoot).
    if (stepsExecuted === this.maxStepsPerFrame && this.accumulator >= this.fixedDt) {
      droppedSeconds += this.accumulator;
      overflowOccurred = true;
      this.accumulator = 0;
    }

    if (overflowOccurred) {
      this.overflowCount += 1;
      this.droppedTimeMs += droppedSeconds * 1000;
    }

    const alpha = Math.min(Math.max(this.accumulator / this.fixedDt, 0), 1);
    this.callbacks.onRender(alpha, clampedDt, stepsExecuted);

    return {
      stepsExecuted,
      accumulatorSeconds: this.accumulator,
      droppedSeconds,
      overflowOccurred,
      alpha,
    };
  }

  private scheduleNextFrame(): void {
    if (!this.running || typeof requestAnimationFrame !== 'function') {
      return;
    }
    this.rafId = requestAnimationFrame((timestampMs) => {
      if (!this.running) {
        return;
      }
      this.tick(timestampMs);
      this.scheduleNextFrame();
    });
  }
}

export { MAX_ACCUMULATOR };
