// 입력 화면 A e2e: 이 PC 기억, 스캔 PDF 거절, [책자 만들기] 잠금, 접근성
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { axeViolations } from './support/axe.ts'
import { mockApi } from './support/mockApi.ts'

const SCANNED_PDF = join(
  import.meta.dirname,
  '..',
  '..',
  'fixtures',
  'prescriptions',
  'scanned.pdf',
)

test.beforeEach(async ({ page }) => {
  // 처방 글자 읽기 등 /api/*가 불려도 실제 서버로 나가지 않게 한다
  await mockApi(page, { example: 'ex01' })
  await page.goto('/')
})

test('병동 전화·언어를 넣으면 새로고침 뒤에도 남는다', async ({ page }) => {
  await page.getByLabel('병동 전화').fill('02-123-4567')
  await page.getByRole('radio', { name: '베트남어 (vi)' }).check()

  await page.reload()

  await expect(page.getByLabel('병동 전화')).toHaveValue('02-123-4567')
  await expect(page.getByRole('radio', { name: '베트남어 (vi)' })).toBeChecked()
})

test('PDF 탭에 스캔 PDF를 넣으면 전산 PDF로 저장하라고 안내한다', async ({ page }) => {
  await page.getByRole('tab', { name: 'PDF' }).click()
  await page.getByLabel('처방전 PDF').setInputFiles(SCANNED_PDF)

  await expect(page.getByRole('alert')).toContainText('전산에서 PDF로 저장해 주세요')
})

test('메모가 비면 [책자 만들기]가 잠기고, 메모와 언어가 있으면 병동 전화 경고와 함께 열린다', async ({
  page,
}) => {
  const build = page.getByRole('button', { name: '책자 만들기' })
  await expect(build).toBeDisabled()
  await expect(page.getByText('교육 메모를 입력해 주세요')).toBeVisible()

  await page.getByRole('textbox', { name: '교육 메모' }).fill('수술 부위를 깨끗하게 유지하세요')
  await page.getByRole('radio', { name: '영어 (en)' }).check()

  await expect(build).toBeEnabled()
  await expect(page.getByText('교육 메모를 입력해 주세요')).toHaveCount(0)
  await expect(page.getByText('병동 전화가 없으면 인쇄·QR이 잠깁니다')).toBeVisible()
})

test('입력 화면에 axe 접근성 위반이 없다', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1, name: '교육 메모 입력' })).toBeVisible()

  expect(await axeViolations(page)).toEqual([])
})

test('오류 칸·잠금 이유·경고가 보이는 상태에서도 axe 접근성 위반이 없다', async ({ page }) => {
  await page.getByRole('textbox', { name: '교육 메모' }).fill('수술 부위를 깨끗하게 유지하세요')
  await page.getByRole('radio', { name: '영어 (en)' }).check()
  await page.getByLabel('다음 진료 시간').fill('10:30')
  await page.getByLabel('병동 전화').fill('12')

  await expect(page.getByLabel('다음 진료 날짜')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByLabel('병동 전화')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('button', { name: '책자 만들기' })).toBeDisabled()
  await expect(page.getByRole('listitem').filter({ hasText: '병동 전화는 숫자와' })).toBeVisible()

  expect(await axeViolations(page)).toEqual([])

  // 병동 전화를 지우면 형식 오류 대신 경고가 보인다
  await page.getByLabel('병동 전화').fill('')
  await expect(page.getByText('병동 전화가 없으면 인쇄·QR이 잠깁니다')).toBeVisible()

  expect(await axeViolations(page)).toEqual([])
})
