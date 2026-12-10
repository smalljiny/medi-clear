import { expect, test } from '@playwright/test'
import { axeViolations } from './support/axe.ts'
import { mockApi } from './support/mockApi.ts'

test('앱이 열리고 루트가 렌더된다', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.ok()).toBe(true)
  await expect(page.locator('#root')).not.toBeEmpty()
})

test('axe 도우미가 위반 목록을 배열로 돌려준다', async ({ page }) => {
  await page.goto('/')
  expect(Array.isArray(await axeViolations(page))).toBe(true)
})

test('mockApi가 픽스처 응답을 서버 응답 모양으로 돌려준다', async ({ page }) => {
  await mockApi(page, { example: 'ex01' })
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const post = (path: string, body: unknown) =>
      fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then((res) => res.json())
    const organize = await post('/api/organize', { memo: '메모' })
    const forward = await post('/api/translate', {
      direction: 'forward',
      lang: 'en',
      items: [
        { id: 'm:1', text: '원문' },
        { id: 'zz', text: '없는 id' },
      ],
    })
    const parseText = await post('/api/parse-text', { text: '처방' })
    return { organize, forward, parseText }
  })
  expect(result.organize.sentences.length).toBeGreaterThan(0)
  expect(result.forward.items.map((item: { id: string }) => item.id)).toEqual(['m:1'])
  expect(result.forward.failedIds).toEqual(['zz'])
  expect(result.parseText.rows.length).toBe(4)
  expect(result.parseText.rows[0]).not.toHaveProperty('unitText')
})

test('mockApi가 지정한 HTTP 상태로 실패 응답을 준다', async ({ page }) => {
  await mockApi(page, { example: 'ex01', organize: { status: 429 } })
  await page.goto('/')
  const status = await page.evaluate(() =>
    fetch('/api/organize', { method: 'POST', body: '{}' }).then((res) => res.status),
  )
  expect(status).toBe(429)
})

test("mockApi의 'abort'는 네트워크 오류를 낸다", async ({ page }) => {
  await mockApi(page, { example: 'ex01', organize: 'abort' })
  await page.goto('/')
  const failed = await page.evaluate(() =>
    fetch('/api/organize', { method: 'POST', body: '{}' }).then(
      () => false,
      () => true,
    ),
  )
  expect(failed).toBe(true)
})
