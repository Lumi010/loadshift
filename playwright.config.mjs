import { defineConfig, devices } from '@playwright/test'

const executablePath = process.env.LOADSHIFT_BROWSER
const launchOptions = executablePath ? { executablePath } : {}

export default defineConfig({
  testDir: 'e2e',
  timeout: 30000,
  fullyParallel: true,
  reporter: 'list',
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:4174',
    launchOptions,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node scripts/serve.mjs --port 4174',
      url: 'http://127.0.0.1:4174/',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'node scripts/serve.mjs --dist --port 4175 --base /loadshift/',
      url: 'http://127.0.0.1:4175/loadshift/',
      reuseExistingServer: !process.env.CI,
    },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    ...(process.env.LOADSHIFT_TEST_FIREFOX
      ? [{ name: 'firefox', use: { ...devices['Desktop Firefox'], launchOptions: {} } }]
      : []),
    ...(process.env.LOADSHIFT_TEST_WEBKIT
      ? [{ name: 'webkit', use: { ...devices['Desktop Safari'], launchOptions: {} } }]
      : []),
  ],
})
