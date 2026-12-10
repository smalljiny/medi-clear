import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadClean } from '../../fixtures/examples/checkFixtures.ts'
import { type CheckState, CheckStateSchema } from '../check/index.ts'
import type { CheckResult, Reason, Sentence } from '../domain/index.ts'
import type { ApiErrorKind, CallApiResult } from './aiClient.ts'
import type { PipelineApi } from './api.ts'
import { retrySentence } from './index.ts'
import type { TranslateRequest, TranslateResponse } from './translateContract.ts'

type TranslateResult = CallApiResult<TranslateResponse>
type Responder = (request: TranslateRequest) => TranslateResult | Promise<TranslateResult>

/** 가짜 번역문: 한글을 같은 길이의 h로 바꿔 감싼다(한글이 든 번역문은 실패로 본다, FR-07) */
const en = (ko: string): string =>
  `EN(${ko.replace(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/g, 'h')})`

/** 원문을 감싸 돌려주는 응답(forward: EN(..), back: 원래 한국어 그대로) */
function echoBack(ko: string): Responder {
  return (request) => ({
    ok: true,
    data: {
      items: request.items.map((item) => ({
        id: item.id,
        text: request.direction === 'forward' ? en(item.text) : ko,
      })),
      failedIds: [],
    },
  })
}

function mockApi(respond: Responder) {
  const translate = vi.fn((request: TranslateRequest) => Promise.resolve(respond(request)))
  const api: PipelineApi = { organize: vi.fn(), translate }
  return { api, translate }
}

function ok(items: { id: string; text: string }[], failedIds: string[] = []): TranslateResult {
  return { ok: true, data: { items, failedIds } }
}

function fail(kind: ApiErrorKind): TranslateResult {
  return { ok: false, error: { kind } }
}

/** 순서대로 응답을 돌려주는 mock(호출마다 하나씩 소비) */
function sequence(...results: TranslateResult[]): Responder {
  let index = 0
  return () => {
    const result = results[index] ?? fail('aiFailed')
    index += 1
    return result
  }
}

function find(state: CheckState, id: string): Sentence {
  const found = state.sentences.find((s) => s.id === id)
  if (found === undefined) throw new Error(`no sentence ${id}`)
  return found
}

/** 단계 A 사유(field 없음). 다시 시도 뒤에도 남아야 한다 */
const STAGE_A_REASON: Reason = { rule: 'R1', message: '근거 줄 확인 필요' }
/** 지난 단계 B 사유. 다시 시도 뒤 새 단계 B 사유로 바뀌어야 한다 */
const OLD_Y5: Reason = { rule: 'Y5', message: '역번역 없음', field: 'backTranslated' }

/** 다른 문장·약 행의 기존 결과. 다시 시도 뒤에도 그대로 남아야 한다 */
const OTHER_REASON: Reason = { rule: 'Y7', message: '이전 결과', field: 'backTranslated' }

/**
 * ex01의 m3를 patch로 바꾼 상태(m3: «짠 음식은 피하세요. 국물은 절반만 드세요.»).
 * 다른 문장은 confirmed true, 모든 문장과 약 행 0에 비어 있지 않은 결과를 넣어
 * 다시 시도가 다른 결과를 건드리면 드러나게 한다
 */
function stateWith(patch: (s: Sentence) => Sentence, id = 'm3'): CheckState {
  const base = loadClean('ex01')
  const sentences = base.sentences.map((s) => (s.id === id ? patch(s) : { ...s, confirmed: true }))
  const results: CheckResult[] = [
    ...sentences.map(
      (s): CheckResult => ({
        target: { kind: 'sentence', id: s.id },
        status: 'yellow',
        reasons: [OTHER_REASON],
      }),
    ),
    { target: { kind: 'med', index: 0 }, status: 'yellow', reasons: [OTHER_REASON] },
  ]
  return { ...base, sentences, results }
}

function withoutTranslation(s: Sentence): Sentence {
  const { translated: _t, backTranslated: _b, ...rest } = s
  return rest
}

const M3_KO = '짠 음식은 피하세요. 국물은 절반만 드세요.'
const M3_EN = 'Avoid salty food. Eat only half of the soup.'

function backFailedState(translated = M3_EN): CheckState {
  return stateWith((s) => ({
    ...withoutTranslation(s),
    translated,
    translateState: 'backFailed',
    status: 'yellow',
    reasons: [STAGE_A_REASON, OLD_Y5],
    confirmed: true,
  }))
}

function forwardFailedState(ko = M3_KO): CheckState {
  return stateWith((s) => ({
    ...withoutTranslation(s),
    ko,
    translateState: 'forwardFailed',
    status: 'yellow',
    reasons: [STAGE_A_REASON, { rule: 'Y5', message: '번역 없음', field: 'translated' }],
    confirmed: true,
  }))
}

/** 대상 문장 말고 모든 문장·결과가 그대로인가 */
function expectOthersUnchanged(before: CheckState, after: CheckState, id = 'm3'): void {
  expect(after.sentences.filter((s) => s.id !== id)).toEqual(
    before.sentences.filter((s) => s.id !== id),
  )
  const otherResults = (state: CheckState) =>
    state.results.filter((r) => !(r.target.kind === 'sentence' && r.target.id === id))
  // 비교할 결과가 없으면 이 검사는 아무것도 확인하지 않는다
  expect(otherResults(before).length).toBeGreaterThan(1)
  expect(otherResults(after)).toEqual(otherResults(before))
}

describe('retrySentence — 손대지 않는 경우', () => {
  it.each([
    ['없는 id', 'nope'],
    ['dose 문장', 'd0'],
    ['phrase 문장', 'c-AWAY_CHILDREN'],
  ])('%s → 입력 state 그대로, 호출 0회, error 없음', async (_label, id) => {
    const state = loadClean('ex01')
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, id, { api })
    expect(result.state).toBe(state)
    expect(result.error).toBeUndefined()
    expect(translate).not.toHaveBeenCalled()
  })

  it('free지만 notNeeded → 입력 state 그대로, 호출 0회', async () => {
    const state = stateWith((s) => ({ ...withoutTranslation(s), translateState: 'notNeeded' }))
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })
    expect(result.state).toBe(state)
    expect(result.error).toBeUndefined()
    expect(translate).not.toHaveBeenCalled()
  })
})

describe('retrySentence — backFailed', () => {
  it('translated가 있으면 back만 1회 요청하고 성공하면 ok, confirmed false', async () => {
    const state = backFailedState()
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })

    expect(translate).toHaveBeenCalledTimes(1)
    expect(translate.mock.calls[0]?.[0]).toEqual({
      direction: 'back',
      lang: 'en',
      items: [{ id: 'm3', text: M3_EN }],
    })
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('ok')
    expect(s.translated).toBe(M3_EN)
    expect(s.backTranslated).toBe(M3_KO)
    expect(s.confirmed).toBe(false)
    expect(result.error).toBeUndefined()
    expectOthersUnchanged(state, result.state)
  })

  it('단계 B를 다시 돌린다: 단계 A 사유는 남고 단계 B 사유만 바뀐다', async () => {
    const state = backFailedState()
    const { api } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })
    const s = find(result.state, 'm3')
    expect(s.reasons).toEqual([STAGE_A_REASON])
    const r = result.state.results.find((x) => x.target.kind === 'sentence' && x.target.id === 'm3')
    expect(r?.reasons).toEqual([STAGE_A_REASON])
  })

  it('back 실패 → backFailed(translated 유지) + 그 kind', async () => {
    const state = backFailedState()
    const { api, translate } = mockApi(sequence(fail('timeout')))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate).toHaveBeenCalledTimes(1)
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('backFailed')
    expect(s.translated).toBe(M3_EN)
    expect(s.backTranslated).toBeUndefined()
    expect(s.confirmed).toBe(false)
    expect(s.reasons).toEqual([STAGE_A_REASON, expect.objectContaining({ rule: 'Y5' })])
    expect(result.error).toEqual({ kind: 'timeout' })
    expectOthersUnchanged(state, result.state)
  })

  it('back에서 failedIds → error.kind aiFailed(D10)', async () => {
    const state = backFailedState()
    const { api } = mockApi(sequence(ok([], ['m3'])))
    const result = await retrySentence(state, 'm3', { api })
    expect(find(result.state, 'm3').translateState).toBe('backFailed')
    expect(result.error).toEqual({ kind: 'aiFailed' })
  })

  it('back에서 빈 역번역 → backFailed + aiFailed', async () => {
    const state = backFailedState()
    const { api } = mockApi(sequence(ok([{ id: 'm3', text: '  ' }])))
    const result = await retrySentence(state, 'm3', { api })
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('backFailed')
    expect(s.backTranslated).toBeUndefined()
    expect(result.error).toEqual({ kind: 'aiFailed' })
  })

  it('translated가 1,200자를 넘으면 호출 0회, backFailed·translated 유지, error 없음', async () => {
    const long = 'a'.repeat(1201)
    const state = backFailedState(long)
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate).not.toHaveBeenCalled()
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('backFailed')
    expect(s.translated).toBe(long)
    expect(s.confirmed).toBe(false)
    expect(result.error).toBeUndefined()
  })

  it('translated가 정확히 1,200자(코드 포인트)면 back을 보낸다', async () => {
    const text = '😀'.repeat(1200)
    const state = backFailedState(text)
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate).toHaveBeenCalledTimes(1)
    expect(find(result.state, 'm3').translateState).toBe('ok')
  })

  it.each([
    ['비어 있음', ''],
    ['공백뿐', '   '],
  ])('translated가 %s이면 forward → back', async (_label, translated) => {
    const state = backFailedState(translated)
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate.mock.calls.map(([r]) => r.direction)).toEqual(['forward', 'back'])
    const s = find(result.state, 'm3')
    expect(s.translated).toBe(en(M3_KO))
    expect(s.translateState).toBe('ok')
  })
})

describe('retrySentence — forward → back', () => {
  it('forwardFailed → forward(ko) → back(번역문) 순서로 부르고 성공하면 ok', async () => {
    const state = forwardFailedState()
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })

    expect(translate.mock.calls.map(([r]) => r)).toEqual([
      { direction: 'forward', lang: 'en', items: [{ id: 'm3', text: M3_KO }] },
      { direction: 'back', lang: 'en', items: [{ id: 'm3', text: en(M3_KO) }] },
    ])
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('ok')
    expect(s.translated).toBe(en(M3_KO))
    expect(s.backTranslated).toBe(M3_KO)
    expect(s.confirmed).toBe(false)
    expect(s.reasons).toEqual([STAGE_A_REASON])
    expect(result.error).toBeUndefined()
    expectOthersUnchanged(state, result.state)
  })

  it('ko가 바뀐 ok 문장(옛 번역 있음) → 옛 번역을 지우고 새 ko로 forward → back', async () => {
    const newKo = '짠 음식은 피하세요.'
    const state = stateWith((s) => ({ ...s, ko: newKo, translateState: 'ok', confirmed: true }))
    const { api, translate } = mockApi(echoBack(newKo))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate.mock.calls.map(([r]) => [r.direction, r.items])).toEqual([
      ['forward', [{ id: 'm3', text: newKo }]],
      ['back', [{ id: 'm3', text: en(newKo) }]],
    ])
    const s = find(result.state, 'm3')
    expect(s.translated).toBe(en(newKo))
    expect(s.backTranslated).toBe(newKo)
    expect(s.translateState).toBe('ok')
    expect(s.confirmed).toBe(false)
    expectOthersUnchanged(state, result.state)
  })

  it.each([
    ['호출 실패 network', sequence(fail('network')), 'network'],
    ['failedIds', sequence(ok([], ['m3'])), 'aiFailed'],
    ['빈 번역문', sequence(ok([{ id: 'm3', text: ' ' }])), 'aiFailed'],
    ['한국어 원문 그대로(FR-07)', sequence(ok([{ id: 'm3', text: M3_KO }])), 'aiFailed'],
    ['한글이 섞인 번역문(FR-07)', sequence(ok([{ id: 'm3', text: `Avoid ${M3_KO}` }])), 'aiFailed'],
    [
      'api가 던짐',
      () => {
        throw new Error('boom')
      },
      'aiFailed',
    ],
  ] as const)(
    'forward 실패(%s) → forwardFailed(번역 필드 없음) + error',
    async (_label, respond, kind) => {
      const state = stateWith((s) => ({ ...s, translateState: 'ok', confirmed: true }))
      const { api, translate } = mockApi(respond)
      const result = await retrySentence(state, 'm3', { api })
      expect(translate).toHaveBeenCalledTimes(1)
      const s = find(result.state, 'm3')
      expect(s.translateState).toBe('forwardFailed')
      expect(s.translated).toBeUndefined()
      expect(s.backTranslated).toBeUndefined()
      expect(s.confirmed).toBe(false)
      expect(s.reasons).toEqual([expect.objectContaining({ rule: 'Y5', field: 'translated' })])
      expect(result.error).toEqual({ kind })
      expectOthersUnchanged(state, result.state)
    },
  )

  it('backFailed인데 translated에 한글이 있으면 back에 보내지 않고 forward → back(FR-07)', async () => {
    const state = stateWith((s) => ({
      ...withoutTranslation(s),
      translated: M3_KO,
      translateState: 'backFailed',
    }))
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate.mock.calls.map(([r]) => [r.direction, r.items])).toEqual([
      ['forward', [{ id: 'm3', text: M3_KO }]],
      ['back', [{ id: 'm3', text: en(M3_KO) }]],
    ])
    expect(find(result.state, 'm3').translateState).toBe('ok')
  })

  it('forward 성공 뒤 back 실패 → backFailed(translated 유지) + 마지막 호출의 kind', async () => {
    const state = forwardFailedState()
    const { api, translate } = mockApi(
      sequence(ok([{ id: 'm3', text: M3_EN }]), fail('badRequest')),
    )
    const result = await retrySentence(state, 'm3', { api })
    expect(translate).toHaveBeenCalledTimes(2)
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('backFailed')
    expect(s.translated).toBe(M3_EN)
    expect(s.backTranslated).toBeUndefined()
    expect(result.error).toEqual({ kind: 'badRequest' })
  })

  it('forward 번역문이 1,200자를 넘으면 back 없이 backFailed, error 없음', async () => {
    const long = 'b'.repeat(1201)
    const state = forwardFailedState()
    const { api, translate } = mockApi(sequence(ok([{ id: 'm3', text: long }])))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate).toHaveBeenCalledTimes(1)
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('backFailed')
    expect(s.translated).toBe(long)
    expect(result.error).toBeUndefined()
  })

  it.each([
    ['빈 ko', ''],
    ['공백뿐 ko', '   '],
    ['301자 ko', '가'.repeat(301)],
  ])('%s → 호출 0회, 번역 필드 없이 forwardFailed, error 없음', async (_label, ko) => {
    const state = stateWith((s) => ({ ...s, ko, translateState: 'ok', confirmed: true }))
    const { api, translate } = mockApi(echoBack(M3_KO))
    const result = await retrySentence(state, 'm3', { api })
    expect(translate).not.toHaveBeenCalled()
    const s = find(result.state, 'm3')
    expect(s.translateState).toBe('forwardFailed')
    expect(s.translated).toBeUndefined()
    expect(s.backTranslated).toBeUndefined()
    expect(s.confirmed).toBe(false)
    expect(result.error).toBeUndefined()
  })

  it('300자 ko는 forward를 보낸다', async () => {
    const ko = '가'.repeat(300)
    const state = forwardFailedState(ko)
    const { api, translate } = mockApi(echoBack(ko))
    await retrySentence(state, 'm3', { api })
    expect(translate.mock.calls[0]?.[0].items).toEqual([{ id: 'm3', text: ko }])
  })
})

describe('retrySentence — 불변·스키마', () => {
  it.each([
    ['forward → back 성공', () => forwardFailedState(), echoBack(M3_KO)],
    ['forward 실패', () => forwardFailedState(), sequence(fail('network'))],
    ['back 실패', () => backFailedState(), sequence(fail('timeout'))],
    ['번역문 1,200자 초과(호출 없음)', () => backFailedState('a'.repeat(1201)), echoBack(M3_KO)],
  ] as const)(
    '%s: 입력 state를 바꾸지 않고 결과는 CheckStateSchema를 통과한다',
    async (_label, makeState, respond) => {
      const state = makeState()
      const snapshot = structuredClone(state)
      const { api } = mockApi(respond)
      const result = await retrySentence(state, 'm3', { api })
      expect(state).toEqual(snapshot)
      expect(() => CheckStateSchema.parse(result.state)).not.toThrow()
    },
  )
})

describe('retrySentence — 기본 어댑터(retries: 1)', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it.each([
    ['back', backFailedState, 'backFailed'],
    ['forward', forwardFailedState, 'forwardFailed'],
  ] as const)(
    '%s 호출이 5xx면 fetch를 2회 부르고(다음 호출 없음) error.kind aiFailed, 예외 없음',
    async (_label, makeState, translateState) => {
      const fetchMock = vi.fn(() => Promise.resolve(new Response('{}', { status: 500 })))
      globalThis.fetch = fetchMock
      const result = await retrySentence(makeState(), 'm3')
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(result.error).toEqual({ kind: 'aiFailed' })
      expect(find(result.state, 'm3').translateState).toBe(translateState)
    },
  )
})
