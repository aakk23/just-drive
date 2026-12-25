import { describe, expect, it } from 'vitest';
import { InputManager } from '../../src/controls/InputManager.ts';

describe('InputManager (keyboard + multitouch abstraction)', () => {
  it('normalizes keyboard WASD and arrow keys cleanly', () => {
    const input = new InputManager();
    input.keyboard.setKey('KeyW', true);
    input.keyboard.setKey('KeyA', true);
    expect(input.read()).toEqual({
      throttle: 1,
      brake: 0,
      steering: -1,
      handbrake: 0,
    });

    input.keyboard.setKey('KeyA', false);
    input.keyboard.setKey('ArrowRight', true);
    input.keyboard.setKey('Space', true);
    expect(input.read()).toEqual({
      throttle: 1,
      brake: 0,
      steering: 1,
      handbrake: 1,
    });
  });

  it('prioritizes braking over throttle when both are held simultaneously', () => {
    const input = new InputManager();
    input.keyboard.setKey('KeyW', true);
    input.keyboard.setKey('KeyS', true);
    const state = input.read();
    expect(state.brake).toBe(1);
    expect(state.throttle).toBeLessThan(0.2);
  });

  it('supports multitouch steering + throttle keyed by pointerId and handles cancellation', () => {
    const input = new InputManager();
    input.touch.press(101, 'left');
    input.touch.press(202, 'throttle');
    expect(input.touch.activeCount).toBe(2);
    expect(input.read()).toEqual({
      throttle: 1,
      brake: 0,
      steering: -1,
      handbrake: 0,
    });

    // Release only steering pointer (pointercancel/up) — throttle must remain active.
    input.touch.release(101);
    expect(input.touch.activeCount).toBe(1);
    expect(input.read()).toEqual({
      throttle: 1,
      brake: 0,
      steering: 0,
      handbrake: 0,
    });

    input.touch.clear();
    expect(input.touch.activeCount).toBe(0);
    expect(input.read().throttle).toBe(0);
  });

  it('supports continuous analog steering from the steering wheel and resets on clear', () => {
    const input = new InputManager();
    input.touch.press(1, 'throttle');
    input.touch.setSteering(0.42);
    expect(input.touch.activeCount).toBe(2);
    expect(input.read()).toEqual({
      throttle: 1,
      brake: 0,
      steering: 0.42,
      handbrake: 0,
    });

    // Clamps out-of-range analog steering safely.
    input.touch.setSteering(-1.8);
    expect(input.read().steering).toBe(-1);

    // Clearing removes both analog steering and active pedal pointers.
    input.touch.clear();
    expect(input.touch.activeCount).toBe(0);
    expect(input.read()).toEqual({
      throttle: 0,
      brake: 0,
      steering: 0,
      handbrake: 0,
    });
  });
});
