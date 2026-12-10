import { afterEach, describe, expect, it, vi } from 'vitest'
import { MedicationSchema, type MedSource } from '../domain'
import { AI_CALL_TIMEOUT_MS } from '../pipeline/aiClient'
import { parsePrescriptionText } from './fromText'
import type { ParseTextResponse } from './parseTextContract'

const DRUG_LINES = '타이레놀정 1정 1일 3회 5일 아침 식전\n부루펜정 1~2정 필요시'
const PRESCRIPTION = [
  '환자 성명: 홍길동',
  '900101-1234567',
  '보호자 연락: 김민수',
  DRUG_LINES,
].join('\n')
const PATIENT_NAME = '김민수'

const OK_BODY: ParseTextResponse = {
  rows: [
    {
      line: 1,
      productName: '타이레놀정',
      doseText: '1',
      unitText: '정',
      frequencyText: '1일 3회',
      daysText: '5일',
      usageText: '아침 식전',
    },
    { line: 2, productName: '부루펜정', doseText: '1~2정', usageText: '필요시' },
  ],
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubFetch(impl: typeof fetch) {
  const fetchMock = vi.fn<typeof fetch>(impl)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('parsePrescriptionText 요청 본문', () => {
  it('이름·주민번호·칸 이름 줄을 지운 글자만 /api/parse-text에 POST JSON으로 보낸다', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(OK_BODY))

    await parsePrescriptionText(PRESCRIPTION, 'text', PATIENT_NAME)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('/api/parse-text')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    const body = JSON.parse(String(init?.body)) as { text: string }
    expect(Object.keys(body)).toEqual(['text'])
    for (const secret of ['홍길동', '900101', '1234567', '김민수', '성명']) {
      expect(body.text).not.toContain(secret)
    }
    expect(body.text).toBe(DRUG_LINES)
  })
})

describe('parsePrescriptionText 성공 결과', () => {
  it.each<MedSource>(['text', 'pdf'])(
    'source=%s: 200이면 약 표·지운 글자·지운 줄 수를 돌려준다',
    async (source) => {
      stubFetch(async () => jsonResponse(OK_BODY))
      // JS 문자열은 바뀌지 않는 값이라 형식상 확인이다(계획 T9.2 "입력 문자열 불변")
      const input = PRESCRIPTION
      const copy = `${PRESCRIPTION}`

      const result = await parsePrescriptionText(input, source, PATIENT_NAME)

      expect(input).toBe(copy)
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.sourceText).toBe(DRUG_LINES)
      expect(result.removedCount).toBe(3)
      expect(result.meds.map((med) => med.productName)).toEqual(['타이레놀정', '부루펜정'])
      for (const med of result.meds) {
        expect(med.source).toBe(source)
        expect(med.sourceText).toBe(DRUG_LINES)
        expect(MedicationSchema.safeParse(med).success).toBe(true)
      }
      expect(result.meds[0]).toMatchObject({ dose: 1, frequency: 3, days: 5, irregular: false })
      expect(result.meds[1]).toMatchObject({ irregular: true, freeText: '필요시, 1회 1~2정' })
    },
  )

  it('행이 없는 200 응답은 빈 약 표로 성공한다', async () => {
    stubFetch(async () => jsonResponse({ rows: [] }))
    const result = await parsePrescriptionText(DRUG_LINES, 'text')
    expect(result).toEqual({ ok: true, meds: [], sourceText: DRUG_LINES, removedCount: 0 })
  })

  it('200이 아닌 2xx(201)도 성공으로 읽는다', async () => {
    stubFetch(async () => jsonResponse(OK_BODY, 201))
    const result = await parsePrescriptionText(DRUG_LINES, 'text')
    expect(result.ok).toBe(true)
  })
})

describe('parsePrescriptionText 오류 매핑', () => {
  it.each([
    [400, 'badRequest'],
    [403, 'badRequest'],
    [413, 'badRequest'],
    [502, 'aiFailed'],
    [500, 'aiFailed'],
    [404, 'badRequest'],
  ] as const)('상태 %i → %s', async (status, reason) => {
    stubFetch(async () => jsonResponse({ error: 'x' }, status))
    expect(await parsePrescriptionText(DRUG_LINES, 'text')).toEqual({ ok: false, reason })
  })

  it.each<[string, typeof fetch, MedSource, 'aiFailed' | 'network']>([
    [
      '200인데 응답이 스키마 밖이면',
      async () => jsonResponse({ rows: [{ line: 0, productName: 1 }] }),
      'text',
      'aiFailed',
    ],
    [
      '200인데 본문이 JSON이 아니면',
      async () => new Response('<html>oops</html>', { status: 200 }),
      'text',
      'aiFailed',
    ],
    // 스키마를 통과한 응답 행만으로는 변환 예외를 만들 수 없어, 허용 밖 source로 변환 예외를 낸다
    [
      '행이 MedicationSchema를 통과하지 못하면(행 변환 예외)',
      async () => jsonResponse(OK_BODY),
      'bogus' as MedSource,
      'aiFailed',
    ],
    [
      'fetch 예외면',
      async () => {
        throw new TypeError('Failed to fetch')
      },
      'text',
      'network',
    ],
  ])('%s → %s', async (_label, impl, source, reason) => {
    stubFetch(impl)
    expect(await parsePrescriptionText(DRUG_LINES, source)).toEqual({ ok: false, reason })
  })

  it.each([
    ['지운 뒤 빈 글자', '환자 성명: 홍길동\n900101-1234567'],
    ['공백뿐', '   \n  '],
    ['10,001자', '가'.repeat(10_001)],
  ])('%s는 fetch를 부르지 않고 badRequest', async (_label, text) => {
    const fetchMock = stubFetch(async () => jsonResponse(OK_BODY))
    expect(await parsePrescriptionText(text, 'text')).toEqual({ ok: false, reason: 'badRequest' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('parsePrescriptionText 시간 초과·요청 수 초과', () => {
  it('60초 안에 응답이 없으면 timeout이고 다시 보내지 않는다', async () => {
    vi.useFakeTimers()
    // 중단 신호가 올 때까지 끝나지 않는 fetch
    const fetchMock = stubFetch(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          })
        }),
    )

    const pending = parsePrescriptionText(DRUG_LINES, 'text')
    await vi.advanceTimersByTimeAsync(AI_CALL_TIMEOUT_MS)

    expect(await pending).toEqual({ ok: false, reason: 'timeout' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('429면 rateLimited이고 다시 보내지 않는다', async () => {
    const fetchMock = stubFetch(async () => jsonResponse({ error: 'x' }, 429))
    expect(await parsePrescriptionText(DRUG_LINES, 'text')).toEqual({
      ok: false,
      reason: 'rateLimited',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
