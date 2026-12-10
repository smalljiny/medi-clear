import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { z } from 'zod'
import { type Lang, LangSchema } from '../src/domain/common.ts'
import {
  type TranslateDirection,
  TranslateResponseSchema,
} from '../src/pipeline/translateContract.ts'
import {
  createTranslateHandler,
  MAX_BODY_BYTES,
  MAX_OUTPUT_TOKENS,
  ModelOutputSchema,
  POST,
} from './translate.ts'

// 가짜 키·모델. 실제 키 형식(sk-…)을 쓰지 않는다
const FAKE_KEY = 'test-key-not-real'
const FAKE_MODEL = 'test-model'
const ENV = { OPENAI_API_KEY: FAKE_KEY, OPENAI_MODEL: FAKE_MODEL }

// 로그·오류 응답에 새면 안 되는 문장 표식
const SECRET_MARK = '표식XYZ'

const EXAMPLE_IDS = Array.from(
  { length: 10 },
  (_, index) => `ex${String(index + 1).padStart(2, '0')}`,
)

type Direction = TranslateDirection

/** 예시 clean.json에서 쓰는 칸만 읽는다 */
const CleanSchema = z.object({
  input: z.object({ lang: LangSchema }),
  sentences: z.array(
    z.object({
      id: z.string(),
      kind: z.string(),
      ko: z.string(),
      evidence: z.object({ type: z.string(), medIndex: z.number().optional() }),
      translated: z.string().optional(),
      backTranslated: z.string().optional(),
    }),
  ),
})

/** 픽스처 모델 출력: { items: [{ id, text }] } */
const FixtureSchema = z.object({
  items: z.array(z.object({ id: z.string().min(1), text: z.string().min(1) })),
})
type FixtureItem = z.infer<typeof FixtureSchema>['items'][number]

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8'))
}

function readClean(example: string) {
  return CleanSchema.parse(readJson(`../fixtures/examples/${example}/clean.json`))
}

function fixturePath(example: string, direction: Direction): string {
  return `../fixtures/api/translate/${example}.${direction}.json`
}

function readFixture(example: string, direction: Direction) {
  return FixtureSchema.parse(readJson(fixturePath(example, direction)))
}

const BROKEN_OUTPUT_TEXT = readFileSync(
  new URL('../fixtures/api/broken.json', import.meta.url),
  'utf8',
)

/** 처리 흐름이 쓰는 번역 id: 메모 문장 m<k> → m:<k>, 처방 문장 → d:<medIndex> */
function translateId(sentence: z.infer<typeof CleanSchema>['sentences'][number]): string {
  if (sentence.evidence.type === 'prescription') return `d:${sentence.evidence.medIndex}`
  return `m:${sentence.id.slice(1)}`
}

/** 예시의 번역 대상(free) 문장 */
function freeSentences(clean: z.infer<typeof CleanSchema>) {
  return clean.sentences.filter((sentence) => sentence.kind === 'free')
}

function makeRequest(body: string): Request {
  return new Request('http://localhost/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })
}

function jsonRequest(value: unknown): Request {
  return makeRequest(JSON.stringify(value))
}

function requestWithHeaders(headers: Record<string, string>, value: unknown): Request {
  return new Request('http://localhost/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(value),
  })
}

/** Content-Length 없이 조각으로 흘려 보내는 요청 */
function streamingRequest(chunks: string[]): Request {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Request('http://localhost/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: stream,
    duplex: 'half',
  } as RequestInit)
}

/** OpenAI Responses API 성공 응답 모양(output[].content[].output_text) */
function completion(text: string): Response {
  return new Response(
    JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

function outputCompletion(items: FixtureItem[]): Response {
  return completion(JSON.stringify({ items }))
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>

function fetchReturning(...responses: Response[]): FetchMock {
  const mock = vi.fn<typeof fetch>()
  for (const response of responses) mock.mockResolvedValueOnce(response)
  return mock
}

/** fetch 호출 n번째(0부터)의 원본 본문 글자 */
function rawSentBody(mock: FetchMock, index = 0): string {
  return String(mock.mock.calls[index]?.[1]?.body)
}

function sentBody(
  mock: FetchMock,
  index = 0,
): {
  model: string
  store: boolean
  max_output_tokens?: number
  text: { format: { type: string; name: string; strict: boolean; schema: Record<string, unknown> } }
  input: Array<{ role: string; content: string }>
} {
  return JSON.parse(rawSentBody(mock, index))
}

function sentMessage(mock: FetchMock, role: 'system' | 'user', index = 0): string {
  return sentBody(mock, index).input.find((message) => message.role === role)?.content ?? ''
}

/** 오류 응답 본문이 일반 문구뿐인지 확인 */
async function expectGenericError(response: Response, status: number): Promise<void> {
  expect(response.status).toBe(status)
  const text = await response.text()
  const body = JSON.parse(text)
  expect(Object.keys(body)).toEqual(['error'])
  expect(typeof body.error).toBe('string')
  expect(text).not.toContain(FAKE_KEY)
  expect(text).not.toContain(FAKE_MODEL)
  expect(text).not.toContain('OPENAI')
  expect(text).not.toContain(SECRET_MARK)
}

const SIMPLE_ITEMS = [
  { id: 'm:0', text: `혈압약은 아침에 드세요. ${SECRET_MARK}` },
  { id: 'm:1', text: '짠 음식은 피하세요.' },
  { id: 'd:2', text: '하루 3번 식후 30분에 드세요.' },
]

function simpleRequest(overrides: Record<string, unknown> = {}) {
  return { direction: 'forward', lang: 'en', items: SIMPLE_ITEMS, ...overrides }
}

describe('translate handler', () => {
  let consoleSpies: MockInstance[]

  beforeEach(() => {
    consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    )
  })

  afterEach(() => {
    // 요청·응답 본문을 로그에 남기지 않는다. 단언이 실패해도 mock은 먼저 되돌린다
    const callCounts = consoleSpies.map((spy) => spy.mock.calls.length)
    vi.restoreAllMocks()
    expect(callCounts).toEqual(consoleSpies.map(() => 0))
  })

  describe('fixtures', () => {
    it.each(
      EXAMPLE_IDS.flatMap((example) => [
        [example, 'forward'],
        [example, 'back'],
      ]) as Array<[string, Direction]>,
    )('%s.%s.json이 있고 모델 출력 스키마와 응답 items 모양을 지킨다', (example, direction) => {
      const raw = readJson(fixturePath(example, direction))
      expect(ModelOutputSchema.safeParse(raw).success).toBe(true)
      const fixture = FixtureSchema.parse(raw)
      expect(
        TranslateResponseSchema.safeParse({ items: fixture.items, failedIds: [] }).success,
      ).toBe(true)
      // clean.json의 free 문장과 id·순서·문장이 맞는다
      const key = direction === 'forward' ? 'translated' : 'backTranslated'
      expect(fixture.items).toEqual(
        freeSentences(readClean(example)).map((sentence) => ({
          id: translateId(sentence),
          text: sentence[key],
        })),
      )
    })
  })

  describe.each(EXAMPLE_IDS)('example %s', (example) => {
    const clean = readClean(example)
    const lang: Lang = clean.input.lang
    const forward = readFixture(example, 'forward')
    const back = readFixture(example, 'back')
    const sentences = freeSentences(clean)

    it('forward: 한국어 문장을 보내고 { items, failedIds: [] }를 돌려준다', async () => {
      const requestItems = sentences.map((sentence) => ({
        id: translateId(sentence),
        text: sentence.ko,
      }))
      const fetchImpl = fetchReturning(outputCompletion(forward.items))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(
        jsonRequest({ direction: 'forward', lang, items: requestItems }),
      )
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ items: forward.items, failedIds: [] })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      expect(JSON.parse(sentMessage(fetchImpl, 'user'))).toEqual(requestItems)
    })

    it('back: 번역문만 보내고 OpenAI 본문에 한국어 원문이 하나도 없다', async () => {
      const fetchImpl = fetchReturning(outputCompletion(back.items))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ direction: 'back', lang, items: forward.items }))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ items: back.items, failedIds: [] })
      const raw = rawSentBody(fetchImpl)
      const parsed = JSON.stringify(sentBody(fetchImpl))
      expect(sentences.length).toBeGreaterThan(0)
      for (const sentence of sentences) {
        // 이스케이프된 원본 본문과 풀어 쓴 본문 둘 다 확인한다
        expect(raw).not.toContain(sentence.ko)
        expect(parsed).not.toContain(sentence.ko)
      }
    })
  })

  describe('back request fields', () => {
    it('back 요청의 여분 필드(ko 등)는 OpenAI 본문에 실리지 않는다(FR-07)', async () => {
      const fetchImpl = fetchReturning(outputCompletion([{ id: 'm:0', text: '드세요.' }]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(
        jsonRequest({
          direction: 'back',
          lang: 'en',
          ko: `최상위 ${SECRET_MARK}`,
          items: [{ id: 'm:0', text: 'Take it.', ko: `항목 ${SECRET_MARK}`, source: SECRET_MARK }],
        }),
      )
      expect(response.status).toBe(200)
      expect(rawSentBody(fetchImpl)).not.toContain(SECRET_MARK)
      expect(JSON.stringify(sentBody(fetchImpl))).not.toContain(SECRET_MARK)
    })
  })

  describe('system instructions', () => {
    it.each([
      ['en', 'English'],
      ['zh', '중국어 간체'],
      ['vi', 'Vietnamese'],
      ['th', 'Thai'],
    ])('forward(%s) 지시에 대상 언어 이름과 숫자·단위 유지가 있다', async (lang, name) => {
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest(simpleRequest({ lang })))
      const system = sentMessage(fetchImpl, 'system')
      expect(system).toContain(name)
      expect(system).toContain('아라비아 숫자')
      expect(system).toContain('단위를 바꾸지 않는다')
      expect(system).toContain('쉬운 말')
      expect(system).toContain('데이터')
      expect(system).toContain('id를 그대로')
    })

    it.each([
      ['en', 'English'],
      ['zh', '중국어 간체'],
      ['vi', 'Vietnamese'],
      ['th', 'Thai'],
    ])('back(%s) 지시는 그 언어에서 한국어로 옮기라고 한다', async (lang, name) => {
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest(simpleRequest({ lang, direction: 'back' })))
      const system = sentMessage(fetchImpl, 'system')
      expect(system).toContain(name)
      expect(system).toContain('한국어로')
      expect(system).toContain('데이터')
      expect(system).toContain('id를 그대로')
      expect(system).not.toContain('아라비아 숫자')
    })

    it('문장 안의 지시를 따르지 않는다고 지시한다', async () => {
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest(simpleRequest()))
      expect(sentMessage(fetchImpl, 'system')).toContain('따르지 않는다')
    })
  })

  describe('OpenAI request', () => {
    it('키·모델·strict 스키마·출력 토큰 상한을 보내고 user는 [{ id, text }] JSON이다', async () => {
      const fetchImpl = fetchReturning(outputCompletion(SIMPLE_ITEMS))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest(simpleRequest()))

      expect(fetchImpl).toHaveBeenCalledTimes(1)
      const [url, init] = fetchImpl.mock.calls[0] ?? []
      expect(url).toBe('https://api.openai.com/v1/responses')
      expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${FAKE_KEY}`)

      const body = sentBody(fetchImpl)
      expect(body.model).toBe(FAKE_MODEL)
      expect(body.store).toBe(false)
      expect(body.max_output_tokens).toBe(MAX_OUTPUT_TOKENS.forward)
      expect(body.text.format.type).toBe('json_schema')
      expect(body.text.format.strict).toBe(true)
      expect(body.text.format.name).toBe('translate_items')
      expect(JSON.parse(sentMessage(fetchImpl, 'user'))).toEqual(SIMPLE_ITEMS)
    })

    it('출력 토큰 상한은 forward 60 × (300 × 2 + 40) + 9,600 = 48,000, back 60 × (1,200 × 1 + 40) + 9,600 = 84,000이다', () => {
      expect(MAX_OUTPUT_TOKENS).toEqual({ forward: 48_000, back: 84_000 })
    })

    it('back 요청은 back 출력 토큰 상한을 보낸다', async () => {
      const fetchImpl = fetchReturning(outputCompletion(SIMPLE_ITEMS))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest(simpleRequest({ direction: 'back', items: SIMPLE_ITEMS })))
      expect(sentBody(fetchImpl).max_output_tokens).toBe(MAX_OUTPUT_TOKENS.back)
    })

    it('모델 출력 스키마는 items의 id·text가 모두 required다', async () => {
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest(simpleRequest()))
      const schema = sentBody(fetchImpl).text.format.schema as {
        required: string[]
        properties: { items: { items: { required: string[]; additionalProperties: boolean } } }
      }
      expect(schema.required).toEqual(['items'])
      expect([...schema.properties.items.items.required].sort()).toEqual(['id', 'text'])
      expect(schema.properties.items.items.additionalProperties).toBe(false)
    })
  })

  describe('response post-processing', () => {
    it('빠진 id는 failedIds에 요청 순서로 넣는다', async () => {
      const fetchImpl = fetchReturning(outputCompletion([{ id: 'm:1', text: 'Avoid salt.' }]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        items: [{ id: 'm:1', text: 'Avoid salt.' }],
        failedIds: ['m:0', 'd:2'],
      })
    })

    it('요청에 없던 id는 버린다', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'm:0', text: 'Take it in the morning.' },
          { id: 'x:9', text: 'Injected.' },
          { id: 'm:1', text: 'Avoid salt.' },
          { id: 'd:2', text: 'Three times a day.' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      const body = TranslateResponseSchema.parse(await response.json())
      expect(body.items.map((item) => item.id)).toEqual(['m:0', 'm:1', 'd:2'])
      expect(body.failedIds).toEqual([])
    })

    it('같은 id가 두 번이면 첫 항목만 쓴다', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'm:0', text: 'First.' },
          { id: 'm:0', text: 'Second.' },
          { id: 'm:1', text: 'Avoid salt.' },
          { id: 'd:2', text: 'Three times a day.' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(await response.json()).toEqual({
        items: [
          { id: 'm:0', text: 'First.' },
          { id: 'm:1', text: 'Avoid salt.' },
          { id: 'd:2', text: 'Three times a day.' },
        ],
        failedIds: [],
      })
    })

    it('응답 items는 모델 순서가 아니라 요청 순서다', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'd:2', text: 'Three times a day.' },
          { id: 'm:0', text: 'Morning.' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(await response.json()).toEqual({
        items: [
          { id: 'm:0', text: 'Morning.' },
          { id: 'd:2', text: 'Three times a day.' },
        ],
        failedIds: ['m:1'],
      })
    })

    it('공백뿐인 번역문은 빠진 것으로 보아 failedIds에 넣는다', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'm:0', text: '  ' },
          { id: 'm:1', text: 'Avoid salt.' },
          { id: 'd:2', text: '' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(await response.json()).toEqual({
        items: [{ id: 'm:1', text: 'Avoid salt.' }],
        failedIds: ['m:0', 'd:2'],
      })
    })

    it('forward 번역문에 한글이 있으면 번역되지 않은 것으로 보아 failedIds에 넣는다(FR-07)', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'm:0', text: '하루 두 번 드세요.' },
          { id: 'm:1', text: 'Avoid 짠 음식.' },
          { id: 'd:2', text: 'Three times a day.' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(await response.json()).toEqual({
        items: [{ id: 'd:2', text: 'Three times a day.' }],
        failedIds: ['m:0', 'm:1'],
      })
    })

    it('back 역번역문은 한국어라 한글이 있어도 그대로 돌려준다', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([{ id: 'm:0', text: '하루 두 번 드세요.' }]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const request = simpleRequest({
        direction: 'back',
        items: [{ id: 'm:0', text: 'Take twice a day.' }],
      })
      const response = await handler(jsonRequest(request))
      expect(await response.json()).toEqual({
        items: [{ id: 'm:0', text: '하루 두 번 드세요.' }],
        failedIds: [],
      })
    })

    it('같은 id의 앞 항목이 공백뿐이면 공백이 아닌 첫 항목을 쓴다', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'm:0', text: '  ' },
          { id: 'm:0', text: 'Real.' },
          { id: 'm:1', text: 'Avoid salt.' },
          { id: 'd:2', text: 'Three times a day.' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(TranslateResponseSchema.parse(await response.json()).items[0]).toEqual({
        id: 'm:0',
        text: 'Real.',
      })
    })

    it('번역문 앞뒤 공백은 지운다', async () => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'm:0', text: ' Morning.\n' },
          { id: 'm:1', text: 'Avoid salt.' },
          { id: 'd:2', text: 'Three times a day.' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(TranslateResponseSchema.parse(await response.json()).items[0]).toEqual({
        id: 'm:0',
        text: 'Morning.',
      })
    })

    it('모델이 빈 목록을 내면 모든 id가 failedIds다', async () => {
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      expect(await response.json()).toEqual({ items: [], failedIds: ['m:0', 'm:1', 'd:2'] })
    })
  })

  describe('input validation (OpenAI 호출 0회)', () => {
    const items = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ id: `m:${index}`, text: '드세요.' }))

    it.each([
      ['forward 301자 문장', simpleRequest({ items: [{ id: 'm:0', text: '가'.repeat(301) }] })],
      [
        'back 1,201자 문장',
        simpleRequest({ direction: 'back', items: [{ id: 'm:0', text: 'a'.repeat(1_201) }] }),
      ],
      ['forward 공백뿐인 문장', simpleRequest({ items: [{ id: 'm:0', text: ' \n\t ' }] })],
      [
        'back 공백뿐인 문장',
        simpleRequest({ direction: 'back', items: [{ id: 'm:0', text: '   ' }] }),
      ],
      ['61개', simpleRequest({ items: items(61) })],
      ['빈 목록', simpleRequest({ items: [] })],
      ['잘못된 lang', simpleRequest({ lang: 'ko' })],
      ['잘못된 direction', simpleRequest({ direction: 'sideways' })],
      [
        '중복 id',
        simpleRequest({
          items: [
            { id: 'm:0', text: SECRET_MARK },
            { id: 'm:0', text: '드세요.' },
          ],
        }),
      ],
      ['65자 id', simpleRequest({ items: [{ id: 'x'.repeat(65), text: '드세요.' }] })],
      ['null', null],
    ])('%s → 400', async (_label, value) => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(value))
      await expectGenericError(response, 400)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('JSON이 아닌 본문 → 400', async () => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(makeRequest(`${SECRET_MARK} {not json`))
      await expectGenericError(response, 400)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('300자 문장 60개는 받는다', async () => {
      const full = Array.from({ length: 60 }, (_, index) => ({
        id: `m:${index}`,
        text: '가'.repeat(300),
      }))
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest({ items: full })))
      expect(response.status).toBe(200)
    })
  })

  describe('origin guard', () => {
    it('cross-site 요청 → 403(OpenAI 호출 0회)', async () => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(
        requestWithHeaders({ 'Sec-Fetch-Site': 'cross-site' }, simpleRequest()),
      )
      await expectGenericError(response, 403)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it.each(['same-origin', 'none'])('Sec-Fetch-Site %s 요청은 통과한다', async (site) => {
      const fetchImpl = fetchReturning(
        outputCompletion([
          { id: 'm:0', text: 'Morning.' },
          { id: 'm:1', text: 'Avoid salt.' },
          { id: 'd:2', text: 'Three times a day.' },
        ]),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(
        requestWithHeaders({ 'Sec-Fetch-Site': site }, simpleRequest()),
      )
      expect(response.status).toBe(200)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('출처 검사가 크기 검사보다 먼저다', async () => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(
        new Request('http://localhost/api/translate', {
          method: 'POST',
          headers: { Origin: 'https://evil.example', 'Content-Length': String(MAX_BODY_BYTES + 1) },
          body: 'x'.repeat(MAX_BODY_BYTES + 1),
        }),
      )
      await expectGenericError(response, 403)
    })
  })

  describe('back text limit', () => {
    it('back 1,200자 문장은 받는다', async () => {
      const fetchImpl = fetchReturning(outputCompletion([{ id: 'm:0', text: '드세요.' }]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(
        jsonRequest(
          simpleRequest({ direction: 'back', items: [{ id: 'm:0', text: 'a'.repeat(1_200) }] }),
        ),
      )
      expect(response.status).toBe(200)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })
  })

  describe('body size guard', () => {
    it('본문 상한은 back 기준 60 × (1,200 × 4 + 200) + 1,000 = 301,000바이트다', () => {
      expect(MAX_BODY_BYTES).toBe(301_000)
    })

    it('back 이모지 1,200자 문장 60개(4바이트 글자)는 상한 안이다', async () => {
      const full = Array.from({ length: 60 }, (_, index) => ({
        id: `m:${index}`,
        text: '💊'.repeat(1_200),
      }))
      const body = JSON.stringify(simpleRequest({ direction: 'back', items: full }))
      expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(MAX_BODY_BYTES)
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(makeRequest(body))
      expect(response.status).toBe(200)
    })

    it('본문이 상한보다 1바이트 크면 413(OpenAI 호출 0회)', async () => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(makeRequest('a'.repeat(MAX_BODY_BYTES + 1)))
      await expectGenericError(response, 413)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('이모지 300자 문장 60개(4바이트 글자)는 상한 안이다', async () => {
      const full = Array.from({ length: 60 }, (_, index) => ({
        id: `m:${index}`,
        text: '💊'.repeat(300),
      }))
      const body = JSON.stringify(simpleRequest({ items: full }))
      expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(MAX_BODY_BYTES)
      const fetchImpl = fetchReturning(outputCompletion([]))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(makeRequest(body))
      expect(response.status).toBe(200)
    })

    it('Content-Length가 상한을 넘으면 413(OpenAI 호출 0회)', async () => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(
        new Request('http://localhost/api/translate', {
          method: 'POST',
          headers: { 'Content-Length': String(MAX_BODY_BYTES + 1) },
          body: 'not json at all',
        }),
      )
      await expectGenericError(response, 413)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('Content-Length 없이 흘려 보낸 본문이 상한을 넘으면 413', async () => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const half = 'a'.repeat(Math.ceil(MAX_BODY_BYTES / 2) + 1)
      const response = await handler(streamingRequest(['{"items":"', half, half, '"}']))
      await expectGenericError(response, 413)
      expect(fetchImpl).not.toHaveBeenCalled()
    })
  })

  describe('env configuration', () => {
    it.each([
      ['OPENAI_API_KEY missing', { OPENAI_MODEL: FAKE_MODEL }],
      ['OPENAI_MODEL missing', { OPENAI_API_KEY: FAKE_KEY }],
      ['both missing', {}],
    ])('%s → 500 일반 문구', async (_label, env) => {
      const fetchImpl = fetchReturning()
      const handler = createTranslateHandler({ fetchImpl, env })
      const response = await handler(jsonRequest(simpleRequest()))
      await expectGenericError(response, 500)
      expect(fetchImpl).not.toHaveBeenCalled()
    })
  })

  describe('upstream failures', () => {
    it('형식 오류(broken.json) 2번 → 502(호출 2회)', async () => {
      const fetchImpl = fetchReturning(
        completion(BROKEN_OUTPUT_TEXT),
        completion(BROKEN_OUTPUT_TEXT),
      )
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('OpenAI 5xx → 502(재요청 없음)', async () => {
      const fetchImpl = fetchReturning(new Response('upstream down', { status: 503 }))
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('fetch 예외 → 502(재요청 없음)', async () => {
      const fetchImpl: FetchMock = vi.fn(async () => {
        throw new TypeError('network down')
      })
      const handler = createTranslateHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(simpleRequest()))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })
  })

  describe('POST', () => {
    it('설정이 없는 환경에서 500을 돌려준다', async () => {
      vi.stubEnv('OPENAI_API_KEY', '')
      vi.stubEnv('OPENAI_MODEL', '')
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      try {
        const response = await POST(jsonRequest(simpleRequest()))
        await expectGenericError(response, 500)
        expect(fetchSpy).not.toHaveBeenCalled()
      } finally {
        vi.unstubAllEnvs()
      }
    })
  })
})
