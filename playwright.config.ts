import { defineConfig, devices } from '@playwright/test'

// 개발 서버(5173) e2e. 프로덕션 빌드(preview)가 필요한 테스트는 e2e/preview/에 두고 playwright.preview.config.ts로 돌린다.
// 실제 API를 부르는 실사용 테스트는 e2e/real/에 두고 playwright.real.config.ts로 돌린다
export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['preview/**', 'real/**'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
  },
})
