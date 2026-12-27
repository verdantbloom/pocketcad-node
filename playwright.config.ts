import { defineConfig } from '@playwright/test';

// Runs against the production build: `npm run build` first. Chromium means the installed Google Chrome.
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 2,
  // Generous, because other work may keep the computer busy.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  use: { baseURL: 'http://127.0.0.1:4173/', viewport: { width: 1280, height: 800 } },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/',
    timeout: 120_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        channel: 'chrome',
        // Software WebGL, so the tests also run on machines without a GPU.
        launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
      },
    },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
});
