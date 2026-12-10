import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultPipelineApi } from './api'

type FetchInit = { method?: string; body?: string }

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    body: { cancel: () => Promise.resolve() },
  }
}

function stubFetch(...responses: ReturnType<typeof jsonResponse>[]) {
  const fetchMock = vi.fn<(path: string, init: FetchInit) => Promise<unknown>>()
  for (const response of responses) fetchMock.mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** fetch가 path로 body를 POST한 한 번만 불렸는지 확인한다 */
function expectSinglePost(fetchMock: ReturnType<typeof stubFetch>, path: string, body: unknown) {
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [calledPath, init] = fetchMock.mock.calls[0] ?? ['', {}]
  expect(calledPath).toBe(path)
  expect(init.method).toBe('POST')
  expect(JSON.parse(init.body ?? '')).toEqual(body)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const organizeData = {
  sentences: [{ section: 'todo', ko: '약을 드세요.', lines: [0], code: null }],
}
const translateRequest = {
  direction: 'forward' as const,
  lang: 'en' as const,
  items: [{ id: 'm:0', text: '약을 드세요.' }],
}
const translateData = { items: [{ id: 'm:0', text: 'Take your medicine.' }], failedIds: [] }

describe('defaultPipelineApi.organize', () => {
  it('/api/organize로 { memo }를 POST하고 검증된 응답을 돌려준다', async () => {
    const fetchMock = stubFetch(jsonResponse(200, organizeData))

    const result = await defaultPipelineApi.organize('약 먹기')

    expect(result).toEqual({ ok: true, data: organizeData })
    expectSinglePost(fetchMock, '/api/organize', { memo: '약 먹기' })
  })

  it('5xx면 다시 시도하지 않는다(호출 1회, aiFailed)', async () => {
    const fetchMock = stubFetch(jsonResponse(500, {}), jsonResponse(200, organizeData))

    const result = await defaultPipelineApi.organize('약 먹기')

    expect(result).toEqual({ ok: false, error: { kind: 'aiFailed' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('defaultPipelineApi.translate', () => {
  it('/api/translate로 요청을 그대로 POST하고 검증된 응답을 돌려준다', async () => {
    const fetchMock = stubFetch(jsonResponse(200, translateData))

    const result = await defaultPipelineApi.translate(translateRequest)

    expect(result).toEqual({ ok: true, data: translateData })
    expectSinglePost(fetchMock, '/api/translate', translateRequest)
  })

  it('5xx면 1번 다시 시도한다(호출 2회)', async () => {
    const fetchMock = stubFetch(jsonResponse(502, {}), jsonResponse(200, translateData))

    const result = await defaultPipelineApi.translate(translateRequest)

    expect(result).toEqual({ ok: true, data: translateData })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('두 번 다 5xx면 aiFailed다(호출 2회)', async () => {
    const fetchMock = stubFetch(jsonResponse(500, {}), jsonResponse(500, {}))

    const result = await defaultPipelineApi.translate(translateRequest)

    expect(result).toEqual({ ok: false, error: { kind: 'aiFailed' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
