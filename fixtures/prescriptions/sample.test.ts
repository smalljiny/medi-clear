// @vitest-environment node
// 예시 처방전 PDF로 글자 추출(P3)·개인정보 미전송(P4)·약 표 결과(P5)를 고정한다
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createParseTextHandler } from '../../api/parse-text.ts'
import { parsePrescriptionText } from '../../src/prescription/fromText.ts'
import { ParseTextResponseSchema } from '../../src/prescription/parseTextContract.ts'
import { extractPdfText, type PdfLoader } from '../../src/prescription/pdf.ts'
import { redact } from '../../src/prescription/redact.ts'
import openAiMockBody from './parse-text.mock.json'
import expectedMeds from './sample.expected.json'

const FIXTURE_DIR = import.meta.dirname
const PDFJS_DIR = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))

// 예시 PDF 생성 스크립트(scripts/make-prescription-fixtures.ts)의 가상 환자 값
const PATIENT_NAME = '김가명'
const PATIENT_ID_MASKED = '900101-1******'
const PATIENT_ID_FRONT = '900101'
// 같은 «성명» 칸 규칙으로 지워지는 처방 의료인 이름
const PRESCRIBER_NAME = '이가상'

// 약 4행의 제품명·1회량·횟수·일수(생성 스크립트 ROWS와 같은 값)
const SAMPLE_ROWS = [
  { productName: '노바스크정5밀리그램', dose: '1정', frequency: '1', days: '14' },
  { productName: '넥시움정20밀리그램', dose: '1정', frequency: '1', days: '14' },
  { productName: '다이아벡스정500밀리그램', dose: '1정', frequency: '2', days: '14' },
  { productName: '타이레놀정500밀리그램', dose: '1정', frequency: '3', days: '5' },
] as const

// Node용 로더: 한국어 CID 글꼴을 읽도록 cMap·표준 글꼴 경로를 준다(경로는 '/'로 끝나야 한다)
const nodePdfLoader: PdfLoader = (data) =>
  getDocument({
    data,
    cMapUrl: `${join(PDFJS_DIR, 'cmaps')}/`,
    cMapPacked: true,
    standardFontDataUrl: `${join(PDFJS_DIR, 'standard_fonts')}/`,
  }).promise

function fixtureFile(name: string): File {
  const bytes = readFileSync(join(FIXTURE_DIR, name))
  return new File([new Uint8Array(bytes)], name, { type: 'application/pdf' })
}

async function extractSample(): Promise<string> {
  const result = await extractPdfText(fixtureFile('sample.pdf'), nodePdfLoader)
  if (!result.ok) throw new Error(`sample.pdf 추출 실패: ${result.reason}`)
  return result.text
}

// 추출 결과는 바뀌지 않는 문자열이라 한 번만 추출해 모든 테스트가 같이 쓴다
let samplePromise: Promise<string> | undefined
const sampleText = (): Promise<string> => {
  samplePromise ??= extractSample()
  return samplePromise
}

const PERSONAL_STRINGS = [PATIENT_NAME, PATIENT_ID_MASKED, PATIENT_ID_FRONT, PRESCRIBER_NAME]

// 요청 본문에 환자 이름·번호와 의료인 이름 문자열이 없는지 확인한다
function expectNoPatientData(body: string): void {
  for (const personal of PERSONAL_STRINGS) {
    expect(body).not.toContain(personal)
  }
}

// 요청 본문은 문자열이어야 한다. 스트림 등이면 '[object …]'가 되어 검사가 빈 통과하므로 막는다
function bodyText(init: RequestInit | undefined): string {
  const body = init?.body
  if (typeof body !== 'string') throw new Error('요청 본문이 문자열이 아닙니다')
  return body
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sample.pdf 글자 추출 (P3)', () => {
  it('약 4행이 제품명·1회량·횟수·일수를 순서대로 담은 한 줄로 나온다', async () => {
    const lines = (await sampleText()).split('\n')
    for (const row of SAMPLE_ROWS) {
      const line = lines.find((candidate) => candidate.startsWith(row.productName))
      expect(line, row.productName).toBeDefined()
      expect(line?.split(' ').slice(0, 4)).toEqual([
        row.productName,
        row.dose,
        row.frequency,
        row.days,
      ])
    }
  })

  it('제품명이 조각 사이 공백 없이 그대로 나온다 (G18)', async () => {
    const text = await sampleText()
    for (const { productName } of SAMPLE_ROWS) {
      expect(text).toContain(productName)
    }
    // 낱말 사이 공백은 남는다
    expect(text).toContain('아침 저녁 식후')
    expect(text).toContain('통증 시 필요시')
  })

  it('scanned.pdf(글자 레이어 없음)는 notTextPdf로 거절한다', async () => {
    expect(await extractPdfText(fixtureFile('scanned.pdf'), nodePdfLoader)).toEqual({
      ok: false,
      reason: 'notTextPdf',
    })
  })
})

describe('parse-text.mock.json', () => {
  it('rows의 line이 지운 뒤 글자에서 그 제품명이 든 줄을 가리킨다', async () => {
    // Responses API 모양: output[].content[].output_text. 모델 출력은 빈 칸이 null이라 지운 뒤 계약으로 검증한다
    const text = openAiMockBody.output[0]?.content[0]?.text ?? ''
    const output = JSON.parse(text) as { rows: Array<Record<string, unknown>> }
    const { rows } = ParseTextResponseSchema.parse({
      rows: output.rows.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)),
      ),
    })
    const redactedLines = redact(await sampleText(), PATIENT_NAME).text.split(/\r\n|\r|\n/)
    expect(rows.map((row) => row.productName)).toEqual(SAMPLE_ROWS.map((row) => row.productName))
    for (const row of rows) {
      expect(redactedLines[row.line - 1]).toContain(row.productName)
    }
  })
})

describe('sample.pdf → 약 표 전 과정 (P4·P5)', () => {
  // 클라이언트 fetch를 실제 서버 처리기로 보내고, 처리기의 OpenAI 호출은 mock 응답으로 받는다
  function routeFetchToHandler(): { clientBodies: string[]; openAiBodies: string[] } {
    const clientBodies: string[] = []
    const openAiBodies: string[] = []
    const openAiMock: typeof fetch = async (_input, init) => {
      openAiBodies.push(bodyText(init))
      return new Response(JSON.stringify(openAiMockBody), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    const handler = createParseTextHandler({
      fetchImpl: openAiMock,
      env: { OPENAI_API_KEY: 'test-key', OPENAI_MODEL: 'test-model' },
    })
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      clientBodies.push(bodyText(init))
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
      return handler(new Request(url, init))
    })
    return { clientBodies, openAiBodies }
  }

  it('mock OpenAI 응답으로 만든 약 표가 sample.expected.json과 같다', async () => {
    const { clientBodies, openAiBodies } = routeFetchToHandler()
    const raw = await sampleText()
    // 지우기 전 원문에 개인정보가 실제로 있어야 아래 미전송 검사가 의미를 가진다
    for (const personal of PERSONAL_STRINGS) {
      expect(raw).toContain(personal)
    }
    const result = await parsePrescriptionText(raw, 'pdf', PATIENT_NAME)
    if (!result.ok) throw new Error(`약 표 만들기 실패: ${result.reason}`)

    expect(result.meds.map(({ sourceText: _sourceText, ...rest }) => rest)).toEqual(expectedMeds)
    for (const med of result.meds) {
      expect(med.sourceText).toBe(result.sourceText)
    }
    // 성명·주민등록번호 줄과 처방 의료인 성명 줄
    expect(result.removedCount).toBeGreaterThanOrEqual(2)
    expectNoPatientData(result.sourceText)

    expect(clientBodies).toHaveLength(1)
    expect(openAiBodies).toHaveLength(1)
    // 두 본문이 지운 뒤 처방 글자를 실제로 담았는지 확인한다(OpenAI 쪽은 줄 번호가 붙음)
    expect(JSON.parse(clientBodies[0] ?? '')).toEqual({ text: result.sourceText })
    expect(openAiBodies[0]).toContain('6: 노바스크정5밀리그램')
    for (const body of [...clientBodies, ...openAiBodies]) {
      expectNoPatientData(body)
    }
  })
})
