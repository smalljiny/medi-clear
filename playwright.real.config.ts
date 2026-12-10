import { defineConfig, devices } from '@playwright/test'

// 실사용 e2e: mock 없이 실제 OpenAI API로 돌린다(호출마다 비용이 든다). 기본 e2e(playwright.config.ts)에서는 빠진다.
// .env(또는 셸)에 OPENAI_API_KEY·OPENAI_MODEL이 있어야 한다. 서버는 vite.local-api.config.ts로 5175에 띄운다
export default defineConfig({
  testDir: 'e2e/real',
  timeout: 300_000,
  expect: { timeout: 120_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5175',
    actionTimeout: 120_000,
    trace: 'retain-on-failure',
    video: 'on',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'vite --config vite.local-api.config.ts --port 5175 --strictPort',
    url: 'http://localhost:5175',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
