// 환자 화면 오프라인 다시 열기 e2e(프로덕션 빌드): 한 번 연 /p/#<payload>를 Service Worker가 제어하면
// 오프라인에서 새로고침해도 홈·다시 보기·응급 카드가 보이고, 질문 만들기는 요청 없이 오프라인 안내를 보인다.
// 앱 모듈을 import하지 않는다(픽스처 JSON·언어 파일 JSON과 화면 구조만 쓴다)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { z } from 'zod'
import { fixture, MENU_ORDER, openHome, openMenu } from '../patient/support.ts'

const QUESTION_PATH = '/api/question'

// 책자 언어 파일의 오프라인 안내 문구(fixed.patient.offline)
const OFFLINE_TEXT = z
  .object({ fixed: z.object({ patient: z.object({ offline: z.string().min(1) }) }) })
  .parse(
    JSON.parse(
      readFileSync(join(import.meta.dirname, '..', '..', 'src', 'data', 'i18n', 'en.json'), 'utf8'),
    ),
  ).fixed.patient.offline

/** Service Worker가 준비되고 이 페이지를 제어하기를 기다린다 */
async function waitForServiceWorkerControl(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
}

/** 메뉴 화면에서 홈으로 돌아간다(뒤로 가기) */
async function backToHome(page: Page): Promise<void> {
  await page.goBack()
  await expect(page.locator('.patient-home .patient-card')).toHaveCount(MENU_ORDER.length)
}

test('patient screen reopens offline after the first visit', async ({ page, context }) => {
  const { hash, wardPhone } = fixture('en')
  const questionRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === QUESTION_PATH) questionRequests.push(request.url())
  })

  await openHome(page, hash)
  await waitForServiceWorkerControl(page)

  await context.setOffline(true)
  const reloaded = await page.reload()
  // 새로고침 응답은 Service Worker(미리 캐시한 /p/index.html)가 낸다
  expect(reloaded?.fromServiceWorker()).toBe(true)

  // 홈: 카드 6개
  await expect(page.locator('.patient-home .patient-card')).toHaveCount(MENU_ORDER.length)

  // 다시 보기: 장 제목
  await openMenu(page, 'review')
  const chapterTitles = page.locator('.patient-review__chapter h2')
  await expect(chapterTitles.first()).toBeVisible()
  await backToHome(page)

  // 응급 카드: 한국어 값(병동 전화 포함)
  await openMenu(page, 'emergency')
  const koreanValues = page.locator('.patient-emergency dd[lang="ko"]')
  await expect(koreanValues.first()).toBeVisible()
  await expect(koreanValues.filter({ hasText: wardPhone })).toHaveCount(1)
  await backToHome(page)

  // 질문 만들기: 오프라인이면 요청하지 않고 안내를 보인다
  await openMenu(page, 'question')
  await page.locator('.patient-question__input').fill('Can I take a shower?')
  await page.locator('.patient-question__submit').click()
  await expect(page.getByRole('alert')).toHaveText(OFFLINE_TEXT)
  expect(questionRequests).toEqual([])
})

test('service worker does not control the staff app at /', async ({ page }) => {
  await openHome(page, fixture('en').hash)
  await waitForServiceWorkerControl(page)

  await page.goto('/')
  await page.waitForLoadState('load')
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull()
})
