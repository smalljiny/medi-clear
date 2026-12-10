import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { CLEAN_IDS, loadClean, readJson } from '../../fixtures/examples/checkFixtures.ts'
import { CheckStateSchema } from '../check/index.ts'
import type { BookletInput, Sentence } from '../domain/index.ts'
import type { ApiErrorKind, CallApiResult } from './aiClient.ts'
import type { PipelineApi } from './api.ts'
import { type OrganizeResponse, OrganizeResponseSchema } from './organizeContract.ts'
import { type PipelineProgress, runPipeline } from './run.ts'
import {
  TRANSLATE_BACK_TEXT_MAX_LENGTH,
  TRANSLATE_TEXT_MAX_LENGTH,
  type TranslateRequest,
  type TranslateResponse,
  TranslateResponseSchema,
} from './translateContract.ts'

const API_DIR = join(import.meta.dirname, '../../fixtures/api')

type TranslateResult = CallApiResult<TranslateResponse>
type Responder = (request: TranslateRequest) => TranslateResult | Promise<TranslateResult>

function organizeFixture(id: string): OrganizeResponse {
  return OrganizeResponseSchema.parse(readJson(join(API_DIR, 'organize', `${id}.json`)))
}

/** 번역 픽스처를 id → 번역문 Map으로 읽는다(픽스처에는 failedIds가 없다) */
function translateFixture(id: string, direction: 'forward' | 'back'): Map<string, string> {
  const raw = readJson(join(API_DIR, 'translate', `${id}.${direction}.json`)) as object
  const parsed = TranslateResponseSchema.parse({ failedIds: [], ...raw })
  return new Map(parsed.items.map((item) => [item.id, item.text]))
}

/** 요청 문장마다 Map에서 답을 찾고, 없는 id는 failedIds로 돌려준다 */
function answerFrom(texts: (direction: string) => Map<string, string>): Responder {
  return (request) => {
    const map = texts(request.direction)
    const found = request.items.filter((item) => map.has(item.id))
    return {
      ok: true,
      data: {
        items: found.map((item) => ({ id: item.id, text: map.get(item.id) ?? '' })),
        failedIds: request.items.filter((item) => !map.has(item.id)).map((item) => item.id),
      },
    }
  }
}

/** 가짜 번역문: 한글을 같은 길이의 h로 바꿔 감싼다(한글이 든 번역문은 실패로 본다, FR-07) */
const en = (ko: string): string =>
  `EN(${ko.replace(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/g, 'h')})`

/** 원문을 감싸 돌려주는 응답(forward: EN(..), back: KO(..)) */
const echo = (request: TranslateRequest): TranslateResult => ({
  ok: true,
  data: {
    items: request.items.map((item) => ({
      id: item.id,
      text: request.direction === 'forward' ? en(item.text) : `KO(${item.text})`,
    })),
    failedIds: [],
  },
})

function mockApi(organized: CallApiResult<OrganizeResponse>, respond: Responder = echo) {
  const organize = vi.fn((_memo: string) => Promise.resolve(organized))
  const translate = vi.fn((request: TranslateRequest) => Promise.resolve(respond(request)))
  const api: PipelineApi = { organize, translate }
  return { api, organize, translate }
}

function fixtureApi(id: string) {
  const forward = translateFixture(id, 'forward')
  const back = translateFixture(id, 'back')
  return mockApi(
    { ok: true, data: organizeFixture(id) },
    answerFrom((direction) => (direction === 'forward' ? forward : back)),
  )
}

function inputOf(id: string): BookletInput {
  return loadClean(id).input
}

/** 메모 문장 하나(코드 없음 → free) */
function freeOrganized(ko: string) {
  return { section: 'myCondition' as const, ko, lines: [0], code: null }
}

function organizedOf(kos: readonly string[]): CallApiResult<OrganizeResponse> {
  return { ok: true, data: { sentences: kos.map(freeOrganized) } }
}

function requestsOf(translate: ReturnType<typeof mockApi>['translate'], direction: string) {
  return translate.mock.calls.map(([request]) => request).filter((r) => r.direction === direction)
}

function sentence(state: { sentences: Sentence[] }, id: string): Sentence {
  const found = state.sentences.find((s) => s.id === id)
  if (found === undefined) throw new Error(`no sentence ${id}`)
  return found
}

function isTranslatable(s: Sentence): boolean {
  const length = Array.from(s.ko).length
  return s.kind === 'free' && length >= 1 && length <= TRANSLATE_TEXT_MAX_LENGTH
}

async function runOk(
  input: BookletInput,
  api: PipelineApi,
  onProgress?: (p: PipelineProgress) => void,
) {
  const result = await runPipeline(input, { api, onProgress })
  if (!result.ok) throw new Error(`pipeline failed: ${result.error.kind}`)
  return result.state
}

describe('runPipeline — 예시 10건', () => {
  it.each(CLEAN_IDS)(
    '%s: 빨강 없는 확인 화면 상태가 되고 번역·역번역이 픽스처와 같다',
    async (id) => {
      const forward = translateFixture(id, 'forward')
      const back = translateFixture(id, 'back')
      const { api, organize } = fixtureApi(id)
      const input = inputOf(id)
      const before = structuredClone(input)

      const state = await runOk(input, api)

      expect(input).toEqual(before)
      expect(organize).toHaveBeenCalledWith(input.memo)
      expect(CheckStateSchema.safeParse(state).success).toBe(true)
      const free = state.sentences.filter(isTranslatable)
      expect(free.length).toBeGreaterThan(0)
      for (const s of free) {
        expect(s.translateState).toBe('ok')
        expect(s.translated).toBe(forward.get(s.id))
        expect(s.backTranslated).toBe(back.get(s.id))
      }
      expect(state.results.filter((r) => r.status === 'red')).toEqual([])
      expect(state.sentences.filter((s) => s.status === 'red')).toEqual([])
    },
  )

  it('back 요청은 { id, text }만 담고 text는 그 문장의 번역문이며 어느 한국어 원문과도 같지 않다', async () => {
    for (const id of CLEAN_IDS) {
      const { api, translate } = fixtureApi(id)
      const state = await runOk(inputOf(id), api)
      const kos = new Set(state.sentences.map((s) => s.ko))
      const backItems = requestsOf(translate, 'back').flatMap((r) => r.items)
      expect(backItems.length).toBeGreaterThan(0)
      for (const item of backItems) {
        expect(Object.keys(item).sort()).toEqual(['id', 'text'])
        expect(item.text).toBe(sentence(state, item.id).translated)
        expect(kos.has(item.text)).toBe(false)
      }
    }
  })
})

describe('runPipeline — 정리 실패', () => {
  it.each<ApiErrorKind>(['aiFailed', 'timeout', 'network'])(
    '정리가 %s면 { ok: false, error }이고 번역 호출 0회, 입력 그대로',
    async (kind) => {
      const { api, translate } = mockApi({ ok: false, error: { kind } })
      const input = inputOf('ex01')
      const before = structuredClone(input)

      const result = await runPipeline(input, { api })

      expect(result).toEqual({ ok: false, error: { kind } })
      expect(translate).not.toHaveBeenCalled()
      expect(input).toEqual(before)
    },
  )

  it('정리가 예외를 던지면 aiFailed로 돌려준다', async () => {
    const translate = vi.fn()
    const api: PipelineApi = {
      organize: () => Promise.reject(new Error('boom')),
      translate,
    }
    const result = await runPipeline(inputOf('ex01'), { api })
    expect(result).toEqual({ ok: false, error: { kind: 'aiFailed' } })
    expect(translate).not.toHaveBeenCalled()
  })

  it('정리 실패 시 진행률은 organize만 알린다', async () => {
    const events: PipelineProgress[] = []
    const { api } = mockApi({ ok: false, error: { kind: 'timeout' } })
    await runPipeline(inputOf('ex01'), { api, onProgress: (p) => events.push(p) })
    expect(events).toEqual([{ stage: 'organize' }])
  })
})

describe('runPipeline — 번역 대상 거르기', () => {
  it('ko가 301자인 free 문장은 번역 요청에 없고 forwardFailed + Y5(translated)', async () => {
    const long = '가'.repeat(TRANSLATE_TEXT_MAX_LENGTH + 1)
    const { api, translate } = mockApi(organizedOf([long, '물을 많이 드세요.']))

    const state = await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api)

    const sentIds = translate.mock.calls.flatMap(([r]) => r.items.map((item) => item.id))
    expect(sentIds).not.toContain('m:0')
    expect(sentIds).toContain('m:1')
    const s = sentence(state, 'm:0')
    expect(s.translateState).toBe('forwardFailed')
    expect(s.translated).toBeUndefined()
    expect(s.reasons).toContainEqual(expect.objectContaining({ rule: 'Y5', field: 'translated' }))
    expect(sentence(state, 'm:1').translateState).toBe('ok')
  })

  it('ko가 300자인 free 문장은 번역 대상이다', async () => {
    const edge = '가'.repeat(TRANSLATE_TEXT_MAX_LENGTH)
    const { api } = mockApi(organizedOf([edge]))
    const state = await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api)
    expect(sentence(state, 'm:0').translateState).toBe('ok')
  })

  it('ko가 공백뿐인 free 문장은 번역 요청에 없고 forwardFailed', async () => {
    const { api, translate } = mockApi(organizedOf(['   ']))
    const state = await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api)
    expect(translate).not.toHaveBeenCalled()
    expect(sentence(state, 'm:0').translateState).toBe('forwardFailed')
  })

  it('freeText가 빈 자유 용법 약 문장은 번역 요청에 없고 forwardFailed + Y5(translated)', async () => {
    const base = inputOf('ex01')
    const irregular = {
      ...base.meds[0],
      irregular: true,
      freeText: '',
    } as BookletInput['meds'][number]
    const { api, translate } = mockApi(organizedOf(['짧은 문장']))
    const state = await runOk({ ...base, meds: [irregular], checkedCodes: [] }, api)
    const sentIds = translate.mock.calls.flatMap(([r]) => r.items.map((i) => i.id))
    expect(sentIds).not.toContain('d:0')
    const s = sentence(state, 'd:0')
    expect(s).toMatchObject({ ko: '', kind: 'free', translateState: 'forwardFailed' })
    expect(s.reasons).toContainEqual(expect.objectContaining({ rule: 'Y5', field: 'translated' }))
  })

  it('번역 대상이 0개면 번역 호출 0회', async () => {
    const { api, translate } = mockApi(organizedOf(['']))
    const state = await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api)
    expect(translate).not.toHaveBeenCalled()
    expect(sentence(state, 'm:0').translateState).toBe('forwardFailed')
  })

  it('번역문이 1,200자를 넘으면 back에 보내지 않고 backFailed(translated 유지)', async () => {
    const huge = 'x'.repeat(TRANSLATE_BACK_TEXT_MAX_LENGTH + 1)
    const { api, translate } = mockApi(organizedOf(['짧은 문장', '다른 문장']), (request) =>
      request.direction === 'forward'
        ? {
            ok: true,
            data: {
              items: request.items.map((item) => ({
                id: item.id,
                text: item.id === 'm:0' ? huge : en(item.text),
              })),
              failedIds: [],
            },
          }
        : echo(request),
    )
    const state = await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api)
    const backIds = requestsOf(translate, 'back').flatMap((r) => r.items.map((i) => i.id))
    expect(backIds).toEqual(['m:1'])
    expect(sentence(state, 'm:0')).toMatchObject({ translateState: 'backFailed', translated: huge })
    expect(sentence(state, 'm:1').translateState).toBe('ok')
  })

  it('번역문이 빈 문자열이면 back에 보내지 않고 forwardFailed', async () => {
    const { api, translate } = mockApi(organizedOf(['짧은 문장']), (request) =>
      request.direction === 'forward'
        ? { ok: true, data: { items: [{ id: 'm:0', text: '' }], failedIds: [] } }
        : echo(request),
    )
    const state = await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api)
    expect(requestsOf(translate, 'back')).toEqual([])
    expect(sentence(state, 'm:0').translateState).toBe('forwardFailed')
    expect(sentence(state, 'm:0').translated).toBeUndefined()
  })

  it.each([
    ['한국어 원문을 그대로', (ko: string) => ko],
    ['한글이 섞인 번역문', (ko: string) => `Take 1 tablet ${ko}`],
  ])('forward가 %s 돌려주면 back에 보내지 않고 forwardFailed(FR-07)', async (_label, reply) => {
    const ko = '하루 두 번 식후에 드세요.'
    const { api, translate } = mockApi(organizedOf([ko, '짧은 문장']), (request) =>
      request.direction === 'forward'
        ? {
            ok: true,
            data: {
              items: request.items.map((item) => ({
                id: item.id,
                text: item.id === 'm:0' ? reply(item.text) : en(item.id),
              })),
              failedIds: [],
            },
          }
        : echo(request),
    )
    const state = await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api)
    const backTexts = requestsOf(translate, 'back').flatMap((r) => r.items.map((i) => i.text))
    expect(backTexts.some((text) => /[가-힣]/.test(text))).toBe(false)
    expect(sentence(state, 'm:0').translateState).toBe('forwardFailed')
    expect(sentence(state, 'm:0').translated).toBeUndefined()
    expect(sentence(state, 'm:1').translateState).toBe('ok')
  })
})

describe('runPipeline — 묶음 실패', () => {
  const kos = Array.from({ length: 15 }, (_, i) => `문장 ${i}번을 확인하세요.`)
  const input = (): BookletInput => ({ ...inputOf('ex01'), meds: [], checkedCodes: [] })

  it('forward 묶음 실패 → 그 묶음 forwardFailed, back 실패 → backFailed(translated 유지), 나머지 ok', async () => {
    // 첫 forward 묶음(m:0~m:9)은 실패, back에서는 m:12만 실패
    const { api } = mockApi(organizedOf(kos), (request) => {
      if (request.direction === 'forward' && request.items.some((i) => i.id === 'm:0')) {
        return { ok: false, error: { kind: 'network' } }
      }
      if (request.direction === 'back') {
        const result = echo(request)
        if (!result.ok) return result
        return {
          ok: true,
          data: {
            items: result.data.items.filter((i) => i.id !== 'm:12'),
            failedIds: ['m:12'],
          },
        }
      }
      return echo(request)
    })

    const state = await runOk(input(), api)

    for (let i = 0; i < 10; i += 1) {
      const s = sentence(state, `m:${i}`)
      expect(s.translateState).toBe('forwardFailed')
      expect(s.translated).toBeUndefined()
      expect(s.backTranslated).toBeUndefined()
      expect(s.reasons).toContainEqual(expect.objectContaining({ rule: 'Y5', field: 'translated' }))
    }
    const failedBack = sentence(state, 'm:12')
    expect(failedBack.translateState).toBe('backFailed')
    expect(failedBack.translated).toBe(en(kos[12] ?? ''))
    expect(failedBack.backTranslated).toBeUndefined()
    expect(failedBack.reasons).toContainEqual(
      expect.objectContaining({ rule: 'Y5', field: 'backTranslated' }),
    )
    for (const i of [10, 11, 13, 14]) {
      const s = sentence(state, `m:${i}`)
      expect(s.translateState).toBe('ok')
      expect(s.translated).toBe(en(kos[i] ?? ''))
      expect(s.backTranslated).toBe(`KO(${en(kos[i] ?? '')})`)
    }
  })

  it('모든 free 문장에 단계 B 결과가 있다', async () => {
    const { api } = mockApi(organizedOf(kos), (request) =>
      request.direction === 'back' ? { ok: false, error: { kind: 'aiFailed' } } : echo(request),
    )
    const state = await runOk(input(), api)
    for (const s of state.sentences.filter((x) => x.kind === 'free')) {
      const result = state.results.find((r) => r.target.kind === 'sentence' && r.target.id === s.id)
      expect(result?.reasons).toContainEqual(
        expect.objectContaining({ rule: 'Y5', field: 'backTranslated' }),
      )
    }
  })

  it('translate가 예외를 던져도 runPipeline은 결과를 돌려준다', async () => {
    const api: PipelineApi = {
      organize: () => Promise.resolve(organizedOf(['문장'])),
      translate: () => Promise.reject(new Error('boom')),
    }
    const state = await runOk(input(), api)
    expect(sentence(state, 'm:0').translateState).toBe('forwardFailed')
  })
})

describe('runPipeline — 진행률', () => {
  it('organize → check → translate… → back… → done, done이 0에서 total까지 늘어난다', async () => {
    const kos = Array.from({ length: 23 }, (_, i) => `문장 ${i}`)
    const events: PipelineProgress[] = []
    const { api } = mockApi(organizedOf(kos))

    await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api, (p) => events.push(p))

    const stages = events.map((e) => e.stage)
    expect(stages[0]).toBe('organize')
    expect(stages[1]).toBe('check')
    expect(stages.at(-1)).toBe('done')
    const translate = events.filter((e) => e.stage === 'translate')
    const back = events.filter((e) => e.stage === 'back')
    expect(stages).toEqual([
      'organize',
      'check',
      ...translate.map(() => 'translate'),
      ...back.map(() => 'back'),
      'done',
    ])
    for (const list of [translate, back]) {
      const dones = list.map((e) => ('done' in e ? e.done : -1))
      expect(dones[0]).toBe(0)
      expect(dones.at(-1)).toBe(23)
      expect([...dones].sort((a, b) => a - b)).toEqual(dones)
      expect(list.every((e) => 'total' in e && e.total === 23)).toBe(true)
    }
    expect(translate.map((e) => ('done' in e ? e.done : -1))).toEqual([0, 10, 20, 23])
  })

  it('번역 대상이 0개면 translate·back은 0/0 한 번씩 알린다', async () => {
    const events: PipelineProgress[] = []
    const { api } = mockApi(organizedOf([]))
    await runOk({ ...inputOf('ex01'), meds: [], checkedCodes: [] }, api, (p) => events.push(p))
    expect(events).toEqual([
      { stage: 'organize' },
      { stage: 'check' },
      { stage: 'translate', done: 0, total: 0 },
      { stage: 'back', done: 0, total: 0 },
      { stage: 'done' },
    ])
  })

  it('onProgress가 던져도 처리 흐름은 끝까지 간다', async () => {
    const { api } = mockApi(organizedOf(['문장 하나']))
    const result = await runPipeline(
      { ...inputOf('ex01'), meds: [], checkedCodes: [] },
      {
        api,
        onProgress: () => {
          throw new Error('ui')
        },
      },
    )
    expect(result.ok).toBe(true)
    if (result.ok) expect(sentence(result.state, 'm:0').translateState).toBe('ok')
  })
})

describe('runPipeline — 결정성', () => {
  /** 호출 순서의 역순으로 끝나는 응답(먼저 보낸 묶음이 가장 늦게 끝난다) */
  function delayedApi(delays: (callIndex: number) => number) {
    let calls = 0
    const translate = vi.fn((request: TranslateRequest) => {
      const delay = delays(calls)
      calls += 1
      return new Promise<TranslateResult>((resolve) => {
        setTimeout(() => resolve(echo(request)), delay)
      })
    })
    return translate
  }

  it('묶음 완료 순서를 뒤섞어도 같은 입력·응답이면 같은 state', async () => {
    const kos = Array.from({ length: 35 }, (_, i) => `문장 ${i}을 지키세요.`)
    const input: BookletInput = { ...inputOf('ex01'), meds: [], checkedCodes: [] }
    const organized = organizedOf(kos)

    const fast = await runOk(input, {
      organize: () => Promise.resolve(organized),
      translate: delayedApi(() => 0),
    })
    const shuffled = await runOk(input, {
      organize: () => Promise.resolve(organized),
      translate: delayedApi((i) => [15, 1, 8, 3, 12, 0, 6, 9][i % 8] ?? 0),
    })

    expect(shuffled).toEqual(fast)
    expect(shuffled.sentences.map((s) => s.id)).toEqual(kos.map((_, i) => `m:${i}`))
  })

  it('예시 입력에서도 두 번 실행한 state가 같다', async () => {
    const first = await runOk(inputOf('ex03'), fixtureApi('ex03').api)
    const second = await runOk(inputOf('ex03'), fixtureApi('ex03').api)
    expect(second).toEqual(first)
  })
})

describe('src/pipeline/index.ts 공개 API', () => {
  it('runPipeline·callApi·defaultPipelineApi·계약 스키마를 내보낸다', async () => {
    const pipeline = await import('./index.ts')
    expect(pipeline.runPipeline).toBe(runPipeline)
    expect(typeof pipeline.callApi).toBe('function')
    expect(typeof pipeline.defaultPipelineApi.organize).toBe('function')
    expect(typeof pipeline.defaultPipelineApi.translate).toBe('function')
    expect(pipeline.OrganizeResponseSchema).toBe(OrganizeResponseSchema)
    expect(pipeline.TranslateResponseSchema).toBe(TranslateResponseSchema)
    for (const name of [
      'OrganizeRequestSchema',
      'TranslateRequestSchema',
      'TRANSLATE_TEXT_MAX_LENGTH',
      'TRANSLATE_BACK_TEXT_MAX_LENGTH',
    ]) {
      expect(pipeline).toHaveProperty(name)
    }
  })
})
