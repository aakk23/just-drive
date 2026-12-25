import { defineConfig, devices } from '@playwright/test';

const mode = process.env.PW_MODE === 'dev' ? 'dev' : 'preview';
const url = mode === 'dev' ? 'http://localhost:5173' : 'http://localhost:4173';
const command = mode === 'dev' ? 'npm run dev -- --host 127.0.0.1' : 'npm run preview -- --host 127.0.0.1';

export default defineConfig({
  testDir: './tests/integration',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: url,
    trace: 'off',
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
      },
    },
    {
      name: 'mobile-emulated',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: {
    command,
    url,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
