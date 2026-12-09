import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest'
import { createParseTextHandler, POST } from './parse-text.ts'

// 가짜 키·모델. 실제 키 형식(sk-…)을 쓰지 않는다
const FAKE_KEY = 'test-key-not-real'
const FAKE_MODEL = 'test-model'
const ENV = { OPENAI_API_KEY: FAKE_KEY, OPENAI_MODEL: FAKE_MODEL }

// 로그에 새면 안 되는 원문(눈에 띄는 표식 포함)
const SECRET_TEXT = '노바스크정 5mg 1정 1일 1회 30일\n환자메모-표식XYZ'

const VALID_ROWS = {
  rows: [
    {
      line: 1,
      productName: '노바스크정',
      doseText: '1',
      unitText: '정',
      frequencyText: '1일 1회',
      daysText: '30일',
    },
  ],
}

function makeRequest(body: string): Request {
  return new Request('http://localhost/api/parse-text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })
}

function jsonRequest(value: unknown): Request {
  return makeRequest(JSON.stringify(value))
}

/** OpenAI Chat Completions 성공 응답 모양 */
function completion(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>

function fetchReturning(...responses: Array<Response | Error>): FetchMock {
  const mock = vi.fn<typeof fetch>()
  for (const response of responses) {
    if (response instanceof Error) {
      mock.mockRejectedValueOnce(response)
    } else {
      mock.mockResolvedValueOnce(response)
    }
  }
  return mock
}

/** fetch 호출 n번째(0부터)의 JSON 본문 */
function sentBody(
  mock: FetchMock,
  index = 0,
): {
  model: string
  response_format: { type: string }
  messages: Array<{ role: string; content: string }>
} {
  const init = mock.mock.calls[index]?.[1]
  return JSON.parse(String(init?.body))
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
  expect(text).not.toContain('노바스크정')
  expect(text).not.toContain('표식XYZ')
}

describe('parse-text handler', () => {
  let consoleSpies: MockInstance[]

  beforeEach(() => {
    consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    )
  })

  afterEach(() => {
    // 모든 사례에서 원문 글자가 로그로 남지 않는다
    for (const spy of consoleSpies) {
      const logged = spy.mock.calls.map((args) => args.map((arg) => String(arg)).join(' '))
      for (const line of logged) {
        expect(line).not.toContain('노바스크정')
        expect(line).not.toContain('표식XYZ')
      }
      expect(spy).not.toHaveBeenCalled()
    }
    vi.restoreAllMocks()
  })

  describe('input validation', () => {
    it('returns 400 for empty text without calling OpenAI', async () => {
      const fetchImpl = fetchReturning()
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: '' }))
      await expectGenericError(response, 400)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('returns 400 for whitespace-only text', async () => {
      const fetchImpl = fetchReturning()
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: '  \n\t ' }))
      await expectGenericError(response, 400)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('returns 400 for 10,001 characters and does not echo the text', async () => {
      const fetchImpl = fetchReturning()
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const longText = `노바스크정${'가'.repeat(10_001 - 5)}`
      expect(Array.from(longText)).toHaveLength(10_001)
      const response = await handler(jsonRequest({ text: longText }))
      await expectGenericError(response, 400)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it('accepts exactly 10,000 characters', async () => {
      const fetchImpl = fetchReturning(completion(JSON.stringify(VALID_ROWS)))
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: '가'.repeat(10_000) }))
      expect(response.status).toBe(200)
    })

    it('returns 400 when the body is not JSON', async () => {
      const fetchImpl = fetchReturning()
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(makeRequest('노바스크정 표식XYZ {not json'))
      await expectGenericError(response, 400)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it.each([
      ['null', null],
      ['array', [SECRET_TEXT]],
      ['text not string', { text: 123 }],
      ['missing text', { note: SECRET_TEXT }],
    ])('returns 400 when the body is outside the schema (%s)', async (_name, value) => {
      const fetchImpl = fetchReturning()
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest(value))
      await expectGenericError(response, 400)
      expect(fetchImpl).not.toHaveBeenCalled()
    })
  })

  describe('env configuration', () => {
    it.each([
      ['OPENAI_API_KEY missing', { OPENAI_MODEL: FAKE_MODEL }],
      ['OPENAI_MODEL missing', { OPENAI_API_KEY: FAKE_KEY }],
      ['OPENAI_API_KEY empty', { OPENAI_API_KEY: '', OPENAI_MODEL: FAKE_MODEL }],
      ['both missing', {}],
    ])('returns 500 with a generic message when %s', async (_name, env) => {
      const fetchImpl = fetchReturning()
      const handler = createParseTextHandler({ fetchImpl, env })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      await expectGenericError(response, 500)
      expect(fetchImpl).not.toHaveBeenCalled()
    })
  })

  describe('OpenAI request', () => {
    it('sends key, model, json response_format, numbered lines, and a verbatim instruction', async () => {
      const fetchImpl = fetchReturning(completion(JSON.stringify(VALID_ROWS)))
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest({ text: SECRET_TEXT }))

      expect(fetchImpl).toHaveBeenCalledTimes(1)
      const [url, init] = fetchImpl.mock.calls[0] ?? []
      expect(url).toBe('https://api.openai.com/v1/chat/completions')
      expect(init?.method).toBe('POST')
      const headers = new Headers(init?.headers)
      expect(headers.get('Authorization')).toBe(`Bearer ${FAKE_KEY}`)
      expect(headers.get('Content-Type')).toBe('application/json')

      const body = sentBody(fetchImpl)
      expect(body.model).toBe(FAKE_MODEL)
      expect(body.response_format).toEqual({ type: 'json_object' })
      const system = body.messages.find((message) => message.role === 'system')
      expect(system?.content).toContain('원문 글자를 그대로 옮기고 해석·계산하지 않는다')
      const user = body.messages.find((message) => message.role === 'user')
      expect(user?.content).toContain('1: 노바스크정 5mg 1정 1일 1회 30일\n2: 환자메모-표식XYZ')
    })

    it('numbers lines split by \\r\\n, \\r, and \\n the same way', async () => {
      const fetchImpl = fetchReturning(completion(JSON.stringify(VALID_ROWS)))
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      await handler(jsonRequest({ text: '가\r\n나\r다\n라' }))
      const user = sentBody(fetchImpl).messages.find((message) => message.role === 'user')
      expect(user?.content).toBe('1: 가\n2: 나\n3: 다\n4: 라')
    })
  })

  describe('retry policy', () => {
    it('returns 200 with rows on a valid first response (1 call)', async () => {
      const fetchImpl = fetchReturning(completion(JSON.stringify(VALID_ROWS)))
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toContain('application/json')
      expect(await response.json()).toEqual(VALID_ROWS)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('retries once when the first content is not JSON, then returns 200 (2 calls)', async () => {
      const fetchImpl = fetchReturning(
        completion('이건 JSON이 아님'),
        completion(JSON.stringify(VALID_ROWS)),
      )
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual(VALID_ROWS)
      expect(fetchImpl).toHaveBeenCalledTimes(2)
      // 재요청도 같은 내용을 보낸다
      expect(sentBody(fetchImpl, 1)).toEqual(sentBody(fetchImpl, 0))
    })

    it('returns 502 when both responses are outside the schema (2 calls)', async () => {
      const fetchImpl = fetchReturning(
        completion(JSON.stringify({ rows: [{ line: 0, productName: '노바스크정' }] })),
        completion(JSON.stringify({ items: [] })),
      )
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('treats a completion without content as a format error (2 calls)', async () => {
      const empty = () =>
        new Response(JSON.stringify({ choices: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      const fetchImpl = fetchReturning(empty(), new Response('not json', { status: 200 }))
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it.each([
      ['payload is an array', []],
      ['choices missing', { id: 'x' }],
      ['choices not an array', { choices: {} }],
    ])('treats a completion whose %s as a format error (2 calls)', async (_name, payload) => {
      const make = () => new Response(JSON.stringify(payload), { status: 200 })
      const fetchImpl = fetchReturning(make(), make())
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    })

    it('passes a timeout signal and returns 502 without retry when it aborts (1 call)', async () => {
      const fetchImpl = vi.fn<typeof fetch>((_url, init) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        return Promise.reject(new DOMException('timed out', 'TimeoutError'))
      })
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('returns 502 without retry when OpenAI responds 500 (1 call)', async () => {
      const fetchImpl = fetchReturning(
        new Response(JSON.stringify({ error: { message: 'upstream detail' } }), { status: 500 }),
      )
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })

    it('returns 502 without retry on a network exception (1 call)', async () => {
      const fetchImpl = fetchReturning(new TypeError(`fetch failed: ${SECRET_TEXT}`))
      const handler = createParseTextHandler({ fetchImpl, env: ENV })
      const response = await handler(jsonRequest({ text: SECRET_TEXT }))
      await expectGenericError(response, 502)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })
  })

  describe('POST', () => {
    it('reads env from process.env and uses globalThis.fetch', async () => {
      vi.stubEnv('OPENAI_API_KEY', FAKE_KEY)
      vi.stubEnv('OPENAI_MODEL', FAKE_MODEL)
      const fetchImpl = fetchReturning(completion(JSON.stringify(VALID_ROWS)))
      vi.stubGlobal('fetch', fetchImpl)
      try {
        const response = await POST(jsonRequest({ text: SECRET_TEXT }))
        expect(response.status).toBe(200)
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        expect(sentBody(fetchImpl).model).toBe(FAKE_MODEL)
      } finally {
        vi.unstubAllGlobals()
        vi.unstubAllEnvs()
      }
    })
  })
})
