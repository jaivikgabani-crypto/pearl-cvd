import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

// e2e against STAGING only (never production). E2E_BASE_URL = a staging deployment, or http://localhost:3000
// for a local `npm run build && npm start` built with the staging Supabase keys (started here automatically).
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const local = /localhost|127\.0\.0\.1/.test(baseURL);
// specs reuse the signed-in device; an empty state until auth.setup.ts writes it (specs skip without staging secrets)
const STATE = 'e2e/.auth/device.json';
if (!fs.existsSync(STATE)) { fs.mkdirSync('e2e/.auth', { recursive: true }); fs.writeFileSync(STATE, '{"cookies":[],"origins":[]}'); }
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,          // one shared staging test device + person: keep it serial
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    ...devices['iPhone 13'],     // 390x844, touch, mobile UA
    browserName: 'chromium',
    defaultBrowserType: 'chromium',
    viewport: { width: 390, height: 844 },
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: { proxy, executablePath: process.env.PW_CHROMIUM_PATH || undefined },   // PW_CHROMIUM_PATH: a pre-installed Chromium (cloud sandboxes)
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'phone', testMatch: /.*\.spec\.ts/, dependencies: ['setup'], use: { storageState: STATE } },
  ],
  webServer: local && process.env.E2E_DEVICE_EMAIL ? { command: 'npm run start', url: baseURL, reuseExistingServer: true, timeout: 120_000 } : undefined,
});
