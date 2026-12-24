import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  timeout: 45000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:8790',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
    launchOptions: process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {},
  },
  webServer: {
    command:
      'npx wrangler dev --ip 127.0.0.1 --port 8790 --log-level error --env-file .dev.vars.example',
    url: 'http://127.0.0.1:8790/api/status',
    timeout: 60000,
  },
})
