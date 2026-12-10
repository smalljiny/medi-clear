// callStructured·toStrictJsonSchema·readOpenAIConfig 테스트.
// OpenAI 호출은 fetchImpl을 mock해 요청 본문과 재요청 횟수를 검사한다
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { z } from 'zod'
import {
  callStructured,
  type OpenAIConfig,
  readOpenAIConfig,
  toStrictJsonSchema,
} from './openai.ts'

const RESPONSES_URL = 'https://api.openai.com/v1/responses'

// 가짜 키·모델. 실제 키 형식(sk-…)을 쓰지 않는다
const CONFIG: OpenAIConfig = { apiKey: 'test-key-not-real', model: 'test-model' }

const ItemsSchema = z.object({
  items: z.array(
    z.object({
      label: z.string().min(1).max(20),
      count: z.number().int().nullable(),
    }),
  ),
})

const VALID_OUTPUT = { items: [{ label: '아침 약', count: 1 }] }

const BROKEN_OUTPUT_TEXT = readFileSync(
  new URL('../../fixtures/api/broken.json', import.meta.url),
  'utf8',
)

const PARAMS = {
  schema: ItemsSchema,
  name: 'items_result',
  system: '시스템 지시',
  user: '사용자 글 표식XYZ',
}

/** Responses API 성공 응답 본문(output_text 하나) */
function responsesBody(text: string, extra: Record<string, unknown> = {}): unknown {
  return {
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [] },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    ...extra,
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function okResponse(): Response {
  return jsonResponse(responsesBody(JSON.stringify(VALID_OUTPUT)))
}

/** 본문을 읽으면 예외가 나는 응답(연결 끊김 흉내) */
function bodyFailingResponse(): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new TypeError('terminated'))
    },
  })
  return new Response(stream, { status: 200 })
}

// 형식 오류 응답 4종 + 응답 본문 JSON 오류·output_text 없음
const FORMAT_ERRORS: ReadonlyArray<readonly [string, () => Response]> = [
  [
    '거절(refusal) 콘텐츠',
    () =>
      jsonResponse({
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            // 거절 뒤에 정상 output_text가 있어도 거절이 이긴다
            content: [
              { type: 'refusal', refusal: '도울 수 없습니다.' },
              { type: 'output_text', text: JSON.stringify(VALID_OUTPUT), annotations: [] },
            ],
          },
        ],
      }),
  ],
  [
    'status: "incomplete"',
    () =>
      // 스키마에 맞는 텍스트여도 status만으로 형식 오류가 된다
      jsonResponse(
        responsesBody(JSON.stringify(VALID_OUTPUT), {
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
        }),
      ),
  ],
  [
    'output_text 뒤의 거절(refusal)',
    () =>
      jsonResponse({
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [
              { type: 'output_text', text: JSON.stringify(VALID_OUTPUT), annotations: [] },
              { type: 'refusal', refusal: '도울 수 없습니다.' },
            ],
          },
        ],
      }),
  ],
  [
    'status: "failed"',
    () => jsonResponse(responsesBody(JSON.stringify(VALID_OUTPUT), { status: 'failed' })),
  ],
  ['JSON 파싱 실패', () => jsonResponse(responsesBody('이건 JSON이 아님'))],
  ['Zod 검증 실패(broken.json)', () => jsonResponse(responsesBody(BROKEN_OUTPUT_TEXT))],
  ['응답 본문이 JSON이 아님', () => new Response('<html>oops</html>', { status: 200 })],
  [
    'output_text 없음',
    () => jsonResponse({ status: 'completed', output: [{ type: 'reasoning', summary: [] }] }),
  ],
]

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const

describe('callStructured', () => {
  let consoleSpies: MockInstance[]

  beforeEach(() => {
    consoleSpies = CONSOLE_METHODS.map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    )
  })

  afterEach(() => {
    // 요청·응답 본문을 로그에 남기지 않는다. 단언이 실패해도 mock은 먼저 되돌린다
    const callCounts = consoleSpies.map((spy) => spy.mock.calls.length)
    vi.restoreAllMocks()
    expect(callCounts).toEqual(CONSOLE_METHODS.map(() => 0))
  })

  it('Responses API에 strict json_schema 형식으로 POST한다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(okResponse())

    await callStructured(PARAMS, { fetchImpl, config: CONFIG })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe(RESPONSES_URL)
    expect(init?.method).toBe('POST')
    expect(init?.signal).toBeUndefined()
    const headers = new Headers(init?.headers)
    expect(headers.get('authorization')).toBe(`Bearer ${CONFIG.apiKey}`)
    expect(headers.get('content-type')).toBe('application/json')

    const body = JSON.parse(String(init?.body))
    expect(body.model).toBe(CONFIG.model)
    // 의료 메모가 OpenAI 쪽에 보관되지 않게 한다
    expect(body.store).toBe(false)
    expect(body.input).toEqual([
      { role: 'system', content: PARAMS.system },
      { role: 'user', content: PARAMS.user },
    ])
    expect(body.text.format).toEqual({
      type: 'json_schema',
      name: PARAMS.name,
      strict: true,
      schema: toStrictJsonSchema(ItemsSchema),
    })
    expect(body.text.format.schema).not.toHaveProperty('$schema')
    // 출력 토큰 상한을 주지 않으면 필드를 보내지 않는다
    expect(body).not.toHaveProperty('max_output_tokens')
  })

  it('maxOutputTokens를 주면 요청 본문에 max_output_tokens로 보낸다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(okResponse())

    await callStructured({ ...PARAMS, maxOutputTokens: 1234 }, { fetchImpl, config: CONFIG })

    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))
    expect(body.max_output_tokens).toBe(1234)
    expect(body.store).toBe(false)
  })

  it('output_text를 파싱·검증해 { ok: true, data }를 돌려준다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(okResponse())

    const result = await callStructured(PARAMS, { fetchImpl, config: CONFIG })

    expect(result).toEqual({ ok: true, data: VALID_OUTPUT })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  describe.each(FORMAT_ERRORS)('형식 오류: %s', (_label, makeError) => {
    it('1번 다시 요청하고 두 번째가 성공하면 ok', async () => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(makeError())
        .mockResolvedValueOnce(okResponse())

      const result = await callStructured(PARAMS, { fetchImpl, config: CONFIG })

      expect(result).toEqual({ ok: true, data: VALID_OUTPUT })
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('두 번 모두 형식 오류면 { ok: false }이고 호출은 정확히 2회', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => makeError())

      const result = await callStructured(PARAMS, { fetchImpl, config: CONFIG })

      expect(result).toEqual({ ok: false })
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    })
  })

  describe.each<readonly [string, () => Response]>([
    ...[400, 401, 429, 500, 503].map(
      (status) => [String(status), () => jsonResponse({ error: {} }, status)] as const,
    ),
    ['본문 읽기 실패', bodyFailingResponse],
  ])('업스트림 오류: %s', (_label, makeError) => {
    it('다시 요청하지 않고 { ok: false }', async () => {
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => makeError())

      const result = await callStructured(PARAMS, { fetchImpl, config: CONFIG })

      expect(result).toEqual({ ok: false })
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })
  })

  it('fetch 예외는 다시 요청하지 않고 { ok: false }', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'))

    const result = await callStructured(PARAMS, { fetchImpl, config: CONFIG })

    expect(result).toEqual({ ok: false })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('형식 오류 뒤 업스트림 오류면 { ok: false }이고 호출은 2회', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(responsesBody('JSON 아님')))
      .mockResolvedValueOnce(jsonResponse({ error: {} }, 500))

    const result = await callStructured(PARAMS, { fetchImpl, config: CONFIG })

    expect(result).toEqual({ ok: false })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('strict 조건을 어긴 스키마면 요청 없이 예외로 끝난다', async () => {
    const fetchImpl = vi.fn<typeof fetch>()

    await expect(
      callStructured(
        { ...PARAMS, schema: z.object({ a: z.string().optional() }) },
        { fetchImpl, config: CONFIG },
      ),
    ).rejects.toThrow()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('toStrictJsonSchema', () => {
  it('$schema·minLength·maxLength를 지우고 모든 object가 additionalProperties: false다', () => {
    expect(toStrictJsonSchema(ItemsSchema)).toEqual({
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              count: {
                anyOf: [
                  {
                    type: 'integer',
                    minimum: Number.MIN_SAFE_INTEGER,
                    maximum: Number.MAX_SAFE_INTEGER,
                  },
                  { type: 'null' },
                ],
              },
            },
            required: ['label', 'count'],
            additionalProperties: false,
          },
        },
      },
      required: ['items'],
      additionalProperties: false,
    })
  })

  it('속성 이름이 minLength·maxLength여도 속성은 지우지 않는다', () => {
    const schema = toStrictJsonSchema(
      z.object({ minLength: z.number(), maxLength: z.string().max(3) }),
    )

    expect(schema).toEqual({
      type: 'object',
      properties: { minLength: { type: 'number' }, maxLength: { type: 'string' } },
      required: ['minLength', 'maxLength'],
      additionalProperties: false,
    })
  })

  it('optional 필드가 있으면 예외를 던진다', () => {
    expect(() =>
      toStrictJsonSchema(z.object({ a: z.string(), b: z.string().optional() })),
    ).toThrow()
  })

  it('중첩 object의 optional 필드도 예외를 던진다', () => {
    expect(() =>
      toStrictJsonSchema(z.object({ list: z.array(z.object({ b: z.number().optional() })) })),
    ).toThrow()
  })

  it('additionalProperties를 허용하는 object면 예외를 던진다', () => {
    expect(() => toStrictJsonSchema(z.looseObject({ a: z.string() }))).toThrow()
  })

  it.each([
    [
      'discriminatedUnion(oneOf)',
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('a'), x: z.string() }),
        z.object({ kind: z.literal('b'), y: z.number() }),
      ]),
    ],
    ['tuple(prefixItems)', z.object({ pair: z.tuple([z.string(), z.number()]) })],
    ['default', z.object({ a: z.string().default('x') })],
  ])('strict가 받지 않는 키워드가 나오는 %s면 예외를 던진다', (_label, schema) => {
    expect(() => toStrictJsonSchema(schema)).toThrow(/지원하지 않는 키워드/)
  })

  it('const·enum 값은 데이터로 보고 정리·검사하지 않는다', () => {
    const schema = toStrictJsonSchema(
      z.object({ tag: z.literal('minLength'), level: z.enum(['oneOf', 'allOf']) }),
    )

    expect(schema.properties).toEqual({
      tag: { type: 'string', const: 'minLength' },
      level: { type: 'string', enum: ['oneOf', 'allOf'] },
    })
  })

  it('같은 스키마로 두 번 불러도 같은 결과다(입력을 바꾸지 않는다)', () => {
    expect(toStrictJsonSchema(ItemsSchema)).toEqual(toStrictJsonSchema(ItemsSchema))
  })
})

describe('readOpenAIConfig', () => {
  it('키와 모델이 모두 있으면 설정을 돌려준다', () => {
    expect(readOpenAIConfig({ OPENAI_API_KEY: 'k', OPENAI_MODEL: 'm' })).toEqual({
      apiKey: 'k',
      model: 'm',
    })
  })

  it.each([
    ['키 없음', { OPENAI_MODEL: 'm' }],
    ['모델 없음', { OPENAI_API_KEY: 'k' }],
    ['키 빈 문자열', { OPENAI_API_KEY: '', OPENAI_MODEL: 'm' }],
    ['모델 빈 문자열', { OPENAI_API_KEY: 'k', OPENAI_MODEL: '' }],
    ['둘 다 없음', {}],
  ])('%s이면 null', (_label, env) => {
    expect(readOpenAIConfig(env)).toBeNull()
  })
})
