// 처리 화면 e2e: 처리 실패(429·60초 초과)면 입력을 그대로 둔 채 입력 화면에 오류와 [다시 시도], 정상이면 확인 화면
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { axeViolations } from './support/axe.ts'
import { type MockApiOptions, mockApi } from './support/mockApi.ts'

const EX01_DIR = join(import.meta.dirname, '..', '..', 'fixtures', 'examples', 'ex01')
const MEMO = readFileSync(join(EX01_DIR, 'memo.txt'), 'utf8').trim()
// 처방 글자는 ex01 정답의 약 원문(parse-text mock 응답과 같은 약)
const EX01_MEDS: { sourceText: string }[] = JSON.parse(
  readFileSync(join(EX01_DIR, 'clean.json'), 'utf8'),
).input.meds
const RX_TEXT = EX01_MEDS.map((med) => med.sourceText).join('\n')
const INFO_FIELDS = [
  ['퇴원일', '2026-12-09'],
  ['환자 이름 (선택)', '홍길동'],
  ['다음 진료 날짜', '2026-12-23'],
  ['다음 진료 시간', '10:30'],
  ['알레르기', '페니실린'],
  ['수술·시술', '없음'],
  ['병동 전화', '02-1234-5678'],
] as const

interface InputSnapshot {
  readonly memo: string
  readonly lang: boolean
  readonly checked: readonly string[]
  readonly medTable: string
  readonly fields: readonly string[]
  readonly dept: string
}

async function start(page: Page, options: MockApiOptions): Promise<void> {
  await mockApi(page, options)
  await page.goto('/')
}

/** 메모·언어(ex01 언어 en)·교육 체크·텍스트 처방·책자 정보 칸을 채운다 */
async function fillInput(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: '교육 메모' }).fill(MEMO)
  await page.getByRole('radio', { name: '영어 (en)' }).check()
  await page.getByRole('checkbox', { name: '약은 어린이 손이 닿지 않는 곳에 두세요.' }).check()

  await page.getByRole('tab', { name: '글자 붙여 넣기' }).click()
  await page.getByLabel('처방 글자').fill(RX_TEXT)
  await page.getByRole('button', { name: '읽기' }).click()
  await expect(page.getByRole('table', { name: '약 표 미리보기' })).toBeVisible()

  for (const [label, value] of INFO_FIELDS) {
    await page.getByLabel(label, { exact: true }).fill(value)
  }
  await page.getByLabel('다음 진료 과').selectOption('IM')
}

async function snapshot(page: Page): Promise<InputSnapshot> {
  const checked = await page
    .getByRole('checkbox')
    .evaluateAll((boxes) =>
      boxes
        .filter((box) => (box as HTMLInputElement).checked)
        .map((box) => (box as HTMLInputElement).value),
    )
  const fields: string[] = []
  for (const [label] of INFO_FIELDS) {
    fields.push(await page.getByLabel(label, { exact: true }).inputValue())
  }
  return {
    memo: await page.getByRole('textbox', { name: '교육 메모' }).inputValue(),
    lang: await page.getByRole('radio', { name: '영어 (en)' }).isChecked(),
    checked,
    medTable: (await page.getByRole('table', { name: '약 표 미리보기' }).textContent()) ?? '',
    fields,
    dept: await page.getByLabel('다음 진료 과').inputValue(),
  }
}

// 처리 실패 배너는 role=alert로 찾아 접근성 계약도 함께 검사한다
function errorBanner(page: Page) {
  return page.getByRole('alert').filter({ hasText: '다시 시도' })
}

test('정리 API가 429면 입력을 그대로 둔 채 입력 화면에 안내와 [다시 시도]를 보인다', async ({
  page,
}) => {
  await start(page, { example: 'ex01', organize: { status: 429 } })
  await fillInput(page)
  const before = await snapshot(page)

  await page.getByRole('button', { name: '책자 만들기' }).click()

  await expect(errorBanner(page)).toContainText('잠시 후 다시 시도해 주세요')
  await expect(page.getByRole('button', { name: '다시 시도' })).toBeEnabled()
  await expect(page.getByRole('heading', { level: 1, name: '교육 메모 입력' })).toBeVisible()
  expect(await snapshot(page)).toEqual(before)
  expect(await axeViolations(page)).toEqual([])
})

test('정리 API가 60초 안에 응답하지 않으면 시간 초과 안내를 보인다', async ({ page }) => {
  await page.clock.install()
  await start(page, { example: 'ex01', organize: 'hang' })
  await fillInput(page)
  const before = await snapshot(page)

  await page.getByRole('button', { name: '책자 만들기' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '안내책자 만드는 중' })).toBeVisible()
  await expect(page.locator('.processing-screen__status')).toContainText('정리')

  // 정리 호출은 재시도가 없으므로(src/pipeline/api.ts) 60초 한 번이면 시간 초과다.
  // 정리 재시도 정책이 바뀌면 이 시간도 함께 바꾼다
  await page.clock.runFor(60_000)

  await expect(errorBanner(page)).toContainText('60초 안에 응답이 없었습니다')
  await expect(page.getByRole('button', { name: '다시 시도' })).toBeFocused()
  expect(await snapshot(page)).toEqual(before)
})

test('정상 응답(ex01)이면 확인 화면으로 넘어간다', async ({ page }) => {
  await start(page, { example: 'ex01' })
  await fillInput(page)

  await page.getByRole('button', { name: '책자 만들기' }).click()

  await expect(page.getByRole('heading', { level: 1, name: '번역 확인' })).toBeVisible()
  await expect(errorBanner(page)).toHaveCount(0)
})
