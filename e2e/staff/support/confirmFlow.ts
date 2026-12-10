// 확인 화면 e2e 도우미: 예시 세트 입력 채우기·책자 만들기, 줄 확인, 데이터 파일 가로채기(P-11)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import type { ExampleId } from './mockApi.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..')

/** 예시 세트의 교육 메모(fixtures/examples/<ex>/memo.txt) */
export function exampleMemo(example: ExampleId): string {
  return readFileSync(join(ROOT, 'fixtures', 'examples', example, 'memo.txt'), 'utf8').trim()
}

/** 예시 세트 정답의 처방 약 원문(parse-text mock 응답과 같은 약) */
export function exampleRxText(example: ExampleId): string {
  const clean = JSON.parse(
    readFileSync(join(ROOT, 'fixtures', 'examples', example, 'clean.json'), 'utf8'),
  ) as { input: { meds: { sourceText: string }[] } }
  return clean.input.meds.map((med) => med.sourceText).join('\n')
}

export interface FillOptions {
  readonly example: ExampleId
  /** 언어 라디오 이름(예 '영어 (en)') */
  readonly langName: string
  /** 병동 전화. 빈 문자열이면 비워 둔다 */
  readonly wardPhone: string
  /** 처방 글자를 붙여 넣어 읽을지 */
  readonly withRx?: boolean
}

/** 입력 화면을 채우고 [책자 만들기]를 눌러 확인 화면까지 간다 */
export async function buildToConfirm(page: Page, options: FillOptions): Promise<void> {
  await page.getByRole('textbox', { name: '교육 메모' }).fill(exampleMemo(options.example))
  await page.getByRole('radio', { name: options.langName }).check()
  if (options.withRx === true) {
    await page.getByRole('tab', { name: '글자 붙여 넣기' }).click()
    await page.getByLabel('처방 글자').fill(exampleRxText(options.example))
    await page.getByRole('button', { name: '읽기' }).click()
    await expect(page.getByRole('table', { name: '약 표 미리보기' })).toBeVisible()
  }
  await page.getByLabel('병동 전화', { exact: true }).fill(options.wardPhone)
  await page.getByRole('button', { name: '책자 만들기' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '번역 확인' })).toBeVisible()
}

/** 문장 표의 줄(빼지 않은 문장) */
export function sentenceRows(page: Page): Locator {
  return page.locator('tr[data-sentence-id]')
}

/** 문장 id의 줄 */
export function sentenceRow(page: Page, id: string): Locator {
  return page.locator(`tr[data-sentence-id="${id}"]`)
}

/** 약 표의 행 */
export function medRows(page: Page): Locator {
  return page.locator('tr[data-med-index]')
}

/** 줄마다 포커스를 두고 Enter로 확인한다(거절되는 줄은 그대로 남는다). skip 번째 줄은 건너뛴다 */
export async function confirmRows(rows: Locator, skip: readonly number[] = []): Promise<void> {
  const count = await rows.count()
  for (let index = 0; index < count; index += 1) {
    if (skip.includes(index)) continue
    await rows.nth(index).focus()
    await rows.nth(index).press('Enter')
  }
}

/** 문장 줄과 약 행을 모두 확인한다 */
export async function confirmAll(page: Page): Promise<void> {
  await confirmRows(sentenceRows(page))
  await confirmRows(medRows(page))
}

/** 상단 요약 "확인 n/m · 빨강 k · 노랑 j" */
export function summary(page: Page): Locator {
  return page.locator('.confirm-screen__summary')
}

/** 다시 번역이 끝날 때까지 기다린다(화면 하나뿐인 "다시 번역 중" 상태 영역이 빌 때까지) */
export async function waitRetranslated(page: Page): Promise<void> {
  await expect(page.getByRole('status').filter({ hasText: '다시 번역 중' })).toHaveCount(0)
}

/** [인쇄 · QR 만들기] 버튼 */
export function outputButton(page: Page): Locator {
  return page.getByRole('button', { name: '인쇄 · QR 만들기' })
}

/** 버튼 옆 남은 조건 영역 */
export function lockArea(page: Page): Locator {
  return page.locator('.confirm-screen__output')
}

/**
 * 언어 데이터 파일 하나에서 키 하나를 뺀 모듈로 응답한다(P-11). Vite 개발 서버는 JSON을 JS 모듈로
 * 내주고 URL에 쿼리가 붙을 수 있으므로 `*`로 받고 `export default <JSON>`을 돌려준다
 */
export async function dropPhraseKey(
  page: Page,
  lang: 'vi',
  section: string,
  key: string,
): Promise<void> {
  const data = JSON.parse(
    readFileSync(join(ROOT, 'src', 'data', 'i18n', `${lang}.json`), 'utf8'),
  ) as Record<string, Record<string, unknown>>
  const part = Object.fromEntries(Object.entries(data[section] ?? {}).filter(([k]) => k !== key))
  const broken = { ...data, [section]: part }
  await page.route(`**/src/data/i18n/${lang}.json*`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      body: `export default ${JSON.stringify(broken)}`,
    }),
  )
}
