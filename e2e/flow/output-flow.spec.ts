// 전체 흐름 e2e: 입력 → 처리 → 확인 → [인쇄 · QR 만들기] → 출력 화면 C(src/output/OutputScreen: A4 미리보기·QR 패널) →
// [확인으로 돌아가기]. 출력 화면 접근성 검사와 인쇄 미디어에서 앱 껍데기(상단 바)가 숨는지 확인한다.
// 처방 mock은 빨강 행이 있어 출력 잠금을 풀 수 없으므로 처방 없이 진행한다
import { expect, type Page, test } from '@playwright/test'
import { axeViolations } from '../staff/support/axe.ts'
import { buildToConfirm, confirmAll, outputButton } from '../staff/support/confirmFlow.ts'
import { mockApi } from '../staff/support/mockApi.ts'

const PHONE = '02-1234-5678'
const EN = '영어 (en)'

/** 입력부터 확인 화면의 모든 줄 확인까지 하고 [인쇄 · QR 만들기]로 출력 화면 C에 들어가 QR이 만들어질 때까지 기다린다 */
async function goToOutput(page: Page): Promise<void> {
  await mockApi(page, { example: 'ex01' })
  await page.goto('/')
  await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE })
  await confirmAll(page)
  await expect(outputButton(page)).toBeEnabled()
  await outputButton(page).click()
  await expect(page.getByRole('heading', { level: 1, name: '출력' })).toBeFocused()
  await expect(qrPanel(page)).toHaveAttribute('data-qr-status', 'ready')
}

/** QR 패널(만드는 중 → 결과) */
function qrPanel(page: Page) {
  return page.getByRole('complementary', { name: 'QR' })
}

test('입력부터 출력 화면 C까지 가고 [확인으로 돌아가기]로 확인 화면에 돌아온다', async ({
  page,
}) => {
  await goToOutput(page)

  // 출력 화면 C: A4 미리보기(책자 표지 장)와 QR 패널
  const preview = page.locator('.output-preview')
  await expect(preview.locator('article.booklet')).toBeVisible()
  await expect(preview.locator('[data-chapter="cover"]')).toBeVisible()
  await expect(preview.locator('.booklet-footer-ward').first()).toHaveText(PHONE)
  await expect(qrPanel(page).getByRole('img', { name: '환자 화면 QR 코드' })).toBeVisible()
  await expect(page.getByRole('button', { name: '인쇄', exact: true })).toBeEnabled()

  await page.getByRole('button', { name: '확인으로 돌아가기' }).click()

  await expect(page.getByRole('heading', { level: 1, name: '번역 확인' })).toBeFocused()
  // 확인한 상태가 남아 있어 다시 출력할 수 있다
  await expect(outputButton(page)).toBeEnabled()
})

test('출력 화면 C는 접근성 위반이 없고, 인쇄 미디어에서는 상단 바·도구 줄·QR 패널이 숨고 책자만 보인다', async ({
  page,
}) => {
  await goToOutput(page)

  expect(await axeViolations(page)).toEqual([])

  await expect(page.getByRole('banner')).toBeVisible()
  await page.emulateMedia({ media: 'print' })

  await expect(page.getByRole('banner')).toBeHidden()
  await expect(page.getByRole('heading', { level: 1, name: '출력' })).toBeHidden()
  await expect(page.getByRole('group', { name: '출력 도구' })).toBeHidden()
  await expect(qrPanel(page)).toBeHidden()
  await expect(page.locator('.output-preview article.booklet')).toBeVisible()
})
