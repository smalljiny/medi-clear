// 실사용 e2e(playwright.real.config.ts 전용): mock 없이 실제 /api/*로 의료진 입력 → 처방 읽기 → 정리·번역·역번역 →
// 모든 줄 확인 → 출력 → QR → 환자 화면(360px) → 질문 번역까지 진행한다. 모델 출력은 실행마다 달라 빨강이 나오면 출력이
// 잠겨 실패할 수 있다(#19·#20·#21). 언어별 판정·이유·API 응답 시간은 테스트 결과 폴더의 report.json에 남긴다
import { writeFileSync } from 'node:fs'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { MENU_ORDER, openMenu } from '../patient/support.ts'
import {
  buildToConfirm,
  confirmAll,
  lockArea,
  medRows,
  outputButton,
  sentenceRows,
  summary,
} from '../staff/support/confirmFlow.ts'
import type { ExampleId } from '../staff/support/mockApi.ts'

const PHONE = '02-1234-5678'

const CASES: readonly { example: ExampleId; lang: string; langName: string; question: string }[] = [
  { example: 'ex01', lang: 'en', langName: '영어 (en)', question: 'Can I take a shower today?' },
  { example: 'ex02', lang: 'zh', langName: '중국어 (zh)', question: '我今天可以洗澡吗？' },
  {
    example: 'ex03',
    lang: 'vi',
    langName: '베트남어 (vi)',
    question: 'Hôm nay tôi có thể tắm không?',
  },
  { example: 'ex04', lang: 'th', langName: '태국어 (th)', question: 'วันนี้ฉันอาบน้ำได้ไหม' },
]

interface ApiCall {
  readonly side: 'staff' | 'patient'
  readonly path: string
  readonly status: number
  readonly ms: number
}

/** 출력 화면 QR 이미지를 캔버스에 그려 BarcodeDetector(Chromium)로 읽은 주소 */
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

async function rowTexts(rows: Locator): Promise<string[]> {
  return rows.evaluateAll((els) =>
    els.map((el) => (el as HTMLElement).textContent.replace(/\s+/g, ' ').trim()),
  )
}

/** 빨강·노랑 줄의 판정 이유(줄 aria-describedby가 가리키는 이유 목록) */
async function rowReasons(page: Page): Promise<string[]> {
  return page.locator('tr[data-sentence-id], tr[data-med-index]').evaluateAll((rows) =>
    rows.flatMap((tr) => {
      const ids = tr.getAttribute('aria-describedby')?.split(' ') ?? []
      const head = tr.querySelector('td, th')?.textContent?.trim().slice(0, 40) ?? ''
      return ids
        .map((id) => document.getElementById(id))
        .filter((el): el is HTMLElement => el !== null)
        .map((el) => `${head} → ${el.textContent.replace(/\s+/g, ' ')}`)
    }),
  )
}

/** /api/* 응답 상태와 걸린 시간을 모은다 */
function watchApi(page: Page, side: ApiCall['side'], log: ApiCall[]): void {
  const started = new WeakMap<object, number>()
  page.on('request', (request) => {
    if (request.url().includes('/api/')) started.set(request, Date.now())
  })
  page.on('response', (response) => {
    if (!response.url().includes('/api/')) return
    const begin = started.get(response.request()) ?? Date.now()
    log.push({
      side,
      path: new URL(response.url()).pathname,
      status: response.status(),
      ms: Date.now() - begin,
    })
  })
}

for (const c of CASES) {
  test(`실사용 (${c.lang}): ${c.example} 메모·처방으로 책자를 만들고 환자 화면에서 질문까지`, async ({
    page,
    browser,
  }, testInfo) => {
    const report: Record<string, unknown> = { example: c.example, lang: c.lang }
    const apiLog: ApiCall[] = []
    watchApi(page, 'staff', apiLog)
    try {
      await page.goto('/')
      const begin = Date.now()
      await buildToConfirm(page, {
        example: c.example,
        langName: c.langName,
        wardPhone: PHONE,
        withRx: true,
      })
      report.toConfirmMs = Date.now() - begin
      report.summaryBefore = (await summary(page).textContent()) ?? ''
      report.sentences = await rowTexts(sentenceRows(page))
      report.meds = await rowTexts(medRows(page))
      report.reasons = await rowReasons(page)

      await confirmAll(page)
      report.summaryAfter = (await summary(page).textContent()) ?? ''
      const enabled = await outputButton(page).isEnabled()
      report.outputEnabled = enabled
      if (!enabled) report.lock = (await lockArea(page).textContent()) ?? ''
      expect(enabled, `출력 잠김: ${String(report.lock)}`).toBe(true)

      await outputButton(page).click()
      await expect(page.getByRole('heading', { level: 1, name: '출력' })).toBeFocused()
      const url = await readQrUrl(page)
      report.qrUrlLength = url.length

      const phone = await browser.newContext({
        viewport: { width: 360, height: 740 },
        isMobile: true,
        hasTouch: true,
      })
      const patient = await phone.newPage()
      watchApi(patient, 'patient', apiLog)
      await patient.goto(url)
      await expect(patient.locator('.patient-home .patient-card')).toHaveCount(MENU_ORDER.length)
      await expect(patient.locator('html')).toHaveAttribute('lang', c.lang)
      await openMenu(patient, 'review')
      report.patientReview = ((await patient.locator('main').textContent()) ?? '').slice(0, 2000)

      await patient.goto(url)
      await openMenu(patient, 'question')
      await patient.locator('.patient-question__input').fill(c.question)
      await patient.locator('.patient-question__submit').click()
      const korean = patient.locator('.patient-question__result .patient-question__ko').first()
      await expect(korean).toBeVisible()
      report.question = { asked: c.question, ko: (await korean.textContent()) ?? '' }
      await phone.close()
      report.result = 'completed'
    } catch (error) {
      report.result = 'failed'
      report.error = String(error).slice(0, 800)
      throw error
    } finally {
      const path = testInfo.outputPath('report.json')
      writeFileSync(path, JSON.stringify({ ...report, apiLog }, null, 2))
      await testInfo.attach('report', { path, contentType: 'application/json' })
    }
  })
}
