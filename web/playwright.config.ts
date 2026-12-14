import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  timeout: 90000,
  expect: { timeout: 25000 },
  workers: 2,
  use: {
    baseURL: process.env.BASE_URL || 'http://127.0.0.1:4187/',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    screenshot: 'only-on-failure',
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run preview -- --port 4187 --host 127.0.0.1 --strictPort',
        url: 'http://127.0.0.1:4187/',
      },
})
