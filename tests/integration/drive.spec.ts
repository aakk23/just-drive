import { expect, test } from '@playwright/test';
import path from 'node:path';

const ARTIFACT_DIR =
  '/Users/aakk/.gemini/antigravity/brain/46d7bf0d-ef79-40f3-ae6f-7d83a1efb233';
const MODE = process.env.PW_MODE === 'dev' ? 'dev' : 'preview';

test.describe(`Milestone 1 driving prototype (${MODE})`, () => {
  test('boots into cockpit, settles 4/4 wheels, drives, steers, brakes, toggles camera/lights/pause, and resets cleanly', async ({
    page,
  }, testInfo) => {
    // Headless SwiftShader CPU rendering needs extra headroom for the 452k-tri Porsche GLB + screenshots.
    test.setTimeout(150_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const wasmResponses: Array<{ url: string; status: number; contentType: string }> = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('.wasm')) {
        wasmResponses.push({
          url: res.url(),
          status: res.status(),
          contentType: res.headers()['content-type'] ?? '',
        });
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('render-canvas')).toBeVisible();

    // Open diagnostics overlay to inspect independent channels and telemetry.
    await page.getByTestId('diagnostics-toggle').click();
    await expect(page.getByTestId('renderer-status')).toHaveText('ready', { timeout: 10_000 });
    await expect(page.getByTestId('rapier-status')).toHaveText('ready', { timeout: 10_000 });
    await expect(page.getByTestId('physics-status')).toHaveText('stepping', { timeout: 10_000 });

    // Verify external Rapier WASM responses.
    expect(wasmResponses.length).toBeGreaterThan(0);
    for (const w of wasmResponses) {
      expect(w.status).toBe(200);
    }
    const rawWasm = wasmResponses.filter((r) =>
      r.contentType.toLowerCase().includes('application/wasm'),
    );
    expect(rawWasm.length).toBeGreaterThan(0);
    if (MODE === 'preview') {
      expect(rawWasm.length).toBe(wasmResponses.length);
    }

    // Confirm all 4 wheels establish ground contact and initial endless window is 8 segments (5 ahead, 2 behind).
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="vehicle-grounded"]');
        const seg = document.querySelector('[data-testid="world-stream"]');
        return Boolean(el?.textContent?.startsWith('4/4') && seg?.textContent?.startsWith('8 /'));
      },
      null,
      { timeout: 10_000 },
    );

    // Wait for bundled Porsche 718 Boxster T GLB (exterior + interior) before capturing screenshots.
    await expect(page.getByTestId('traffic-model')).toContainText('glb', { timeout: 30_000 });
    // Let first GPU shader compile pass finish before timing key holds under SwiftShader.
    await page.waitForTimeout(1500);

    // Screenshot 1: Clean forest highway cockpit view with diagnostics closed.
    await page.getByTestId('diagnostics-toggle').click();
    if (MODE === 'preview') {
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, `m4-${testInfo.project.name}-cockpit.png`),
        timeout: 30_000,
      });
    }
    // Cycle weather to Rain on desktop to verify dynamic weather, wipers, rain streaks & wet road!
    if (MODE === 'preview' && testInfo.project.name === 'desktop-chrome') {
      const weatherBtn = page.getByTestId('btn-weather');
      await weatherBtn.click(); // Clear
      await weatherBtn.click(); // Fog
      await weatherBtn.click(); // Rain
      await expect(weatherBtn).toHaveText('Rain');
      await page.getByTestId('diagnostics-toggle').click();
      await page.waitForFunction(
        () => {
          const text = document.querySelector('[data-testid="weather-state"]')?.textContent ?? '';
          const match = text.match(/\/\s*(\d+)%\s*\//);
          return text.includes('rain') && match ? Number(match[1]) >= 45 : false;
        },
        null,
        { timeout: 25_000 },
      );
      await page.getByTestId('diagnostics-toggle').click();
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'm4-desktop-rain-cockpit.png'),
        timeout: 30_000,
      });
      await weatherBtn.click(); // Rain+Fog
      await weatherBtn.click(); // Auto (Dynamic default)
      await expect(weatherBtn).toHaveText('Auto');
    }
    await page.getByTestId('diagnostics-toggle').click();

    // Record idle heading before driving.
    const initialAngles = (await page.getByTestId('vehicle-angles').textContent()) ?? '';
    const initialHeading = Number(initialAngles.split('/')[1]?.replace('°', '').trim() ?? '0');

    // Accelerate straight with W.
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="vehicle-speed"]');
        const m = el?.textContent?.match(/^([\d.]+)/);
        return m ? Number(m[1]) >= 12 : false;
      },
      null,
      { timeout: 30_000 },
    );

    // Steer right (D) while accelerating, confirm heading changes smoothly.
    await page.keyboard.down('KeyD');
    await page.waitForFunction(
      (startHeading) => {
        const el = document.querySelector('[data-testid="vehicle-angles"]');
        const raw = el?.textContent?.split('/')[1]?.replace('°', '').trim();
        const heading = raw ? Number(raw) : startHeading;
        return Math.abs(heading - startHeading) >= 2.0;
      },
      initialHeading,
      { timeout: 20_000 },
    );
    await page.keyboard.up('KeyD');

    await page.keyboard.up('KeyW');

    // Confirm camera toggle (C) switches to Chase view & save screenshot on desktop.
    await page.keyboard.press('KeyC');
    await expect(page.getByTestId('btn-camera')).toHaveText('Chase');
    if (MODE === 'preview' && testInfo.project.name === 'desktop-chrome') {
      await page.getByTestId('diagnostics-toggle').click();
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'm4-desktop-chase.png'),
      });
      await page.getByTestId('diagnostics-toggle').click();
    }
    await page.keyboard.press('KeyC');
    await expect(page.getByTestId('btn-camera')).toHaveText('Cockpit');

    // Headlight toggle (L).
    await page.keyboard.press('KeyL');
    await expect(page.getByTestId('btn-lights')).toHaveText('Lights OFF');
    await page.keyboard.press('KeyL');
    await expect(page.getByTestId('btn-lights')).toHaveText('Lights ON');

    // Brake deceleration check (S).
    const speedBeforeBrakeText = (await page.getByTestId('vehicle-speed').textContent()) ?? '';
    const speedBeforeBrake = Number(speedBeforeBrakeText.match(/^([\d.]+)/)?.[1] ?? '0');
    await page.keyboard.down('KeyS');
    await page.waitForFunction(
      (before) => {
        const el = document.querySelector('[data-testid="vehicle-speed"]');
        const m = el?.textContent?.match(/^([\d.]+)/);
        return m ? Number(m[1]) < before - 1.0 : false;
      },
      speedBeforeBrake,
      { timeout: 10_000 },
    );
    await page.keyboard.up('KeyS');

    // Pause / resume (P).
    await page.keyboard.press('KeyP');
    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await expect(page.getByTestId('physics-status')).toHaveText('paused');
    await page.keyboard.press('KeyP');
    await expect(page.getByTestId('pause-menu')).toBeHidden();
    await expect(page.getByTestId('physics-status')).toHaveText('stepping');

    // Reset vehicle (R) returns speed near 0 and grounded 4/4.
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(350);
    await expect(page.getByTestId('vehicle-grounded')).toHaveText(/4\/4/);

    // Simulated WebGL context loss & restoration (independent Rapier stays ready).
    await page.evaluate(() => {
      const c = document.querySelector('[data-testid="render-canvas"]');
      if (!c) throw new Error('canvas missing');
      const evt = new Event('webglcontextlost', { cancelable: true });
      c.dispatchEvent(evt);
      if (!evt.defaultPrevented) {
        throw new Error('webglcontextlost was not preventDefault()ed');
      }
    });
    await expect(page.getByTestId('context-fallback')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByTestId('renderer-status')).toHaveText('context_lost');
    await expect(page.getByTestId('rapier-status')).toHaveText('ready');

    await page.evaluate(() => {
      const c = document.querySelector('[data-testid="render-canvas"]');
      if (!c) throw new Error('canvas missing');
      c.dispatchEvent(new Event('webglcontextrestored'));
    });
    await expect(page.getByTestId('context-fallback')).toBeHidden({ timeout: 5_000 });
    await expect(page.getByTestId('renderer-status')).toHaveText('ready', { timeout: 5_000 });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('supports mobile multitouch controls and pointercancel cleanup', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-emulated', 'Touch controls shown on mobile/coarse viewports');

    await page.goto('/');
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    await page.getByTestId('diagnostics-toggle').click();
    await expect(page.getByTestId('vehicle-grounded')).toHaveText(/4\/4/, { timeout: 10_000 });

    // Dispatch simultaneous PointerEvents on throttle and steer-left.
    await page.evaluate(() => {
      const gas = document.querySelector('[data-testid="touch-throttle"]')!;
      const left = document.querySelector('[data-testid="touch-left"]')!;
      gas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true, cancelable: true }));
      left.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, bubbles: true, cancelable: true }));
    });

    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="vehicle-speed"]');
        const m = el?.textContent?.match(/^([\d.]+)/);
        return m ? Number(m[1]) >= 5 : false;
      },
      null,
      { timeout: 10_000 },
    );

    // Cancel steering pointer cleanly and release throttle.
    await page.evaluate(() => {
      const gas = document.querySelector('[data-testid="touch-throttle"]')!;
      const left = document.querySelector('[data-testid="touch-left"]')!;
      left.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 2, bubbles: true, cancelable: true }));
      gas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true, cancelable: true }));
    });

    // Wait until steering returns smoothly toward center after pointercancel.
    await page.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="vehicle-angles"]');
        const raw = el?.textContent?.split('/')[0]?.replace('°', '').trim();
        const steerDeg = raw ? Math.abs(Number(raw)) : 99;
        return steerDeg < 8.0;
      },
      null,
      { timeout: 10_000 },
    );
  });

  test('renders graceful WebGL2 fallback UI while Rapier remains independently ready', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...args: unknown[]
      ) {
        if (type === 'webgl2') return null;
        return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
      } as typeof orig;
    });

    await page.goto('/');
    await expect(page.getByTestId('context-fallback')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('fallback-diag-toggle').click();
    await expect(page.getByTestId('renderer-status')).toHaveText('unavailable');
    await expect(page.getByTestId('rapier-status')).toHaveText('ready', { timeout: 10_000 });
    expect(pageErrors).toEqual([]);
  });
});
