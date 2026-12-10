// 질문 만들기 e2e: /api/question을 가로채 성공(한국어 결과 + AI 번역 배지)·실패(입력 유지 + 안내 + 1345)·
// 오프라인(요청 없이 안내)을 브라우저에서 확인한다. 문구는 언어 파일(데이터)에서 읽는다
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { z } from 'zod'
import { fixture, openHome, openMenu } from './support.ts'

const QUESTION_ROUTE = '**/api/question'
const QUESTION_TEXT = 'Can I take a shower today?'
const KOREAN = '오늘 샤워해도 되나요?'
// 한국어 결과 글자 크기(의료진에게 보여 주는 큰 글자)
const KOREAN_FONT_SIZE = '28px'

// en 언어 파일에서 쓰는 문구만 읽는다
const EnTextSchema = z.object({
  fixed: z.object({
    aiBadge: z.string().min(1),
    patient: z.object({ offline: z.string().min(1) }),
  }),
})
const EN = EnTextSchema.parse(
  JSON.parse(readFileSync(join(import.meta.dirname, '../../src/data/i18n/en.json'), 'utf8')),
).fixed

/** en 책자의 질문 만들기 화면을 열고 질문을 적어 [한국어로]를 누른다 */
async function askQuestion(
  page: Page,
  beforeSubmit: () => Promise<void> = async () => {},
): Promise<void> {
  await openHome(page, fixture('en').hash)
  await openMenu(page, 'question')
  await beforeSubmit()
  await page.locator('.patient-question__input').fill(QUESTION_TEXT)
  await page.locator('.patient-question__submit').click()
}

/** 실패 안내: 입력이 그대로 있고, 안내 문구와 1345 전화가 보인다 */
async function expectFailureNotice(page: Page): Promise<void> {
  await expect(page.getByRole('alert')).toHaveText(EN.patient.offline)
  await expect(page.locator('.patient-question__input')).toHaveValue(QUESTION_TEXT)
  await expect(page.locator('.patient-question__failure a[href="tel:1345"]')).toBeVisible()
  await expect(page.locator('.patient-question__result')).toHaveCount(0)
}

test('question success shows the Korean result with the AI badge', async ({ page }) => {
  const requests: unknown[] = []
  await page.route(QUESTION_ROUTE, async (route) => {
    requests.push(route.request().postDataJSON())
    await route.fulfill({ status: 200, json: { ko: KOREAN } })
  })

  await askQuestion(page)

  const result = page.locator('.patient-question__result')
  await expect(result.locator('.patient-question__ko')).toHaveText(KOREAN)
  await expect(result.locator('.patient-question__ko')).toHaveCSS('font-size', KOREAN_FONT_SIZE)
  await expect(result.locator('.patient-question__original')).toHaveText(QUESTION_TEXT)
  await expect(result.locator('.patient-question__ai')).toHaveText(EN.aiBadge)
  expect(requests).toEqual([{ lang: 'en', text: QUESTION_TEXT }])
})

test('question failure keeps the input and shows the notice with 1345', async ({ page }) => {
  let calls = 0
  await page.route(QUESTION_ROUTE, async (route) => {
    calls += 1
    await route.fulfill({ status: 502, json: { error: 'ai_failed' } })
  })

  await askQuestion(page)

  await expectFailureNotice(page)
  // 실패해도 다시 요청하지 않는다
  expect(calls).toBe(1)
})

test('offline question shows the notice without a request', async ({ page, context }) => {
  // 오프라인 차단으로 route에 닿기 전에 실패한 요청도 세도록 request 이벤트로 센다
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/question')) sent.push(request.url())
  })
  await page.route(QUESTION_ROUTE, (route) => route.fulfill({ status: 200, json: { ko: KOREAN } }))

  await askQuestion(page, () => context.setOffline(true))

  await expectFailureNotice(page)
  expect(sent).toEqual([])
})
