// 확인 화면 e2e: 출력 잠금 네 경우(확인 안 함·빨강·병동 전화 없음·문장 틀 없음), 모두 확인하면 풀리고
// 고치면 다시 잠기는 흐름, 줄 [고치기]·메모 칸·약 표 [고치기]·[다시 시도]·[되돌리기], 접근성 검사
import { expect, type Page, test } from '@playwright/test'
import { axeViolations } from './support/axe.ts'
import {
  buildToConfirm,
  confirmAll,
  confirmRows,
  dropPhraseKey,
  lockArea,
  medRows,
  outputButton,
  sentenceRow,
  sentenceRows,
  summary,
  waitRetranslated,
} from './support/confirmFlow.ts'
import { type MockApiOptions, mockApi, organizeBody } from './support/mockApi.ts'

const PHONE = '02-1234-5678'
const EN = '영어 (en)'

async function start(page: Page, options: MockApiOptions): Promise<void> {
  await mockApi(page, options)
  await page.goto('/')
}

/** ex01 정리 응답에서 "짠 음식은 피하세요"의 부정을 뺀 응답(ex01/injected/neg-memo-salty와 같은 시나리오, R3m) */
function negationDroppedOrganize(): unknown {
  const body = organizeBody('ex01') as { sentences: { ko: string }[] }
  return {
    sentences: body.sentences.map((sentence, index) =>
      index === 3 ? { ...sentence, ko: '짠 음식을 드세요. 국물은 절반만 드세요.' } : sentence,
    ),
  }
}

test.describe('출력 잠금 네 경우', () => {
  test('한 줄만 확인하지 않으면 버튼이 막히고 "확인 안 한 줄 1개"를 보인다', async ({ page }) => {
    await start(page, { example: 'ex01' })
    await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE })
    const count = await sentenceRows(page).count()

    await confirmRows(sentenceRows(page), [count - 1])

    await expect(outputButton(page)).toBeDisabled()
    await expect(lockArea(page)).toContainText('확인 안 한 줄 1개')
    await expect(summary(page)).toHaveText(`확인 ${count - 1}/${count} · 빨강 0 · 노랑 0`)
  })

  test('빨강 줄이 있으면 버튼이 막히고 "빨강 1개"를 보인다', async ({ page }) => {
    await start(page, { example: 'ex01', organizeBody: negationDroppedOrganize() })
    await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE })

    await confirmRows(sentenceRows(page))

    await expect(outputButton(page)).toBeDisabled()
    await expect(lockArea(page)).toContainText('빨강 1개')
    await expect(summary(page)).toContainText('빨강 1')
  })

  test('병동 전화가 없으면 버튼이 막히고, 확인 화면에서 넣으면 풀린다', async ({ page }) => {
    await start(page, { example: 'ex01' })
    await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: '' })
    await confirmAll(page)

    await expect(outputButton(page)).toBeDisabled()
    await expect(lockArea(page)).toContainText('병동 전화 없음')

    await page.getByLabel('병동 전화', { exact: true }).fill(PHONE)
    await expect(outputButton(page)).toBeEnabled()
  })

  test('베트남어 데이터에서 문장 틀 하나가 빠지면 맨 위와 버튼 옆에 데이터 오류 안내를 보인다', async ({
    page,
  }) => {
    await dropPhraseKey(page, 'vi', 'education', 'NO_DRIVING')
    await start(page, { example: 'ex03' })
    await buildToConfirm(page, { example: 'ex03', langName: '베트남어 (vi)', wardPhone: PHONE })
    await confirmAll(page)

    const line = /베트남어 문장 틀 없음: vi:.*NO_DRIVING — 관리자에게 알려 주세요/
    await expect(page.getByRole('alert')).toContainText(line)
    await expect(outputButton(page)).toBeDisabled()
    await expect(lockArea(page)).toContainText('문장 틀 없음')
    await expect(lockArea(page)).toContainText(line)
    expect(await axeViolations(page)).toEqual([])
  })
})

test('모두 확인하면 버튼이 풀리고, 한 줄을 [고치기]로 저장하면 다시 잠긴다', async ({ page }) => {
  await start(page, { example: 'ex01' })
  await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE })

  await confirmAll(page)
  await expect(outputButton(page)).toBeEnabled()
  expect(await axeViolations(page)).toEqual([])

  const row = sentenceRow(page, 'm:3')
  await row.getByRole('button', { name: '고치기' }).click()
  await page.getByRole('textbox', { name: '문장', exact: true }).fill('짠 음식은 피하세요.')
  await page.getByRole('button', { name: '저장', exact: true }).click()

  await expect(outputButton(page)).toBeDisabled()
  await expect(lockArea(page)).toContainText('확인 안 한 줄 1개')
  await expect(row).toContainText('짠 음식은 피하세요.')

  // 다시 번역이 끝난 뒤(도는 동안은 확인을 거절한다) 고친 줄을 다시 확인하면 출력 화면으로 간다
  await waitRetranslated(page)
  await confirmRows(sentenceRow(page, 'm:3'))
  await expect(outputButton(page)).toBeEnabled()
  await outputButton(page).click()
  await expect(page.getByRole('heading', { level: 1, name: '출력' })).toBeVisible()
})

test.describe('확인 화면 수정 동작', () => {
  test('메모 칸에서 줄을 고쳐 저장하면 그 줄을 근거로 쓰는 문장만 확인 전으로 돌아간다', async ({
    page,
  }) => {
    await start(page, { example: 'ex01' })
    await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE })
    await confirmAll(page)
    const count = await sentenceRows(page).count()
    await expect(summary(page)).toHaveText(`확인 ${count}/${count} · 빨강 0 · 노랑 0`)

    await page.getByRole('textbox', { name: '메모 4줄' }).fill('짠 음식은 피하세요.')
    await page.getByRole('button', { name: '메모 저장' }).click()

    // 고친 줄과 문장이 달라져 노랑이 붙을 수 있으므로 확인 수만 본다
    await expect(summary(page)).toContainText(`확인 ${count - 1}/${count} ·`)
    await expect(sentenceRow(page, 'm:3')).not.toContainText('확인함')
    await expect(outputButton(page)).toBeDisabled()
  })

  test('약 표 [고치기]로 일수를 바꾸면 그 행이 바뀌고 확인 전으로 돌아간다', async ({ page }) => {
    await start(page, { example: 'ex01' })
    await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE, withRx: true })
    const med = medRows(page).first()
    await confirmRows(med)
    await expect(med).toContainText('확인함')

    await med.getByRole('button', { name: '고치기' }).click()
    await page.getByRole('textbox', { name: '일수' }).fill('7')
    await page.getByRole('button', { name: '저장', exact: true }).click()

    await expect(med).toContainText('7일')
    await expect(med).not.toContainText('확인함')
    await expect(outputButton(page)).toBeDisabled()
  })

  test('번역하지 못한 문장은 [다시 시도]로 다시 번역한다', async ({ page }) => {
    await start(page, { example: 'ex01', translateFailIds: ['m:6'] })
    await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE })
    const row = sentenceRow(page, 'm:6')
    await expect(row).toContainText('번역하지 못했습니다')

    // 이제 번역 API가 그 문장도 번역한다(나중 route가 먼저 처리한다)
    await mockApi(page, { example: 'ex01' })
    await row.getByRole('button', { name: '다시 시도' }).click()

    // 표는 역번역을 보인다(ex01 역번역 픽스처의 m:6)
    await expect(row).toContainText('14일 후에 내과 외래를 방문하세요.')
    await expect(row).not.toContainText('번역하지 못했습니다')
    await expect(row.getByRole('button', { name: '다시 시도' })).toHaveCount(0)
  })

  test('[빼기]로 뺀 문장은 뺀 문장 목록의 [되돌리기]로 표에 다시 넣는다', async ({ page }) => {
    await start(page, { example: 'ex01' })
    await buildToConfirm(page, { example: 'ex01', langName: EN, wardPhone: PHONE })
    const count = await sentenceRows(page).count()

    await sentenceRow(page, 'm:0').getByRole('button', { name: '빼기' }).click()
    await expect(sentenceRows(page)).toHaveCount(count - 1)

    await page.getByRole('button', { name: '뺀 문장 1개' }).click()
    await page.getByRole('button', { name: '되돌리기', exact: true }).click()

    await expect(sentenceRows(page)).toHaveCount(count)
    await expect(sentenceRow(page, 'm:0')).toBeVisible()
    await expect(page.getByRole('button', { name: '뺀 문장 0개' })).toBeVisible()
  })
})
