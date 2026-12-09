// 예시 처방전 PDF 2종을 만든다: `node scripts/make-prescription-fixtures.ts`
// - fixtures/prescriptions/sample.pdf: 처방전 서식(별지 제9호) 모양, 글자 레이어 있음
// - fixtures/prescriptions/scanned.pdf: 같은 화면의 그림 한 장, 글자 레이어 없음
// 환자·의료기관·의료인은 모두 가상 자료다. 주민등록번호는 뒤 7자리 중 6자리를 가린다.
// Node 내장 타입 제거로 실행하므로 지울 수 있는 문법만 쓴다.
// Chromium이 없으면 먼저 `npx playwright install chromium`을 실행한다.

import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium } from '@playwright/test'

interface PrescriptionRow {
  readonly productName: string
  readonly doseText: string
  readonly frequencyText: string
  readonly daysText: string
  readonly usageText: string
}

const ROOT = join(import.meta.dirname, '..')
const OUT_DIR = join(ROOT, 'fixtures', 'prescriptions')
const FONT_DIR = join(ROOT, 'node_modules', '@fontsource', 'ibm-plex-sans-kr')
const FONT_FAMILY = 'IBM Plex Sans KR'

// A4(210×297mm)를 96dpi로 옮긴 화면 크기
const PAGE_VIEWPORT = { width: 794, height: 1123 }
const SCREENSHOT_SCALE = 2

const PATIENT_NAME = '김가명'
const PATIENT_ID_MASKED = '900101-1******'

// 예시 세트 제품. 식후·식전을 섞고 필요시 1행을 둔다. «공복»·«자기 전»은 쓰지 않는다.
const ROWS: readonly PrescriptionRow[] = [
  {
    productName: '노바스크정5밀리그램',
    doseText: '1정',
    frequencyText: '1',
    daysText: '14',
    usageText: '아침 식후',
  },
  {
    productName: '넥시움정20밀리그램',
    doseText: '1정',
    frequencyText: '1',
    daysText: '14',
    usageText: '아침 식전',
  },
  {
    productName: '다이아벡스정500밀리그램',
    doseText: '1정',
    frequencyText: '2',
    daysText: '14',
    usageText: '아침 저녁 식후',
  },
  {
    productName: '타이레놀정500밀리그램',
    doseText: '1정',
    frequencyText: '3',
    daysText: '5',
    usageText: '통증 시 필요시',
  },
]

const STYLE = `
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #fff; color: #111; }
  body { font-family: '${FONT_FAMILY}', sans-serif; font-weight: 400; font-size: 12px; }
  .sheet { width: 794px; padding: 48px 56px; }
  .form-no { font-size: 10px; margin: 0 0 8px; }
  h1 { font-size: 26px; font-weight: 400; text-align: center; letter-spacing: 12px; margin: 0 0 4px; }
  .note { text-align: center; font-size: 10px; margin: 0 0 16px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th, td { border: 1px solid #333; padding: 8px 6px; vertical-align: middle; }
  th { font-weight: 400; background: #f1f1f1; }
  .meds td { text-align: center; }
  .meds td.name, .meds td.usage { text-align: left; }
`

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function medicationRowHtml(row: PrescriptionRow): string {
  return `<tr>
    <td class="name">${escapeHtml(row.productName)}</td>
    <td>${escapeHtml(row.doseText)}</td>
    <td>${escapeHtml(row.frequencyText)}</td>
    <td>${escapeHtml(row.daysText)}</td>
    <td class="usage">${escapeHtml(row.usageText)}</td>
  </tr>`
}

function formBodyHtml(): string {
  return `<div class="sheet">
  <p class="form-no">[별지 제9호서식]</p>
  <h1>처방전</h1>
  <p class="note">예시용 가상 처방전입니다. 실제 환자·의료기관 정보가 아닙니다.</p>
  <table class="head">
    <tr>
      <th>교부 연월일 및 번호</th><td>2026년 12월 9일 제 00001호</td>
      <th>의료기관 명칭</th><td>가나다의원</td>
    </tr>
    <tr>
      <th>성명</th><td>${escapeHtml(PATIENT_NAME)}</td>
      <th>주민등록번호</th><td>${escapeHtml(PATIENT_ID_MASKED)}</td>
    </tr>
    <tr>
      <th>처방 의료인의 성명</th><td>이가상</td>
      <th>면허종별</th><td>의사</td>
    </tr>
  </table>
  <table class="meds">
    <tr>
      <th>처방 의약품의 명칭</th><th>1회 투약량</th><th>1일 투여횟수</th><th>총 투약일수</th><th>용법</th>
    </tr>
    ${ROWS.map(medicationRowHtml).join('\n    ')}
  </table>
  <table class="foot">
    <tr><th>사용기간</th><td>교부일부터 7일간</td></tr>
    <tr><th>조제 시 참고사항</th><td>없음</td></tr>
  </table>
</div>`
}

// "U+ac00-d7a3" 또는 "U+4??" 같은 조각 하나를 [시작, 끝] 코드 포인트로 바꾼다
function parseUnicodeRange(part: string): readonly [number, number] {
  const body = part.trim().replace(/^U\+/i, '')
  const [startText = '', endText] = body.split('-')
  const range: readonly [number, number] =
    endText !== undefined
      ? [Number.parseInt(startText, 16), Number.parseInt(endText, 16)]
      : [
          Number.parseInt(startText.replaceAll('?', '0'), 16),
          Number.parseInt(startText.replaceAll('?', 'f'), 16),
        ]
  if (Number.isNaN(range[0]) || Number.isNaN(range[1])) {
    throw new Error(`Unreadable unicode-range part: ${part}`)
  }
  return range
}

function rangeCovers(unicodeRange: string, codePoints: ReadonlySet<number>): boolean {
  const ranges = unicodeRange.split(',').map(parseUnicodeRange)
  for (const codePoint of codePoints) {
    if (ranges.some(([start, end]) => codePoint >= start && codePoint <= end)) {
      return true
    }
  }
  return false
}

// 문서에 쓰인 글자를 덮는 400 굵기 woff2 조각만 base64 @font-face로 넣는다
function embeddedFontCss(text: string): string {
  const codePoints = new Set(Array.from(text, (char) => char.codePointAt(0) ?? 0))
  const css = readFileSync(join(FONT_DIR, '400.css'), 'utf8')
  const faces: string[] = []
  for (const match of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const block = match[1] ?? ''
    const fileName = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(block)?.[1]
    const unicodeRange = /unicode-range:\s*([^;]+);/.exec(block)?.[1]
    if (fileName === undefined || unicodeRange === undefined) {
      continue
    }
    if (!rangeCovers(unicodeRange, codePoints)) {
      continue
    }
    const base64 = readFileSync(join(FONT_DIR, 'files', fileName)).toString('base64')
    faces.push(`@font-face {
  font-family: '${FONT_FAMILY}';
  font-style: normal;
  font-weight: 400;
  src: url(data:font/woff2;base64,${base64}) format('woff2');
  unicode-range: ${unicodeRange};
}`)
  }
  if (faces.length === 0) {
    throw new Error(`No ${FONT_FAMILY} font subset covers the form text`)
  }
  return faces.join('\n')
}

function htmlDocument(style: string, body: string): string {
  return `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><style>${style}</style></head>
<body>${body}</body>
</html>`
}

function sampleHtml(): string {
  const body = formBodyHtml()
  // 마크업·CSS 글자까지 넉넉히 넣어 조각을 고른다(빠지는 조각 없이 파일만 조금 커짐)
  return htmlDocument(`${embeddedFontCss(`${body}${STYLE}`)}\n${STYLE}`, body)
}

function scannedHtml(pngBase64: string): string {
  const style = `
  @page { size: A4; margin: 0; }
  html, body { margin: 0; background: #fff; }
  img { display: block; width: 794px; }
`
  return htmlDocument(style, `<img src="data:image/png;base64,${pngBase64}">`)
}

async function main(): Promise<void> {
  const samplePath = join(OUT_DIR, 'sample.pdf')
  const scannedPath = join(OUT_DIR, 'scanned.pdf')
  mkdirSync(dirname(samplePath), { recursive: true })

  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({
      viewport: PAGE_VIEWPORT,
      deviceScaleFactor: SCREENSHOT_SCALE,
    })
    await page.setContent(sampleHtml(), { waitUntil: 'load' })
    // tsconfig.node.json에 DOM 타입이 없으므로 브라우저 쪽 식은 문자열로 넘긴다
    await page.evaluate('document.fonts.ready.then(() => true)')
    await page.pdf({ path: samplePath, format: 'A4', printBackground: true })

    // 뷰포트(A4 한 쪽)만 찍어 scanned.pdf가 항상 1쪽이 되게 한다
    const png = await page.screenshot({ fullPage: false, type: 'png' })
    await page.setContent(scannedHtml(png.toString('base64')), { waitUntil: 'load' })
    await page.pdf({ path: scannedPath, format: 'A4', printBackground: true })
  } finally {
    await browser.close()
  }
}

await main()
