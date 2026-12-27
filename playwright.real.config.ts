import { defineConfig } from '@playwright/test';

// Real public pages and heavy use. Apart from the other tests, because sites change by
// themselves: a failure here is something to look at, not a broken build. Nothing of a page
// is kept: no trace, no video, no picture.
export default defineConfig({
  testDir: 'tests/real',
  timeout: 240_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results/real',
  use: { actionTimeout: 20_000, trace: 'off', screenshot: 'off', video: 'off' },
  webServer: {
    command: 'npm run fixture:html',
    url: 'http://127.0.0.1:4100/',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
