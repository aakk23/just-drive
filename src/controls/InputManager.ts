import type { VehicleInput } from '../vehicle/VehicleDynamics.ts';
import { KeyboardController, type KeyboardActions } from './KeyboardController.ts';
import { TiltController } from './TiltController.ts';
import { TouchController } from './TouchController.ts';

export class InputManager {
  readonly keyboard: KeyboardController;
  readonly touch: TouchController;
  readonly tilt: TiltController;

  constructor(actions: KeyboardActions = {}) {
    this.keyboard = new KeyboardController(actions);
    this.touch = new TouchController();
    this.tilt = new TiltController();
  }

  attach(): void {
    this.keyboard.attach();
    this.tilt.attach();
  }

  detach(): void {
    this.keyboard.detach();
    this.tilt.detach();
    this.touch.clear();
  }

  clearAll(): void {
    this.keyboard.clear();
    this.touch.clear();
    this.tilt.clear();
  }

  read(): VehicleInput {
    const kb = this.keyboard.read();
    const tch = this.touch.read();
    const tiltSteer = this.tilt.readSteering();

    const brake = Math.max(kb.brake, tch.brake);
    // Safety rule (PRD §5.7): braking always overrides acceleration & boost when both are pressed.
    const rawThrottle = Math.max(kb.throttle, tch.throttle);
    const steering = Math.max(-1, Math.min(1, kb.steering + tch.steering + tiltSteer));
    const handbrake = Math.max(kb.handbrake, tch.handbrake);
    const rawBoost = Math.max(kb.boost ?? 0, tch.boost ?? 0);

    return {
      throttle: brake > 0.1 ? Math.min(rawThrottle, 1) * (1 - brake * 0.85) : rawThrottle,
      brake,
      steering,
      handbrake,
      boost: brake > 0.1 || handbrake > 0.1 ? 0 : rawBoost,
    };
  }
}
