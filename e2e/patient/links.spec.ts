// 환자 화면 전화 링크·오류 화면 e2e: 이럴 땐? 문장 수와 119·병동 전화, 도움 전화 번호 3종,
// 깨진 주소의 오류 화면(5개 언어 재발급 안내 + 119·1345)을 브라우저에서 확인한다
import { expect, test } from '@playwright/test'
import { fixture, LANG_KEYS, openHome, openMenu } from './support.ts'

// 오류 화면 재발급 안내 언어 수(ko + 책자 언어 4종)
const ERROR_NOTICE_LANGS = 5

for (const key of LANG_KEYS) {
  test(`call-if screen shows only callIf sentences and call buttons for ${key}`, async ({
    page,
  }) => {
    const { hash, callIf, wardPhone } = fixture(key)
    await openHome(page, hash)
    await openMenu(page, 'callIf')

    await expect(page.locator('main .patient-sentences > li')).toHaveCount(callIf)
    await expect(page.locator('main a[href="tel:119"]')).toHaveCount(1)
    await expect(page.locator(`main a[href="tel:${wardPhone}"]`)).toHaveCount(1)
  })
}

test('help screen links 1345, 1577-1366 and 119', async ({ page }) => {
  await openHome(page, fixture('en').hash)
  await openMenu(page, 'help')

  for (const tel of ['1345', '1577-1366', '119']) {
    await expect(page.locator(`main a[href="tel:${tel}"]`), tel).toHaveCount(1)
  }
})

test('broken URL shows the error screen with 119 and 1345 links', async ({ page }) => {
  await page.goto('/p/#broken')

  await expect(page.locator('.patient-error')).toBeVisible()
  await expect(page.locator('.patient-error__notice')).toHaveCount(ERROR_NOTICE_LANGS)
  await expect(page.locator('.patient-home')).toHaveCount(0)
  await expect(page.locator('a[href="tel:119"]')).toHaveCount(1)
  await expect(page.locator('a[href="tel:1345"]')).toHaveCount(1)
})
