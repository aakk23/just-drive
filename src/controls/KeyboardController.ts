import type { VehicleInput } from '../vehicle/VehicleDynamics.ts';

export interface KeyboardActions {
  onToggleCamera?: () => void;
  onToggleHeadlights?: () => void;
  onTogglePause?: () => void;
  onResetVehicle?: () => void;
}

export class KeyboardController {
  private readonly pressed = new Set<string>();
  private readonly actions: KeyboardActions;
  private attached = false;

  constructor(actions: KeyboardActions = {}) {
    this.actions = actions;
  }

  attach(target: Window = window): void {
    if (this.attached) {
      return;
    }
    this.attached = true;
    target.addEventListener('keydown', this.handleKeyDown);
    target.addEventListener('keyup', this.handleKeyUp);
    target.addEventListener('blur', this.handleBlur);
  }

  detach(target: Window = window): void {
    if (!this.attached) {
      return;
    }
    this.attached = false;
    target.removeEventListener('keydown', this.handleKeyDown);
    target.removeEventListener('keyup', this.handleKeyUp);
    target.removeEventListener('blur', this.handleBlur);
    this.pressed.clear();
  }

  /** Direct injection helper for unit testing without DOM events. */
  setKey(code: string, down: boolean): void {
    if (down) {
      this.pressed.add(code);
    } else {
      this.pressed.delete(code);
    }
  }

  clear(): void {
    this.pressed.clear();
  }

  read(): VehicleInput {
    const throttle = this.isAnyDown('KeyW', 'ArrowUp') ? 1 : 0;
    const brake = this.isAnyDown('KeyS', 'ArrowDown') ? 1 : 0;
    const left = this.isAnyDown('KeyA', 'ArrowLeft') ? 1 : 0;
    const right = this.isAnyDown('KeyD', 'ArrowRight') ? 1 : 0;
    const handbrake = this.pressed.has('Space') ? 1 : 0;
    const boost = this.isAnyDown('ShiftLeft', 'ShiftRight') ? 1 : 0;

    return {
      throttle,
      brake,
      steering: right - left, // -1 (left) .. +1 (right)
      handbrake,
      boost,
    };
  }

  private isAnyDown(a: string, b: string): boolean {
    return this.pressed.has(a) || this.pressed.has(b);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const code = event.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }

    const isFresh = !event.repeat;
    this.pressed.add(code);

    if (!isFresh) {
      return;
    }

    if (code === 'KeyC') {
      this.actions.onToggleCamera?.();
    } else if (code === 'KeyL') {
      this.actions.onToggleHeadlights?.();
    } else if (code === 'KeyP' || code === 'Escape') {
      this.actions.onTogglePause?.();
    } else if (code === 'KeyR') {
      this.actions.onResetVehicle?.();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
  };

  private readonly handleBlur = (): void => {
    this.pressed.clear();
  };
}
