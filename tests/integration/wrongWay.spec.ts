import { expect, test } from '@playwright/test';

interface E2EHook {
  advanceWrongWayMeters(meters: number): void;
  advanceEncounterSec(seconds: number): void;
  faceWrongWay(): void;
  getWrongWayState(): {
    phase: string;
    meters: number;
    encounterActive: boolean;
    usedFallback: boolean;
    validRunMeters: number;
    cameraMode: 'cockpit' | 'chase';
  };
}

declare global {
  interface Window {
    __endlessNightDriveE2E?: E2EHook;
  }
}

test.describe('Wrong-way detection & sinister easter egg (e2e mode)', () => {
  test('shows organic WRONG WAY banner, 2 km ominous warning, 3 km ghost encounter, and 10 s reset', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome', 'Desktop keyboard flow verification');
    test.setTimeout(180_000);

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await page.getByTestId('btn-start-drive').click();
    await expect(page.getByTestId('hud-speed')).toBeVisible({ timeout: 15_000 });

    // Confirm E2E hook is present in e2e/dev mode (verified absent from production bundle!).
    const hasHook = await page.evaluate(() => Boolean(window.__endlessNightDriveE2E));
    expect(hasHook).toBe(true);

    // 1. Fast-forward past 2 km using dev/e2e hook -> ominous warning appears cleanly.
    await page.evaluate(() => {
      window.__endlessNightDriveE2E!.advanceWrongWayMeters(2005);
    });
    await expect(page.getByTestId('hud-wrong-way')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('hud-sinister-notice')).toContainText(
      'Something sinister has noticed you. Please turn around.',
      { timeout: 10_000 },
    );

    // Capture a verification screenshot of the ominous 2 km warning.
    await page.screenshot({
      path: '/Users/aakk/.gemini/antigravity/brain/46d7bf0d-ef79-40f3-ae6f-7d83a1efb233/wrong-way-2km-e2e.png',
      timeout: 30_000,
    });

    // Confirm distance records were NOT inflated by wrong-way distance.
    const stateAt2km = await page.evaluate(() => window.__endlessNightDriveE2E!.getWrongWayState());
    expect(stateAt2km.validRunMeters).toBe(0);

    // 2. Turn car wrong-way (facing +Z straight runway), build forward roll, and trigger 3 km!
    await page.evaluate(() => {
      window.__endlessNightDriveE2E!.faceWrongWay();
    });
    const beforeEnc = await page.evaluate(() => window.__endlessNightDriveE2E!.getWrongWayState());
    expect(beforeEnc.cameraMode).toBe('chase');

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1600);
    await page.keyboard.up('KeyW');

    await page.evaluate(() => {
      window.__endlessNightDriveE2E!.advanceWrongWayMeters(1050);
    });
    await page.waitForFunction(
      () => window.__endlessNightDriveE2E?.getWrongWayState().encounterActive === true,
      null,
      { timeout: 10_000 },
    );

    // Wait for smooth chase->cockpit transition + dense fog + ghost reveal to complete.
    await page.waitForFunction(
      () => window.__endlessNightDriveE2E?.getWrongWayState().cameraMode === 'cockpit',
      null,
      { timeout: 10_000 },
    );
    // Advance 2.2 s into encounter hold so fog hits 100% and ghost is fully materialized in headlights.
    await page.evaluate(() => {
      window.__endlessNightDriveE2E!.advanceEncounterSec(2.2);
    });
    await page.waitForTimeout(2600);
    await page.screenshot({
      path: '/Users/aakk/.gemini/antigravity/brain/46d7bf0d-ef79-40f3-ae6f-7d83a1efb233/wrong-way-ghost-cockpit-v2.png',
      timeout: 30_000,
    });

    // Player tries holding W during the encounter — car must remain immobilized.
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1500);
    await page.keyboard.up('KeyW');
    const speedText = (await page.getByTestId('hud-speed').textContent()) ?? '0';
    const speedVal = Number(speedText.match(/^\s*(\d+)/)?.[1] ?? '0');
    expect(speedVal).toBeLessThanOrEqual(2);

    // 3. Advance deterministically past the 10-second hold -> instant cut to black, respawn, fade back in to normal.
    await page.evaluate(() => {
      window.__endlessNightDriveE2E!.advanceEncounterSec(10.0);
    });
    await expect(page.getByTestId('screen-blackout')).toBeVisible({ timeout: 10_000 });
    await page.waitForFunction(
      () => window.__endlessNightDriveE2E?.getWrongWayState().phase === 'normal',
      null,
      { timeout: 65_000 },
    );
    await expect(page.getByTestId('screen-blackout')).toBeHidden({ timeout: 5_000 });
    await expect(page.getByTestId('hud-wrong-way')).toBeHidden({ timeout: 5_000 });
    const postReset = await page.evaluate(() => window.__endlessNightDriveE2E!.getWrongWayState());
    expect(postReset.meters).toBe(0);
    expect(postReset.validRunMeters).toBe(0);
    expect(postReset.cameraMode).toBe('chase');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('triggers WRONG WAY banner organically when driving against the spline without fast-forward', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-chrome', 'Desktop keyboard flow verification');
    test.setTimeout(90_000);

    await page.goto('/');
    await page.getByTestId('btn-start-drive').click();
    await expect(page.getByTestId('hud-speed')).toBeVisible({ timeout: 15_000 });

    // Orient facing wrong-way (+Z) and drive organically with W only (no advanceWrongWayMeters!).
    await page.evaluate(() => {
      window.__endlessNightDriveE2E!.faceWrongWay();
    });
    await page.keyboard.down('KeyW');
    await expect(page.getByTestId('hud-wrong-way')).toBeVisible({ timeout: 35_000 });
    await page.keyboard.up('KeyW');

    const st = await page.evaluate(() => window.__endlessNightDriveE2E!.getWrongWayState());
    expect(st.phase).toBe('warning');
    expect(st.validRunMeters).toBe(0);
  });
});
