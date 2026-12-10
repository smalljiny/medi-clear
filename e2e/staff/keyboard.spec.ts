// 키보드만으로 입력 → 처리 → 확인 → [인쇄 · QR 만들기] → 출력 화면 진입, 입력·확인 화면 Tab 순회 포커스 링 검사.
// 화면 조작은 page.keyboard만 쓴다(클릭·fill·check·locator.press·focus 금지). 상태 읽기는 locator·evaluate로 한다.
// 처방 mock은 빨강 행이 있어 출력 잠금을 풀 수 없으므로 처방 없이 진행한다
import { expect, type Page, test } from '@playwright/test'
import { exampleMemo, outputButton, sentenceRows, summary } from './support/confirmFlow.ts'
import {
  type ActiveInfo,
  activeInfo,
  focusRingFailures,
  named,
  tabCycle,
  tabTo,
} from './support/keyboard.ts'
import { mockApi } from './support/mockApi.ts'

const PHONE = '02-1234-5678'
const EN = '영어 (en)'

test.beforeEach(async ({ page }) => {
  await mockApi(page, { example: 'ex01' })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: '교육 메모 입력' })).toBeVisible()
})

/** 라디오 그룹에 Tab으로 들어가 화살표로 영어를 고른다 */
async function chooseEnglish(page: Page): Promise<void> {
  let info = await tabTo(page, (active) => active.type === 'radio', 'language radio')
  for (let count = 0; count < 8 && info.name !== EN; count += 1) {
    await page.keyboard.press('ArrowDown')
    info = await activeInfo(page)
  }
  expect(info.name).toBe(EN)
  if (!info.checked) await page.keyboard.press('Space')
  await expect(page.getByRole('radio', { name: EN })).toBeChecked()
}

/** 입력 화면을 키보드로 채운다(메모·영어·병동 전화) */
async function fillInputByKeyboard(page: Page): Promise<void> {
  await tabTo(page, named('교육 메모'), 'memo textarea')
  await page.keyboard.type(exampleMemo('ex01'))
  await chooseEnglish(page)
  await tabTo(page, named('병동 전화'), 'ward phone field')
  await page.keyboard.type(PHONE)
  await expect(page.getByLabel('병동 전화', { exact: true })).toHaveValue(PHONE)
}

/** [책자 만들기]까지 Tab으로 가서 Enter를 눌러 확인 화면에 들어간다 */
async function buildByKeyboard(page: Page): Promise<void> {
  await tabTo(page, named('책자 만들기'), 'build button')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: '번역 확인' })).toBeVisible()
}

/** 첫 문장 줄로 Tab해 줄마다 Enter로 확인한다(확인하면 다음 줄로 포커스가 간다) */
async function confirmRowsByKeyboard(page: Page): Promise<number> {
  const count = await sentenceRows(page).count()
  expect(count).toBeGreaterThan(0)
  await tabTo(page, (info) => info.tag === 'tr', 'first sentence row')
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press('Enter')
    await expect(summary(page)).toContainText(`확인 ${index + 1}/${count}`)
  }
  await expect(summary(page)).toHaveText(`확인 ${count}/${count} · 빨강 0 · 노랑 0`)
  return count
}

/** 포커스가 페이지 안에 있으면 한 바퀴 끝(body 또는 처음 요소)까지 Tab한 뒤, 다시 한 바퀴 Tab으로 지나간 요소를 모은다 */
async function fullTabCycle(page: Page): Promise<ActiveInfo[]> {
  const current = await activeInfo(page)
  if (current.tag !== 'body') await tabCycle(page)
  const visited = await tabCycle(page)
  expect(visited.length).toBeGreaterThan(0)
  return visited
}

test('마우스 없이 키보드만으로 입력부터 출력 화면까지 간다', async ({ page }) => {
  await fillInputByKeyboard(page)
  await buildByKeyboard(page)
  // 확인 화면에 들어가면 제목으로 포커스가 간다
  await expect.poll(async () => (await activeInfo(page)).tag).toBe('h1')

  await confirmRowsByKeyboard(page)
  await expect(outputButton(page)).toBeEnabled()

  await tabTo(page, named('인쇄 · QR 만들기'), 'output button')
  await page.keyboard.press('Enter')

  await expect(page.getByRole('heading', { level: 1, name: '출력' })).toBeVisible()
})

test('입력 화면을 Tab으로 한 바퀴 도는 동안 모든 포커스 요소에 2px #0F62FE 포커스 링이 보인다', async ({
  page,
}) => {
  // [책자 만들기]가 Tab 순서에 들도록 메모·언어·병동 전화를 채운 상태에서 돈다
  await fillInputByKeyboard(page)

  const visited = await fullTabCycle(page)

  expect(visited.map((info) => info.name)).toEqual(
    expect.arrayContaining(['교육 메모', EN, '병동 전화', '책자 만들기']),
  )
  expect(focusRingFailures(visited)).toEqual([])
})

test('확인 화면을 Tab으로 한 바퀴 도는 동안 모든 포커스 요소에 2px #0F62FE 포커스 링이 보인다', async ({
  page,
}) => {
  await fillInputByKeyboard(page)
  await buildByKeyboard(page)
  await confirmRowsByKeyboard(page)
  await expect(outputButton(page)).toBeEnabled()

  const visited = await fullTabCycle(page)

  expect(visited.some((info) => info.tag === 'tr')).toBe(true)
  expect(visited.map((info) => info.name)).toEqual(
    expect.arrayContaining(['병동 전화', '인쇄 · QR 만들기']),
  )
  expect(focusRingFailures(visited)).toEqual([])
})
