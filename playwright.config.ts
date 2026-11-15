import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests against the built site served by wrangler, so the real _headers (CSP) are in the loop.
 * Run `pnpm build` first. Uses the installed Google Chrome (also present on GitHub's Ubuntu runners).
 */
const PORT = 8791;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  },
  webServer: {
    command: `pnpm exec wrangler pages dev dist --compatibility-date=2026-10-01 --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
