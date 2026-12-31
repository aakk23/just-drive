import type { VehicleInput } from '../vehicle/VehicleDynamics.ts';

export type TouchControlAction = 'left' | 'right' | 'throttle' | 'brake' | 'boost';

/**
 * Multitouch-safe state tracker keyed by PointerEvent.pointerId.
 * Supports simultaneous steering + pedal presses, compound actions (e.g. Gas + Boost slide),
 * and clean pointercancel cleanup.
 */
export class TouchController {
  private readonly activePointers = new Map<number, readonly TouchControlAction[]>();
  private analogSteering: number | null = null;

  press(pointerId: number, action: TouchControlAction): void {
    this.activePointers.set(pointerId, [action]);
  }

  /** Assigns one or more simultaneous actions to a single pointer (e.g. Gas + Boost slide). */
  pressActions(pointerId: number, actions: readonly TouchControlAction[]): void {
    if (actions.length === 0) {
      this.activePointers.delete(pointerId);
      return;
    }
    this.activePointers.set(pointerId, actions);
  }

  release(pointerId: number): void {
    this.activePointers.delete(pointerId);
  }

  /** Continuous analog steering in [-1, 1] from the on-screen steering wheel/slider, or null when idle. */
  setSteering(value: number | null): void {
    if (value === null || !Number.isFinite(value)) {
      this.analogSteering = null;
      return;
    }
    this.analogSteering = Math.max(-1, Math.min(1, value));
  }

  clear(): void {
    this.activePointers.clear();
    this.analogSteering = null;
  }

  get activeCount(): number {
    return this.activePointers.size + (this.analogSteering !== null ? 1 : 0);
  }

  read(): VehicleInput {
    let left = 0;
    let right = 0;
    let throttle = 0;
    let brake = 0;
    let boost = 0;

    for (const actions of this.activePointers.values()) {
      for (const action of actions) {
        switch (action) {
          case 'left':
            left = 1;
            break;
          case 'right':
            right = 1;
            break;
          case 'throttle':
            throttle = 1;
            break;
          case 'brake':
            brake = 1;
            break;
          case 'boost':
            boost = 1;
            break;
        }
      }
    }

    return {
      throttle,
      brake,
      steering: this.analogSteering !== null ? this.analogSteering : right - left,
      handbrake: 0,
      boost,
    };
  }
}
