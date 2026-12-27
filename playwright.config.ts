import { defineConfig } from '@playwright/test';

// `page` tests inject the built overlay into fixture pages and need any Chromium:
// set DOMNOTE_CHROMIUM to use one you already have.
// `ext` tests load the real extension and need Playwright's own full Chromium.
const executablePath = process.env.DOMNOTE_CHROMIUM;

const server = (command: string, port: number) => ({
  command,
  url: `http://127.0.0.1:${port}/${port === 4200 ? 'sidepanel.html' : ''}`,
  reuseExistingServer: !process.env.CI,
  timeout: 120_000,
});

export default defineConfig({
  timeout: 60_000,
  expect: { timeout: 8000 },
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  // So that a step that cannot be done says which one it was.
  use: { trace: 'retain-on-failure', actionTimeout: 20_000 },
  projects: [
    {
      name: 'page',
      testDir: 'tests/page',
      use: { launchOptions: executablePath ? { executablePath, args: ['--no-sandbox'] } : {} },
    },
    { name: 'ext', testDir: 'tests/ext' },
  ],
  webServer: [
    server('npm run fixture:html', 4100),
    server('npm run fixture:hostile', 4101),
    server('npm run fixture:vite', 5173),
    server('npm run fixture:next', 3000),
    server('npm run fixture:react18', 5174),
    // The built side panel, so that page tests can use it with a stand-in for Chrome.
    server('node scripts/serve-static.mjs .output-test/chrome-mv3 4200', 4200),
  ],
});
