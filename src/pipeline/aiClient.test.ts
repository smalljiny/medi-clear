import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { AI_CALL_TIMEOUT_MS, type ApiErrorKind, type CallApiResult, callApi } from './aiClient'

const Schema = z.object({ value: z.string() })
type Data = z.infer<typeof Schema>

// fetch mock이 받는 두 번째 인자 모양
type FetchInit = {
  method?: string
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
}

// 테스트용 응답. json()은 지정한 시간 뒤 값을 돌려주거나, 신호가 중단되면 AbortError로 거절한다
type FakeResponse = {
  ok: boolean
  status: number
  json: () => Promise<unknown>
  body?: { cancel: () => Promise<void> }
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

/** 신호가 중단되면 AbortError로 거절, delayMs가 있으면 그 뒤(0이면 바로) value로 이행하는 Promise. 없으면 중단만 기다린다 */
function abortable<T>(
  signal: AbortSignal | undefined,
  value: () => T,
  delayMs?: number,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    signal?.addEventListener('abort', () => reject(abortError()), { once: true })
    if (delayMs === 0) resolve(value())
    else if (delayMs !== undefined) setTimeout(() => resolve(value()), delayMs)
  })
}

function respond(
  status: number,
  body: unknown,
  signal?: AbortSignal,
  bodyDelayMs = 0,
): FakeResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => abortable(signal, () => body, bodyDelayMs),
  }
}

let fetchMock: ReturnType<
  typeof vi.fn<(path: string, init: FetchInit) => Promise<FakeResponse | Response>>
>

function signalOf(callIndex: number): AbortSignal | undefined {
  return fetchMock.mock.calls[callIndex]?.[1].signal
}

/** 끝나지 않고 신호 중단만 기다리는 fetch */
function hang(_path: string, init: FetchInit): Promise<FakeResponse> {
  return abortable(init.signal, () => respond(200, null))
}

/** 고정 경로·본문·스키마로 callApi를 부른다 */
function call(retries: 0 | 1 = 0): Promise<CallApiResult<Data>> {
  return callApi('/api/x', {}, Schema, { retries })
}

/** 결과가 끝났는지 지켜보는 도우미 */
function track<T>(promise: Promise<T>): { settled: () => boolean; promise: Promise<T> } {
  let done = false
  void promise.then(() => {
    done = true
  })
  return { settled: () => done, promise }
}

function errorKind(result: CallApiResult<Data>): ApiErrorKind | undefined {
  return result.ok ? undefined : result.error.kind
}

beforeEach(() => {
  vi.useFakeTimers()
  fetchMock = vi.fn<(path: string, init: FetchInit) => Promise<FakeResponse | Response>>()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('callApi', () => {
  it('60초 제한 상수는 60,000ms다', () => {
    expect(AI_CALL_TIMEOUT_MS).toBe(60_000)
  })

  it('JSON 본문을 POST로 보내고 스키마를 통과한 응답을 돌려준다', async () => {
    fetchMock.mockResolvedValue(respond(200, { value: 'hi' }))

    const result = await callApi('/api/organize', { memo: '메모' }, Schema, { retries: 0 })

    expect(result).toEqual({ ok: true, data: { value: 'hi' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [path, init] = fetchMock.mock.calls[0] ?? []
    expect(path).toBe('/api/organize')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(init?.body).toBe(JSON.stringify({ memo: '메모' }))
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  describe('시간 제한', () => {
    it('fetch가 60초 동안 끝나지 않으면 신호를 중단하고 timeout', async () => {
      fetchMock.mockImplementation(hang)

      const pending = track(call())
      await vi.advanceTimersByTimeAsync(AI_CALL_TIMEOUT_MS - 1)
      expect(pending.settled()).toBe(false)
      expect(signalOf(0)?.aborted).toBe(false)

      await vi.advanceTimersByTimeAsync(1)
      expect(signalOf(0)?.aborted).toBe(true)
      expect(errorKind(await pending.promise)).toBe('timeout')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('응답 헤더는 왔지만 본문 읽기가 60초를 넘으면 timeout', async () => {
      // 헤더는 10초 뒤 도착, 본문은 그 뒤 60초가 더 걸린다(합 70초)
      fetchMock.mockImplementation(
        (_path, init) =>
          new Promise((resolve) => {
            setTimeout(() => resolve(respond(200, { value: 'late' }, init.signal, 60_000)), 10_000)
          }),
      )

      const pending = track(call())
      await vi.advanceTimersByTimeAsync(10_000)
      expect(pending.settled()).toBe(false)

      await vi.advanceTimersByTimeAsync(AI_CALL_TIMEOUT_MS - 10_000)
      expect(signalOf(0)?.aborted).toBe(true)
      expect(errorKind(await pending.promise)).toBe('timeout')
    })

    it('본문 읽기까지 60초 안에 끝나면 성공하고 타이머가 남지 않는다', async () => {
      fetchMock.mockImplementation(
        (_path, init) =>
          new Promise((resolve) => {
            setTimeout(() => resolve(respond(200, { value: 'ok' }, init.signal, 20_000)), 30_000)
          }),
      )

      const pending = track(call())
      await vi.advanceTimersByTimeAsync(50_000)
      expect(await pending.promise).toEqual({ ok: true, data: { value: 'ok' } })
      expect(vi.getTimerCount()).toBe(0)
      expect(signalOf(0)?.aborted).toBe(false)
    })
  })

  describe('상태 코드 분류', () => {
    it.each<[number, ApiErrorKind]>([
      [429, 'rateLimited'],
      [400, 'badRequest'],
      [403, 'badRequest'],
      [404, 'badRequest'],
      [413, 'badRequest'],
      [500, 'aiFailed'],
      [502, 'aiFailed'],
    ])('%i → %s', async (status, kind) => {
      fetchMock.mockResolvedValue(respond(status, { error: 'x' }))

      const result = await call()

      expect(errorKind(result)).toBe(kind)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('2xx 아닌 그 밖의 상태(304)도 aiFailed', async () => {
      fetchMock.mockResolvedValue(respond(304, null))

      expect(errorKind(await call())).toBe('aiFailed')
    })

    it('fetch 예외 → network', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

      expect(errorKind(await call())).toBe('network')
    })

    it('타이머가 아닌 중단 예외(AbortError)는 network', async () => {
      fetchMock.mockRejectedValue(abortError())

      expect(errorKind(await call())).toBe('network')
    })

    it('2xx인데 스키마 밖이면 aiFailed', async () => {
      fetchMock.mockResolvedValue(respond(200, { value: 3 }))

      expect(errorKind(await call())).toBe('aiFailed')
    })

    it('검증 중 스키마가 예외를 던져도 aiFailed(예외를 던지지 않는다)', async () => {
      const Throwing = z.object({ value: z.string() }).refine(() => {
        throw new Error('boom')
      })
      fetchMock.mockResolvedValue(respond(200, { value: 'x' }))

      const result = await callApi('/api/x', {}, Throwing, { retries: 0 })

      expect(result).toEqual({ ok: false, error: { kind: 'aiFailed' } })
    })

    it('2xx가 아니면 읽지 않는 본문 스트림을 닫는다', async () => {
      const cancel = vi.fn(async () => undefined)
      fetchMock.mockResolvedValue({ ...respond(500, null), body: { cancel } })

      expect(errorKind(await call())).toBe('aiFailed')
      expect(cancel).toHaveBeenCalledTimes(1)
    })

    it('JSON으로 바꿀 수 없는 본문이면 요청하지 않고 badRequest(재시도 없음)', async () => {
      const circular: Record<string, unknown> = {}
      circular.self = circular

      const result = await callApi('/api/x', circular, Schema, { retries: 1 })

      expect(errorKind(result)).toBe('badRequest')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('실제 Response의 JSON 아닌 본문도 aiFailed', async () => {
      fetchMock.mockResolvedValue(new Response('not json', { status: 200 }))

      expect(errorKind(await call())).toBe('aiFailed')
    })
  })

  describe('재시도', () => {
    it('retries 1: aiFailed면 2회 호출하고 두 번째 결과를 돌려준다', async () => {
      fetchMock
        .mockResolvedValueOnce(respond(500, null))
        .mockResolvedValueOnce(respond(200, { value: 'second' }))

      const result = await call(1)

      expect(result).toEqual({ ok: true, data: { value: 'second' } })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('retries 1: 2xx인데 스키마 밖(aiFailed)이면 2회 호출', async () => {
      fetchMock.mockResolvedValue(respond(200, { value: 3 }))

      const result = await call(1)

      expect(errorKind(result)).toBe('aiFailed')
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('retries 1: network면 2회 호출, 둘 다 실패하면 마지막 오류', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

      const result = await call(1)

      expect(errorKind(result)).toBe('network')
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('retries 1: timeout이면 2회 호출', async () => {
      fetchMock.mockImplementation(hang)

      const pending = track(call(1))
      await vi.advanceTimersByTimeAsync(AI_CALL_TIMEOUT_MS * 2)

      expect(errorKind(await pending.promise)).toBe('timeout')
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it.each<[number, ApiErrorKind]>([
      [400, 'badRequest'],
      [429, 'rateLimited'],
    ])('retries 1: %i(%s)는 다시 시도하지 않는다', async (status, kind) => {
      fetchMock.mockResolvedValue(respond(status, null))

      const result = await call(1)

      expect(errorKind(result)).toBe(kind)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it.each<[string, () => Promise<FakeResponse>]>([
      ['aiFailed', async () => respond(502, null)],
      ['network', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('retries 0: %s여도 1회만 호출', async (_kind, impl) => {
      fetchMock.mockImplementation(impl)

      await call()

      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('retries 0: timeout이어도 1회만 호출', async () => {
      fetchMock.mockImplementation(hang)

      const pending = track(call())
      await vi.advanceTimersByTimeAsync(AI_CALL_TIMEOUT_MS * 3)

      expect(errorKind(await pending.promise)).toBe('timeout')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('다시 시도는 새 60초를 받는다(첫 호출이 59초 뒤 실패해도)', async () => {
      fetchMock
        // 첫 호출: 59초 뒤 연결 실패
        .mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              setTimeout(() => reject(new TypeError('Failed to fetch')), 59_000)
            }),
        )
        // 두 번째 호출: 끝나지 않고 중단만 기다린다
        .mockImplementationOnce(hang)

      const pending = track(call(1))
      await vi.advanceTimersByTimeAsync(59_000)
      expect(fetchMock).toHaveBeenCalledTimes(2)

      // 전체 경과 60초를 넘겨도(두 번째 호출 기준 59초) 두 번째 호출은 살아 있다
      await vi.advanceTimersByTimeAsync(AI_CALL_TIMEOUT_MS - 1)
      expect(pending.settled()).toBe(false)
      expect(signalOf(1)?.aborted).toBe(false)

      // 두 번째 호출 자신의 60초에 timeout
      await vi.advanceTimersByTimeAsync(1)
      expect(signalOf(1)?.aborted).toBe(true)
      expect(errorKind(await pending.promise)).toBe('timeout')
    })
  })
})
