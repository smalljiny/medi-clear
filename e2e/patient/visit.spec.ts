// 다음 진료·약 화면 e2e: [캘린더에 추가]로 내려받은 next-visit.ics의 DTSTART가 입력 날짜·시간(서울 → UTC)과 같고,
// 복용 체크 칸을 누른 상태가 새로고침 뒤에도 남는지 브라우저에서 확인한다
import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { fixture, openHome, openMenu } from './support.ts'

// 휴대폰 화면 폭(layout.spec.ts와 같다)
test.use({ viewport: { width: 360, height: 780 } })

// 터치 칸 최소 크기(px)
const MIN_TARGET_PX = 48

// 픽스처 입력(2026-12-23 09:30 서울, 2026-12-23 날짜만)에서 기대하는 DTSTART 줄.
// 앱과 같은 계산식으로 만들지 않고 손으로 적어 서울 → UTC 변환을 따로 확인한다
const EXPECTED_DTSTART = {
  visitTime: 'DTSTART:20261223T003000Z',
  visitDateOnly: 'DTSTART;VALUE=DATE:20261223',
} as const

/** 다음 진료·약 화면에서 [캘린더에 추가]를 눌러 내려받은 파일 이름과 내용 */
async function downloadIcs(page: Page): Promise<{ name: string; text: string }> {
  const downloading = page.waitForEvent('download')
  await page.locator('.patient-next-visit button').click()
  const download = await downloading
  const path = await download.path()
  return { name: download.suggestedFilename(), text: await readFile(path, 'utf8') }
}

for (const key of ['visitTime', 'visitDateOnly'] as const) {
  test(`calendar download carries the input date for ${key}`, async ({ page }) => {
    await openHome(page, fixture(key).hash)
    await openMenu(page, 'nextVisitMeds')

    const { name, text } = await downloadIcs(page)

    expect(name).toBe('next-visit.ics')
    const lines = text.split('\r\n')
    expect(lines.filter((line) => line.startsWith('DTSTART'))).toEqual([EXPECTED_DTSTART[key]])
  })
}

/** en 책자의 다음 진료·약 화면을 열고, 저장된 기록을 읽어 칸이 켜지기를 기다린 첫 체크 칸 */
async function openFirstDoseCell(page: Page) {
  await openHome(page, fixture('en').hash)
  await openMenu(page, 'nextVisitMeds')
  const cell = page.locator('.patient-schedule__check').first()
  await expect(cell).toBeEnabled()
  return cell
}

test('dose check cell is at least 48px wide and tall', async ({ page }) => {
  const box = await (await openFirstDoseCell(page)).boundingBox()
  if (box === null) throw new Error('dose cell is not rendered')
  expect(box.width).toBeGreaterThanOrEqual(MIN_TARGET_PX)
  expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_PX)
})

test('dose check stays pressed after reload', async ({ page }) => {
  const firstCell = await openFirstDoseCell(page)
  const label = await firstCell.getAttribute('aria-label')
  if (label === null) throw new Error('dose cell has no aria-label')
  await expect(firstCell).toHaveAttribute('aria-pressed', 'false')

  await firstCell.click()
  await expect(firstCell).toHaveAttribute('aria-pressed', 'true')

  // 메뉴는 history.state에 있어 새로고침해도 같은 화면이 다시 열린다
  await page.reload()
  const sameCell = page.getByRole('button', { name: label, exact: true })
  await expect(sameCell).toBeEnabled()
  await expect(sameCell).toHaveAttribute('aria-pressed', 'true')
})
