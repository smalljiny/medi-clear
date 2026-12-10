import { defineConfig, devices } from '@playwright/test'

// 프로덕션 빌드(preview, 4173) e2e. Service Worker처럼 빌드 산출물에서만 동작하는 기능을 e2e/preview/에서 확인한다
export default defineConfig({
  testDir: 'e2e/preview',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'vite build && vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    // vite가 저장소 루트의 설정·index.html을 찾도록, 설정을 다른 위치에서 불러와도 루트에서 실행한다
    cwd: import.meta.dirname,
  },
})
