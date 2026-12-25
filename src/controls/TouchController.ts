import type { VehicleInput } from '../vehicle/VehicleDynamics.ts';

export type TouchControlAction = 'left' | 'right' | 'throttle' | 'brake';

/**
 * Multitouch-safe state tracker keyed by PointerEvent.pointerId.
 * Supports simultaneous steering + pedal presses and clean pointercancel cleanup.
 */
export class TouchController {
  private readonly activePointers = new Map<number, TouchControlAction>();

  press(pointerId: number, action: TouchControlAction): void {
    this.activePointers.set(pointerId, action);
  }

  release(pointerId: number): void {
    this.activePointers.delete(pointerId);
  }

  clear(): void {
    this.activePointers.clear();
  }

  get activeCount(): number {
    return this.activePointers.size;
  }

  read(): VehicleInput {
    let left = 0;
    let right = 0;
    let throttle = 0;
    let brake = 0;

    for (const action of this.activePointers.values()) {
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
      }
    }

    return {
      throttle,
      brake,
      steering: right - left,
      handbrake: 0,
    };
  }
}
