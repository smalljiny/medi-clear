// 사용자 시나리오 e2e: 의료진이 메모를 넣어 책자를 만들고, 출력 화면의 QR을 환자가 휴대폰으로 여는 데까지 한 번에 따라간다.
// API는 픽스처 mock(e2e/staff/support/mockApi.ts)을 쓴다. QR 이미지는 브라우저 BarcodeDetector로 읽어 실제 주소를 얻는다
import { expect, type Page, test } from '@playwright/test'
import { MENU_ORDER, openMenu } from '../patient/support.ts'
import {
  buildToConfirm,
  confirmAll,
  confirmRows,
  exampleMemo,
  lockArea,
  outputButton,
  sentenceRows,
} from '../staff/support/confirmFlow.ts'
import { type ExampleId, mockApi } from '../staff/support/mockApi.ts'

const PHONE = '02-1234-5678'

const JOURNEYS: readonly { example: ExampleId; lang: string; langName: string }[] = [
  { example: 'ex01', lang: 'en', langName: '영어 (en)' },
  { example: 'ex02', lang: 'zh', langName: '중국어 (zh)' },
  { example: 'ex03', lang: 'vi', langName: '베트남어 (vi)' },
  { example: 'ex04', lang: 'th', langName: '태국어 (th)' },
]

/** 출력 화면 QR 이미지를 캔버스에 그려 BarcodeDetector로 읽은 주소 */
async function readQrUrl(page: Page): Promise<string> {
  const panel = page.getByRole('complementary', { name: 'QR' })
  await expect(panel).toHaveAttribute('data-qr-status', 'ready')
  const src = await panel.getByRole('img', { name: '환자 화면 QR 코드' }).getAttribute('src')
  if (src === null) throw new Error('QR image has no src')
  const values = await page.evaluate(async (dataUri) => {
    const img = new Image()
    img.src = dataUri
    await img.decode()
    const size = 1000
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (ctx === null) return []
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size, size)
    ctx.drawImage(img, 0, 0, size, size)
    // @ts-expect-error BarcodeDetector는 Chromium에만 있고 DOM 타입에 없다
    const detector = new BarcodeDetector({ formats: ['qr_code'] })
    const found: { rawValue: string }[] = await detector.detect(canvas)
    return found.map((item) => item.rawValue)
  }, src)
  expect(values, 'QR 코드 하나가 읽혀야 한다').toHaveLength(1)
  return values[0] ?? ''
}

/** 입력부터 모든 줄 확인까지 하고 출력 화면 C로 들어간다 */
async function staffMakesBooklet(page: Page, example: ExampleId, langName: string): Promise<void> {
  await mockApi(page, { example })
  await page.goto('/')
  await buildToConfirm(page, { example, langName, wardPhone: PHONE })
  await confirmAll(page)
  await outputButton(page).click()
  await expect(page.getByRole('heading', { level: 1, name: '출력' })).toBeFocused()
}

for (const { example, lang, langName } of JOURNEYS) {
  test(`시나리오 1 (${lang}): 의료진이 만든 책자의 QR을 환자가 휴대폰으로 열어 메뉴를 쓴다`, async ({
    page,
    browser,
  }) => {
    // 의료진: 입력 → 처리 → 확인 → 출력
    await staffMakesBooklet(page, example, langName)
    await expect(page.locator('.output-preview article.booklet')).toBeVisible()
    const url = await readQrUrl(page)
    expect(url).toMatch(/\/p\/#.+/)

    // 환자: 다른 기기(360px 휴대폰, 저장소 없음)에서 QR 주소를 연다
    const phone = await browser.newContext({
      viewport: { width: 360, height: 740 },
      isMobile: true,
      hasTouch: true,
    })
    const patient = await phone.newPage()
    await patient.goto(url)

    await expect(patient.locator('.patient-home .patient-card')).toHaveCount(MENU_ORDER.length)
    await expect(patient.locator('html')).toHaveAttribute('lang', lang)
    await expect(patient.locator('.patient-error')).toHaveCount(0)
    // 가로 스크롤 없이 한 화면 폭에 들어온다
    const overflow = await patient.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)

    // 이럴 땐? — 의료진이 넣은 병동 전화와 119로 걸 수 있다
    await openMenu(patient, 'callIf')
    await expect(patient.locator('main a[href="tel:119"]')).toHaveCount(1)
    await expect(patient.locator(`main a[href="tel:${PHONE}"]`)).toHaveCount(1)

    // 다시 보기 — 책자 문장이 보인다
    await patient.goto(url)
    await expect(patient.locator('.patient-home .patient-card')).toHaveCount(MENU_ORDER.length)
    await openMenu(patient, 'review')
    await expect(patient.locator('main')).not.toBeEmpty()

    await phone.close()
  })
}

test('시나리오 2: 정리 API가 한도 초과(429)로 실패하면 입력이 남고, [다시 시도]로 확인 화면까지 간다', async ({
  page,
}) => {
  await mockApi(page, { example: 'ex01', organize: { status: 429 } })
  await page.goto('/')
  const memo = exampleMemo('ex01')
  await page.getByRole('textbox', { name: '교육 메모' }).fill(memo)
  await page.getByRole('radio', { name: '영어 (en)' }).check()
  await page.getByLabel('병동 전화', { exact: true }).fill(PHONE)
  await page.getByRole('button', { name: '책자 만들기' }).click()

  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('textbox', { name: '교육 메모' })).toHaveValue(memo)
  await expect(page.getByRole('radio', { name: '영어 (en)' })).toBeChecked()

  // 서버가 회복되면(나중에 단 route가 먼저 처리) 다시 시도로 이어간다
  await mockApi(page, { example: 'ex01' })
  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '번역 확인' })).toBeVisible()
})

test('시나리오 3: 확인하지 않은 줄이 남으면 출력이 잠기고, 마지막 줄을 확인하면 풀린다', async ({
  page,
}) => {
  await mockApi(page, { example: 'ex01' })
  await page.goto('/')
  await buildToConfirm(page, { example: 'ex01', langName: '영어 (en)', wardPhone: PHONE })

  const rows = sentenceRows(page)
  const last = (await rows.count()) - 1
  await confirmRows(rows, [last])
  await confirmRows(page.locator('tr[data-med-index]'))

  await expect(outputButton(page)).toBeDisabled()
  await expect(lockArea(page)).toContainText('확인 안 한 줄 1개')

  await rows.nth(last).focus()
  await rows.nth(last).press('Enter')
  await expect(outputButton(page)).toBeEnabled()
})

test('시나리오 4: 출력 화면에서 확인으로 돌아가 문장을 다시 보고 다시 출력해도 같은 QR이 나온다', async ({
  page,
}) => {
  await staffMakesBooklet(page, 'ex01', '영어 (en)')
  const first = await readQrUrl(page)

  await page.getByRole('button', { name: '확인으로 돌아가기' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '번역 확인' })).toBeFocused()
  await outputButton(page).click()

  expect(await readQrUrl(page)).toBe(first)
})
