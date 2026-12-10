import { describe, expect, it, vi } from 'vitest'
import type { CallApiResult } from './aiClient'
import {
  TRANSLATE_BATCH_SIZE,
  TRANSLATE_CONCURRENCY,
  type TranslateBatchItem,
  type TranslateBatchOptions,
  type TranslateOutcome,
  translateBatches,
} from './translateBatch'
import type { TranslateRequest, TranslateResponse } from './translateContract'

type Result = CallApiResult<TranslateResponse>

function makeItems(count: number) {
  return Array.from({ length: count }, (_, index) => ({ id: `m:${index}`, text: `문장${index}` }))
}

/** 요청 문장을 모두 번역한 성공 응답 */
function okFor(request: TranslateRequest): Result {
  return {
    ok: true,
    data: {
      items: request.items.map((item) => ({ id: item.id, text: `T(${item.text})` })),
      failedIds: [],
    },
  }
}

/** 바로 성공하는 api */
function immediateApi(respond: (request: TranslateRequest) => Result = okFor) {
  const translate = vi.fn((request: TranslateRequest) => Promise.resolve(respond(request)))
  return { translate }
}

type Pending = { request: TranslateRequest; resolve: (result: Result) => void }

/** 호출마다 지연 Promise를 만들어 테스트가 직접 끝내는 api. 동시 실행 수를 잰다 */
function deferredApi() {
  const pending: Pending[] = []
  let inFlight = 0
  let maxInFlight = 0
  const translate = vi.fn(
    (request: TranslateRequest) =>
      new Promise<Result>((resolve) => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        pending.push({
          request,
          resolve: (result) => {
            inFlight -= 1
            resolve(result)
          },
        })
      }),
  )
  return { translate, pending, maxInFlight: () => maxInFlight }
}

/** 대기 중인 마이크로태스크를 모두 흘려보낸다(매크로태스크 한 번) */
async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** forward·en 기본 옵션으로 translateBatches를 부른다 */
function run(
  items: readonly TranslateBatchItem[],
  api: TranslateBatchOptions['api'],
  extra: Partial<TranslateBatchOptions> = {},
) {
  return translateBatches(items, { direction: 'forward', lang: 'en', api, ...extra })
}

describe('translateBatches', () => {
  it('상수는 묶음 10, 동시 3이다', () => {
    expect(TRANSLATE_BATCH_SIZE).toBe(10)
    expect(TRANSLATE_CONCURRENCY).toBe(3)
  })

  it('문장이 없으면 호출하지 않고 빈 Map을 돌려준다', async () => {
    const api = immediateApi()
    const result = await run([], api)
    expect(result.size).toBe(0)
    expect(api.translate).not.toHaveBeenCalled()
  })

  it('25개 문장을 입력 순서대로 10·10·5로 나눠 direction·lang과 함께 보낸다', async () => {
    const api = immediateApi()
    const items = makeItems(25)

    const result = await translateBatches(items, { direction: 'back', lang: 'vi', api })

    expect(api.translate).toHaveBeenCalledTimes(3)
    const requests = api.translate.mock.calls.map(([request]) => request)
    expect(requests.map((request) => request.items.length)).toEqual([10, 10, 5])
    expect(requests.flatMap((request) => request.items)).toEqual(items)
    for (const request of requests) {
      expect(request.direction).toBe('back')
      expect(request.lang).toBe('vi')
    }
    expect(result.get('m:24')).toEqual({ ok: true, text: 'T(문장24)' })
  })

  it('입력 배열을 바꾸지 않는다', async () => {
    const items = makeItems(12)
    const snapshot = structuredClone(items)
    await run(items, immediateApi())
    expect(items).toEqual(snapshot)
  })

  it('동시에 최대 3개 묶음만 실행한다', async () => {
    const api = deferredApi()
    const done = run(makeItems(60), api)

    await flush()
    expect(api.translate).toHaveBeenCalledTimes(3)
    while (api.pending.length > 0) {
      const next = api.pending.shift()
      next?.resolve(okFor(next.request))
      await flush()
    }
    const result = await done

    expect(api.translate).toHaveBeenCalledTimes(6)
    expect(api.maxInFlight()).toBe(3)
    expect(result.size).toBe(60)
  })

  it('31개면 4번째 묶음은 앞 묶음 하나가 끝난 뒤에 시작한다', async () => {
    const api = deferredApi()
    const done = run(makeItems(31), api)

    await flush()
    expect(api.translate).toHaveBeenCalledTimes(3)

    // 두 번째 묶음을 먼저 끝낸다
    const [second] = api.pending.splice(1, 1)
    second?.resolve(okFor(second.request))
    await flush()
    expect(api.translate).toHaveBeenCalledTimes(4)
    expect(api.translate.mock.calls[3]?.[0].items.map((item) => item.id)).toEqual(['m:30'])

    for (const rest of api.pending.splice(0)) rest.resolve(okFor(rest.request))
    const result = await done
    expect(result.size).toBe(31)
  })

  it('묶음 호출이 실패하면 그 묶음 문장만 그 kind로 실패한다', async () => {
    const api = immediateApi((request) =>
      request.items[0]?.id === 'm:10' ? { ok: false, error: { kind: 'timeout' } } : okFor(request),
    )

    const result = await run(makeItems(25), api)

    for (let i = 0; i < 25; i += 1) {
      const outcome = result.get(`m:${i}`)
      if (i >= 10 && i < 20) expect(outcome).toEqual({ ok: false, error: 'timeout' })
      else expect(outcome).toEqual({ ok: true, text: `T(문장${i})` })
    }
  })

  it('failedIds에 든 문장만 aiFailed로 실패한다', async () => {
    const api = immediateApi((request) => {
      const base = okFor(request)
      if (!base.ok) return base
      return {
        ok: true,
        data: {
          items: base.data.items.filter((item) => item.id !== 'm:3'),
          failedIds: request.items.some((item) => item.id === 'm:3') ? ['m:3'] : [],
        },
      }
    })

    const result = await run(makeItems(15), api)

    expect(result.get('m:3')).toEqual({ ok: false, error: 'aiFailed' })
    expect(result.get('m:2')).toEqual({ ok: true, text: 'T(문장2)' })
    expect(result.get('m:12')).toEqual({ ok: true, text: 'T(문장12)' })
  })

  it('응답에 없는 요청 id는 aiFailed, 요청하지 않은 id는 무시, 양쪽에 든 id는 실패다', async () => {
    const api = immediateApi(() => ({
      ok: true,
      data: {
        items: [
          { id: 'm:0', text: 'A' },
          { id: 'm:1', text: 'B' },
          { id: 'x:9', text: 'X' },
        ],
        failedIds: ['m:1', 'x:8'],
      },
    }))

    const result = await run(makeItems(3), api)

    expect([...result.entries()]).toEqual<[string, TranslateOutcome][]>([
      ['m:0', { ok: true, text: 'A' }],
      ['m:1', { ok: false, error: 'aiFailed' }],
      ['m:2', { ok: false, error: 'aiFailed' }],
    ])
  })

  it('api.translate가 예외로 거절하면 그 묶음을 aiFailed로 둔다', async () => {
    const translate = vi.fn((request: TranslateRequest) =>
      request.items[0]?.id === 'm:0'
        ? Promise.reject(new Error('boom'))
        : Promise.resolve(okFor(request)),
    )

    const result = await run(makeItems(12), { translate })

    expect(result.get('m:0')).toEqual({ ok: false, error: 'aiFailed' })
    expect(result.get('m:9')).toEqual({ ok: false, error: 'aiFailed' })
    expect(result.get('m:10')).toEqual({ ok: true, text: 'T(문장10)' })
  })

  it('묶음이 역순으로 끝나도 결과는 입력 순서다', async () => {
    const api = deferredApi()
    const items = makeItems(25)
    const done = run(items, api)

    await flush()
    for (const entry of [...api.pending].reverse()) {
      entry.resolve(okFor(entry.request))
      await flush()
    }
    const result = await done

    expect([...result.keys()]).toEqual(items.map((item) => item.id))
  })

  it('묶음이 끝날 때마다 누적 완료 문장 수로 onBatchDone을 부른다', async () => {
    const onBatchDone = vi.fn()
    await run(makeItems(25), immediateApi(), { onBatchDone })
    expect(onBatchDone.mock.calls.map(([count]) => count)).toEqual([10, 20, 25])
  })

  it('실패한 묶음도 완료 수에 넣는다', async () => {
    const onBatchDone = vi.fn()
    const api = immediateApi(() => ({ ok: false, error: { kind: 'network' } }))
    await run(makeItems(15), api, { onBatchDone })
    expect(onBatchDone.mock.calls.map(([count]) => count)).toEqual([10, 15])
  })

  it('onBatchDone이 던져도 모든 결과를 돌려준다', async () => {
    const onBatchDone = vi.fn(() => {
      throw new Error('progress')
    })
    const api = immediateApi()
    const result = await run(makeItems(25), api, { onBatchDone })
    expect(api.translate).toHaveBeenCalledTimes(3)
    expect(result.size).toBe(25)
    expect([...result.values()].every((outcome) => outcome.ok)).toBe(true)
    expect(onBatchDone).toHaveBeenCalledTimes(3)
  })
})
