import { defineConfig, devices } from '@playwright/test';
import { webGpuLaunchOptions } from './e2e/webgpu';

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  workers: 1,
  // list keeps per-test progress visible in Actions logs; github annotates failures
  reporter: process.env['CI'] ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    ...devices['Desktop Chrome'],
    // Full Chromium headless — not headless_shell — so WebGPU/SwiftShader works.
    channel: 'chromium',
    launchOptions: webGpuLaunchOptions,
  },
  webServer: {
    command: 'pnpm preview',
    url: 'http://127.0.0.1:4173',
    // Never reuse a foreign process (e.g. another repo's preview) on 4173 in CI.
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
  },
});
