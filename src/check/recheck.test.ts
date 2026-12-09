import { describe, expect, it } from 'vitest'
import type { CheckResult, Medication, Reason, RuleId, Sentence } from '../domain/index.ts'
import { fillDose } from '../phrases/index.ts'
import {
  type Change,
  type CheckState,
  checkStageA,
  checkStageB,
  recheck,
  type StageAOptions,
} from './index.ts'

// 테스트용 문장. 기본은 메모 0번 줄을 근거로 둔 free 문장(번역·역번역 성공)
function sentence(id: string, ko: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'dont',
    ko,
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    translated: ko,
    backTranslated: ko,
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: true,
    ...overrides,
  }
}

// 메모 근거 검수 문장(정리에서 코드로 치환된 문장)
function memoPhrase(id: string, code: string, line = 0): Sentence {
  return {
    id,
    section: 'dont',
    ko: '술을 마시지 마세요.',
    evidence: { type: 'memo', lines: [line] },
    kind: 'phrase',
    code,
    aiTranslated: false,
    status: 'phrase',
    reasons: [],
    translateState: 'notNeeded',
    confirmed: true,
  }
}

// 체크 근거 검수 문장
function checkedPhrase(id: string, code: string): Sentence {
  return { ...memoPhrase(id, code), evidence: { type: 'checked', code } }
}

// 약 표 행 근거 문장
function rxSentence(id: string, medIndex: number, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'myMeds',
    ko: '이전 복용 문장',
    evidence: { type: 'prescription', medIndex },
    kind: 'dose',
    aiTranslated: false,
    status: 'phrase',
    reasons: [],
    translateState: 'notNeeded',
    confirmed: true,
    ...overrides,
  }
}

function med(overrides: Partial<Medication> = {}): Medication {
  return {
    productName: '노바스크정5밀리그램',
    ingredientCode: 'C08CA01',
    dose: 1,
    unitCode: 'TAB',
    frequency: 1,
    slots: [{ slot: 'morning' }],
    days: 7,
    irregular: false,
    confirmed: true,
    manualFields: [],
    source: 'krcore',
    ...overrides,
  }
}

function state(overrides: Partial<CheckState> = {}, input: Partial<CheckState['input']> = {}) {
  const base: CheckState = {
    input: {
      lang: 'en',
      memo: '3일 샤워 금지\n술 금지',
      wardPhone: '02-000-0000',
      dischargeDate: '2026-12-10',
      checkedCodes: [],
      meds: [],
      ...input,
    },
    sentences: [],
    removed: [],
    results: [],
  }
  return { ...base, ...overrides }
}

// 검수 문장 한국어를 고정한다
const options: StageAOptions = { phraseKo: () => '술을 마시지 마세요.' }

// 중첩 객체까지 얼린다
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

const rules = (reasons: readonly Reason[]): RuleId[] => reasons.map((reason) => reason.rule)

function sentenceOf(s: CheckState, id: string): Sentence {
  const found = s.sentences.find((x) => x.id === id)
  if (found === undefined) throw new Error(`문장 없음: ${id}`)
  return found
}

function resultOf(list: readonly CheckResult[], id: string): CheckResult | undefined {
  return list.find((r) => r.target.kind === 'sentence' && r.target.id === id)
}

function medResultOf(list: readonly CheckResult[], index: number): CheckResult | undefined {
  return list.find((r) => r.target.kind === 'med' && r.target.index === index)
}

// 단계 A까지 돌린 뒤 모든 대상을 확인 완료로 둔 상태
function checkedState(base: CheckState): CheckState {
  const { state: next } = checkStageA(base, options)
  return {
    ...next,
    sentences: next.sentences.map((s) => ({ ...s, confirmed: true })),
    input: { ...next.input, meds: next.input.meds.map((m) => ({ ...m, confirmed: true })) },
  }
}

const Y5_FORWARD: Reason = {
  rule: 'Y5',
  message: '번역 없음 — 다시 번역 필요',
  field: 'translated',
}

describe('recheck — 문장 고치기 (spec §3.5 문장 행)', () => {
  const base = () =>
    checkedState(
      state({
        sentences: [
          sentence('s1', '3일 동안 샤워하지 마세요.'),
          sentence('s2', '술을 마시지 마세요.', { evidence: { type: 'memo', lines: [1] } }),
        ],
      }),
    )

  it('free 문장의 ko를 고치면 그 문장만 단계 A로 다시 판정하고 확인 전으로 되돌린다', () => {
    const before = base()
    const { state: next, results } = recheck(
      before,
      { kind: 'sentence', id: 's1', ko: '7일 동안 샤워하지 마세요.' },
      options,
    )
    const s1 = sentenceOf(next, 's1')
    expect(s1.ko).toBe('7일 동안 샤워하지 마세요.')
    expect(s1.confirmed).toBe(false)
    expect(rules(s1.reasons)).toContain('R2m')
    expect(s1.status).toBe('red')
    expect(results).toHaveLength(1)
    expect(results[0]?.target).toEqual({ kind: 'sentence', id: 's1' })
    expect(resultOf(next.results, 's1')).toEqual(results[0])
  })

  it('free 문장의 ko를 고치면 번역을 지우고 forwardFailed + Y5로 둔다(G6)', () => {
    const { state: next, results } = recheck(
      base(),
      { kind: 'sentence', id: 's1', ko: '3일 동안 샤워하지 마세요!' },
      options,
    )
    const s1 = sentenceOf(next, 's1')
    expect(s1.translated).toBeUndefined()
    expect(s1.backTranslated).toBeUndefined()
    expect(s1.translateState).toBe('forwardFailed')
    expect(s1.reasons).toEqual([Y5_FORWARD])
    expect(s1.status).toBe('yellow')
    expect(results[0]?.reasons).toEqual([Y5_FORWARD])
  })

  it('번역을 지운 문장은 단계 B를 다시 불러도 Y5가 겹치지 않는다', () => {
    const { state: next } = recheck(
      base(),
      { kind: 'sentence', id: 's1', ko: '3일 동안 샤워하지 마세요!' },
      options,
    )
    const { results } = checkStageB(next, 's1')
    expect(results[0]?.reasons).toEqual([Y5_FORWARD])
  })

  it('영향받지 않은 문장의 CheckResult와 confirmed는 그대로다', () => {
    const before = base()
    const { state: next } = recheck(
      before,
      { kind: 'sentence', id: 's1', ko: '7일 동안 샤워하지 마세요.' },
      options,
    )
    expect(resultOf(next.results, 's2')).toEqual(resultOf(before.results, 's2'))
    expect(sentenceOf(next, 's2')).toEqual(sentenceOf(before, 's2'))
    expect(next.input.meds).toEqual(before.input.meds)
  })

  it('evidenceLines만 고친 free 문장은 번역과 단계 B 사유를 남긴다', () => {
    const stageBReason: Reason = { rule: 'R2t', message: '번역문 숫자 다름', field: 'translated' }
    const before = state(
      {
        sentences: [
          sentence('s1', '술을 마시지 마세요.', {
            evidence: { type: 'memo', lines: [0] },
            reasons: [stageBReason],
            status: 'red',
          }),
        ],
      },
      {},
    )
    const { state: next, results } = recheck(
      before,
      { kind: 'sentence', id: 's1', evidenceLines: [1] },
      options,
    )
    const s1 = sentenceOf(next, 's1')
    expect(s1.evidence).toEqual({ type: 'memo', lines: [1] })
    expect(s1.translated).toBe('술을 마시지 마세요.')
    expect(s1.translateState).toBe('ok')
    expect(s1.reasons).toEqual([stageBReason])
    expect(s1.status).toBe('red')
    expect(s1.confirmed).toBe(false)
    expect(results).toHaveLength(1)
  })

  it('R1 문장이 다른 줄을 근거로 고르면 R1이 풀린다', () => {
    const before = checkedState(
      state({
        sentences: [
          sentence('s1', '술을 마시지 마세요.', { evidence: { type: 'memo', lines: [] } }),
        ],
      }),
    )
    expect(rules(sentenceOf(before, 's1').reasons)).toContain('R1')
    const { state: next } = recheck(
      before,
      { kind: 'sentence', id: 's1', evidenceLines: [1] },
      options,
    )
    expect(rules(sentenceOf(next, 's1').reasons)).not.toContain('R1')
  })

  it('검수 문장의 ko를 고치면 free 문장이 되고 code를 지우며 aiTranslated가 true다', () => {
    const before = checkedState(state({ sentences: [memoPhrase('p1', 'NO_ALCOHOL', 1)] }))
    const { state: next, results } = recheck(
      before,
      { kind: 'sentence', id: 'p1', ko: '술과 담배를 하지 마세요.' },
      options,
    )
    const p1 = sentenceOf(next, 'p1')
    expect(p1.kind).toBe('free')
    expect(p1.code).toBeUndefined()
    expect(p1.aiTranslated).toBe(true)
    expect(p1.ko).toBe('술과 담배를 하지 마세요.')
    expect(p1.translateState).toBe('forwardFailed')
    expect(rules(p1.reasons)).toContain('Y5')
    expect(p1.confirmed).toBe(false)
    expect(results).toHaveLength(1)
  })

  it('ko가 이전과 같으면 문장 종류와 번역을 바꾸지 않는다', () => {
    const before = base()
    const { state: next } = recheck(
      before,
      { kind: 'sentence', id: 's1', ko: '3일 동안 샤워하지 마세요.' },
      options,
    )
    const s1 = sentenceOf(next, 's1')
    expect(s1.translateState).toBe('ok')
    expect(s1.translated).toBe('3일 동안 샤워하지 마세요.')
    expect(s1.confirmed).toBe(false)
  })

  it('code를 고르면 그 코드의 검수 문장이 되고 번역이 필요 없다', () => {
    const before = base()
    const { state: next } = recheck(
      before,
      { kind: 'sentence', id: 's2', code: 'NO_ALCOHOL' },
      options,
    )
    const s2 = sentenceOf(next, 's2')
    expect(s2.kind).toBe('phrase')
    expect(s2.code).toBe('NO_ALCOHOL')
    expect(s2.ko).toBe('술을 마시지 마세요.')
    expect(s2.aiTranslated).toBe(false)
    expect(s2.translateState).toBe('notNeeded')
    expect(s2.translated).toBeUndefined()
    expect(s2.backTranslated).toBeUndefined()
    expect(s2.status).toBe('phrase')
    expect(s2.confirmed).toBe(false)
  })

  it('사전에 없는 code를 고르면 기존 한국어를 남긴다', () => {
    const { state: next } = recheck(
      base(),
      { kind: 'sentence', id: 's2', code: 'UNKNOWN' },
      { phraseKo: () => undefined },
    )
    const s2 = sentenceOf(next, 's2')
    expect(s2.kind).toBe('phrase')
    expect(s2.ko).toBe('술을 마시지 마세요.')
  })

  it('기본 옵션은 번들 데이터의 한국어 검수 문장을 쓴다', () => {
    const { state: next } = recheck(base(), { kind: 'sentence', id: 's2', code: 'WITH_WATER' })
    expect(sentenceOf(next, 's2').ko).toBe('약은 물 한 컵과 함께 드세요.')
  })

  it('복용 문장(dose)의 ko를 고치면 free 문장이 된다', () => {
    const before = state({ sentences: [rxSentence('d1', 0)] }, { meds: [med()] })
    const { state: next } = recheck(before, { kind: 'sentence', id: 'd1', ko: '아침에 1정' })
    const d1 = sentenceOf(next, 'd1')
    expect(d1.kind).toBe('free')
    expect(d1.translateState).toBe('forwardFailed')
    expect(d1.evidence).toEqual({ type: 'prescription', medIndex: 0 })
  })

  it('checked 문장의 근거 줄을 고르면 메모 근거 문장이 된다', () => {
    const before = state({ sentences: [checkedPhrase('c1', 'NO_ALCOHOL')] })
    const { state: next } = recheck(
      before,
      { kind: 'sentence', id: 'c1', evidenceLines: [1] },
      options,
    )
    expect(sentenceOf(next, 'c1').evidence).toEqual({ type: 'memo', lines: [1] })
  })

  it('없는 문장 id면 상태 그대로, results는 빈 배열이다', () => {
    const before = base()
    const out = recheck(before, { kind: 'sentence', id: 'nope', ko: 'x' }, options)
    expect(out.state).toBe(before)
    expect(out.results).toEqual([])
  })
})

describe('recheck — 메모 줄 고치기 (spec §3.5 메모 줄 행)', () => {
  const base = () =>
    checkedState(
      state({
        sentences: [
          sentence('s1', '3일 동안 샤워하지 마세요.'),
          sentence('s2', '술을 마시지 마세요.', { evidence: { type: 'memo', lines: [1] } }),
          sentence('s3', '샤워와 술은 안 됩니다.', { evidence: { type: 'memo', lines: [0, 1] } }),
        ],
      }),
    )

  it('줄을 고치면 memo가 바뀌고 그 줄을 근거로 쓰는 문장만 다시 판정한다', () => {
    const before = base()
    const { state: next, results } = recheck(
      before,
      { kind: 'memoLine', line: 0, text: '5일 샤워 금지' },
      options,
    )
    expect(next.input.memo).toBe('5일 샤워 금지\n술 금지')
    const ids = results.flatMap((r) => (r.target.kind === 'sentence' ? [r.target.id] : []))
    expect(ids).toEqual(['s1', 's3'])
    expect(rules(sentenceOf(next, 's1').reasons)).toContain('R2m')
    expect(sentenceOf(next, 's1').confirmed).toBe(false)
    expect(sentenceOf(next, 's3').confirmed).toBe(false)
    // 그 줄을 쓰지 않는 문장은 그대로
    expect(sentenceOf(next, 's2')).toEqual(sentenceOf(before, 's2'))
    expect(resultOf(next.results, 's2')).toEqual(resultOf(before.results, 's2'))
  })

  it('메모 줄을 고쳐도 번역은 그대로 두고 단계 B 사유를 남긴다', () => {
    const stageB: Reason = { rule: 'R3b', message: '금지 표현 반전', field: 'backTranslated' }
    const before = state({
      sentences: [sentence('s1', '3일 동안 샤워하지 마세요.', { reasons: [stageB] })],
    })
    const { state: next } = recheck(
      before,
      { kind: 'memoLine', line: 0, text: '3일 샤워 금지!' },
      options,
    )
    const s1 = sentenceOf(next, 's1')
    expect(s1.translateState).toBe('ok')
    expect(s1.reasons).toEqual([stageB])
    expect(s1.status).toBe('red')
  })

  it('line === 줄 수이면 줄을 덧붙이고, R1 문장이 새 줄을 근거로 고르면 R1이 풀린다', () => {
    const before = checkedState(
      state({
        sentences: [
          sentence('s1', '3일 동안 샤워하지 마세요.'),
          sentence('s9', '매일 걸으세요.', { evidence: { type: 'memo', lines: [] } }),
        ],
      }),
    )
    expect(rules(sentenceOf(before, 's9').reasons)).toContain('R1')
    const appended = recheck(before, { kind: 'memoLine', line: 2, text: '매일 걷기' }, options)
    expect(appended.state.input.memo).toBe('3일 샤워 금지\n술 금지\n매일 걷기')
    expect(appended.results).toEqual([])
    const picked = recheck(
      appended.state,
      { kind: 'sentence', id: 's9', evidenceLines: [2] },
      options,
    )
    expect(rules(sentenceOf(picked.state, 's9').reasons)).not.toContain('R1')
  })

  it('존재하지 않던 줄 번호를 근거로 쓰던 문장은 그 줄을 덧붙이면 다시 판정된다', () => {
    const before = checkedState(
      state({
        sentences: [sentence('s9', '매일 걸으세요.', { evidence: { type: 'memo', lines: [2] } })],
      }),
    )
    expect(rules(sentenceOf(before, 's9').reasons)).toContain('R1')
    const { state: next, results } = recheck(
      before,
      { kind: 'memoLine', line: 2, text: '매일 걷기' },
      options,
    )
    expect(results).toHaveLength(1)
    expect(rules(sentenceOf(next, 's9').reasons)).not.toContain('R1')
    expect(sentenceOf(next, 's9').confirmed).toBe(false)
  })

  it('범위 밖 line이면 상태 그대로, results는 빈 배열이다(G12)', () => {
    const before = base()
    const out = recheck(before, { kind: 'memoLine', line: 3, text: 'x' }, options)
    expect(out.state).toBe(before)
    expect(out.results).toEqual([])
  })

  it('줄바꿈이 든 text면 뒤 줄 번호가 밀리지 않도록 상태 그대로다', () => {
    const before = base()
    const out = recheck(
      before,
      { kind: 'memoLine', line: 0, text: '3일 샤워 금지\n7일 술 금지' },
      options,
    )
    expect(out.state).toBe(before)
    expect(out.results).toEqual([])
  })
})

describe('recheck — 약 표 행 고치기 (spec §3.5 약 표 행)', () => {
  // 원문에 일수 근거가 없어 days가 R4 빨강인 행
  const pdfMed = () =>
    med({
      source: 'pdf',
      dose: 1,
      frequency: 2,
      slots: [{ slot: 'morning' }, { slot: 'evening' }],
      days: 7,
      sourceText: '노바스크정 1정 1일 3회 5일분',
    })

  const base = () =>
    checkedState(
      state(
        {
          sentences: [
            rxSentence('d1', 0),
            sentence('s1', '3일 동안 샤워하지 마세요.'),
            rxSentence('d2', 1),
          ],
        },
        { meds: [pdfMed(), med()] },
      ),
    )

  it('바꾼 필드만 manualFields에 더하고 그 필드만 R4에서 빠지며 나머지 R4 빨강은 남는다(C4)', () => {
    const before = base()
    const r4Fields = (r: CheckResult | undefined) =>
      (r?.reasons ?? []).filter((x) => x.rule === 'R4').map((x) => x.field)
    expect(r4Fields(medResultOf(before.results, 0))).toEqual(['frequency', 'days'])

    const { state: next, results } = recheck(
      before,
      { kind: 'med', index: 0, fields: { frequency: 3 } },
      options,
    )
    const row = next.input.meds[0]
    expect(row?.frequency).toBe(3)
    expect(row?.manualFields).toEqual(['frequency'])
    const result = medResultOf(next.results, 0)
    expect(r4Fields(result)).toEqual(['days'])
    expect(result?.status).toBe('red')
    expect(medResultOf(results, 0)).toEqual(result)
  })

  it('manualFields에 이미 있는 필드는 중복으로 더하지 않는다', () => {
    const before = base()
    const once = recheck(before, { kind: 'med', index: 0, fields: { frequency: 3 } }, options)
    const twice = recheck(once.state, { kind: 'med', index: 0, fields: { frequency: 2 } }, options)
    expect(twice.state.input.meds[0]?.manualFields).toEqual(['frequency'])
  })

  it('값이 같은 필드는 바꾼 필드로 보지 않는다', () => {
    const { state: next } = recheck(
      base(),
      { kind: 'med', index: 0, fields: { frequency: 2, days: 7 } },
      options,
    )
    expect(next.input.meds[0]?.manualFields).toEqual([])
  })

  it('행과 그 행 근거 문장을 확인 전으로 되돌리고, 다른 행·문장은 그대로다', () => {
    const before = base()
    const { state: next, results } = recheck(
      before,
      { kind: 'med', index: 0, fields: { days: 5 } },
      options,
    )
    expect(next.input.meds[0]?.confirmed).toBe(false)
    expect(sentenceOf(next, 'd1').confirmed).toBe(false)
    expect(next.input.meds[1]).toEqual(before.input.meds[1])
    expect(sentenceOf(next, 'd2')).toEqual(sentenceOf(before, 'd2'))
    expect(sentenceOf(next, 's1')).toEqual(sentenceOf(before, 's1'))
    expect(resultOf(next.results, 's1')).toEqual(resultOf(before.results, 's1'))
    expect(medResultOf(next.results, 1)).toEqual(medResultOf(before.results, 1))
    const targets = results.map((r) => r.target)
    expect(targets).toEqual([
      { kind: 'med', index: 0 },
      { kind: 'sentence', id: 'd1' },
    ])
  })

  it('정기 약이면 복용 문장 ko를 fillDose("ko", med)로 다시 만든다', () => {
    const { state: next } = recheck(base(), { kind: 'med', index: 0, fields: { dose: 2 } }, options)
    const row = next.input.meds[0]
    if (row === undefined) throw new Error('행 없음')
    const filled = fillDose('ko', row)
    if (!filled.ok) throw new Error('복용 문장 만들기 실패')
    expect(sentenceOf(next, 'd1').ko).toBe(filled.text)
    expect(sentenceOf(next, 'd1').status).toBe('phrase')
  })

  it('복용 문장을 만들 수 없으면(빈 칸) 이전 ko를 남긴다', () => {
    const before = state(
      { sentences: [rxSentence('d1', 0)] },
      { meds: [med({ slots: [{ slot: 'morning' }] })] },
    )
    const { state: next } = recheck(before, { kind: 'med', index: 0, fields: { slots: [] } })
    expect(sentenceOf(next, 'd1').ko).toBe('이전 복용 문장')
    expect(rules(medResultOf(next.results, 0)?.reasons ?? [])).toContain('Y1')
  })

  it('자유 용법 약이면 freeText로 free 문장을 다시 만들고 번역을 지운다(G6)', () => {
    const irregular = med({ irregular: true, freeText: '아플 때 1정', frequency: undefined })
    const before = state(
      {
        sentences: [
          rxSentence('f1', 0, {
            kind: 'free',
            ko: '아플 때 1정',
            translated: 'one tablet when in pain',
            backTranslated: '아플 때 1정',
            aiTranslated: true,
            translateState: 'ok',
            status: 'pass',
          }),
        ],
      },
      { meds: [irregular] },
    )
    const { state: next, results } = recheck(before, {
      kind: 'med',
      index: 0,
      fields: { freeText: '아플 때 2정' },
    })
    const f1 = sentenceOf(next, 'f1')
    expect(f1.ko).toBe('아플 때 2정')
    expect(f1.translated).toBeUndefined()
    expect(f1.backTranslated).toBeUndefined()
    expect(f1.translateState).toBe('forwardFailed')
    expect(f1.reasons).toEqual([Y5_FORWARD])
    expect(f1.confirmed).toBe(false)
    expect(resultOf(results, 'f1')?.reasons).toEqual([Y5_FORWARD])
  })

  it('자유 용법 약에서 freeText가 바뀌지 않으면 번역을 남긴다', () => {
    const irregular = med({ irregular: true, freeText: '아플 때 1정', frequency: undefined })
    const free = rxSentence('f1', 0, {
      kind: 'free',
      ko: '아플 때 1정',
      translated: 'one tablet when in pain',
      aiTranslated: true,
      translateState: 'ok',
      status: 'pass',
    })
    const { state: next } = recheck(state({ sentences: [free] }, { meds: [irregular] }), {
      kind: 'med',
      index: 0,
      fields: { days: 3 },
    })
    const f1 = sentenceOf(next, 'f1')
    expect(f1.translated).toBe('one tablet when in pain')
    expect(f1.translateState).toBe('ok')
    expect(f1.confirmed).toBe(false)
  })

  it('자유 용법 약의 freeText가 비면 free 문장을 그대로 두고 확인 전으로만 되돌린다', () => {
    const irregular = med({ irregular: true, freeText: '아플 때 1정', frequency: undefined })
    const free = rxSentence('f1', 0, {
      kind: 'free',
      ko: '아플 때 1정',
      translated: 'one tablet when in pain',
      aiTranslated: true,
      translateState: 'ok',
      status: 'pass',
    })
    const { state: next, results } = recheck(state({ sentences: [free] }, { meds: [irregular] }), {
      kind: 'med',
      index: 0,
      fields: { freeText: ' ' },
    })
    const f1 = sentenceOf(next, 'f1')
    expect(f1.ko).toBe('아플 때 1정')
    expect(f1.translated).toBe('one tablet when in pain')
    expect(f1.confirmed).toBe(false)
    expect(rules(medResultOf(results, 0)?.reasons ?? [])).toContain('Y1')
  })

  it('slots를 바꾸면 slotsDefaulted가 false가 된다(G12)', () => {
    const before = state({}, { meds: [med({ slotsDefaulted: true })] })
    const { state: next, results } = recheck(before, {
      kind: 'med',
      index: 0,
      fields: { slots: [{ slot: 'evening' }] },
    })
    expect(next.input.meds[0]?.slotsDefaulted).toBe(false)
    expect(rules(medResultOf(results, 0)?.reasons ?? [])).not.toContain('Y3')
  })

  it('productName을 바꾸면 ingredientCode를 지운다(G12)', () => {
    const before = state({}, { meds: [med()] })
    const { state: next } = recheck(before, {
      kind: 'med',
      index: 0,
      fields: { productName: '새 약' },
    })
    const row = next.input.meds[0]
    expect(row?.productName).toBe('새 약')
    expect(row !== undefined && 'ingredientCode' in row).toBe(false)
  })

  it('없는 행 index면 상태 그대로, results는 빈 배열이다', () => {
    const before = base()
    const out = recheck(before, { kind: 'med', index: 5, fields: { days: 3 } }, options)
    expect(out.state).toBe(before)
    expect(out.results).toEqual([])
  })
})

describe('recheck — 빼기·되돌리기 (spec §3.5 [빼기] 행)', () => {
  const base = () =>
    checkedState(
      state(
        {
          sentences: [
            checkedPhrase('c1', 'NO_ALCOHOL'),
            memoPhrase('m1', 'NO_ALCOHOL', 1),
            checkedPhrase('c2', 'WITH_WATER'),
            memoPhrase('m2', 'NO_BATH', 0),
          ],
        },
        { checkedCodes: ['NO_ALCOHOL', 'WITH_WATER'] },
      ),
    )

  it('합친 문장을 빼면 checkedCodes에서 그 code를 빼고 uncheckedCode를 남긴다', () => {
    const before = base()
    // 합치기로 c1은 빠지고 m1만 남는다
    expect(before.sentences.map((s) => s.id)).toEqual(['m1', 'c2', 'm2'])
    const { state: next, results } = recheck(before, { kind: 'remove', id: 'm1' }, options)
    expect(next.input.checkedCodes).toEqual(['WITH_WATER'])
    expect(next.removed).toEqual([{ id: 'm1', uncheckedCode: 'NO_ALCOHOL' }])
    expect(results).toEqual([])
    // 결과·확인 상태는 바뀌지 않는다
    expect(next.results).toEqual(before.results)
    expect(next.sentences).toEqual(before.sentences)
  })

  it('체크 문장을 빼면 그 code를 checkedCodes에서 뺀다', () => {
    const { state: next } = recheck(base(), { kind: 'remove', id: 'c2' }, options)
    expect(next.input.checkedCodes).toEqual(['NO_ALCOHOL'])
    expect(next.removed).toEqual([{ id: 'c2', uncheckedCode: 'WITH_WATER' }])
  })

  it('체크하지 않은 치환 문장을 빼면 {id}만 남긴다', () => {
    const before = base()
    const { state: next } = recheck(before, { kind: 'remove', id: 'm2' }, options)
    expect(next.removed).toEqual([{ id: 'm2' }])
    expect(next.input).toEqual(before.input)
  })

  it('free 문장을 빼면 {id}만 남긴다', () => {
    const before = state({ sentences: [sentence('s1', '샤워 금지')] })
    const { state: next } = recheck(before, { kind: 'remove', id: 's1' })
    expect(next.removed).toEqual([{ id: 's1' }])
  })

  it('되돌리기는 uncheckedCode가 있을 때만 checkedCodes에 다시 넣는다', () => {
    const removedBoth = recheck(
      recheck(base(), { kind: 'remove', id: 'm1' }, options).state,
      { kind: 'remove', id: 'm2' },
      options,
    ).state
    const restored = recheck(removedBoth, { kind: 'restore', id: 'm1' }, options)
    expect(restored.state.input.checkedCodes).toEqual(['WITH_WATER', 'NO_ALCOHOL'])
    expect(restored.state.removed).toEqual([{ id: 'm2' }])
    expect(restored.results).toEqual([])
    expect(restored.state.results).toEqual(removedBoth.results)
    expect(restored.state.sentences).toEqual(removedBoth.sentences)

    const plain = recheck(restored.state, { kind: 'restore', id: 'm2' }, options)
    expect(plain.state.input.checkedCodes).toEqual(['WITH_WATER', 'NO_ALCOHOL'])
    expect(plain.state.removed).toEqual([])
  })

  it('이미 checkedCodes에 있는 코드는 되돌릴 때 중복으로 넣지 않는다', () => {
    const before = state(
      { removed: [{ id: 'm1', uncheckedCode: 'NO_ALCOHOL' }] },
      { checkedCodes: ['NO_ALCOHOL'] },
    )
    const { state: next } = recheck(before, { kind: 'restore', id: 'm1' })
    expect(next.input.checkedCodes).toEqual(['NO_ALCOHOL'])
  })

  it('없는 문장·이미 뺀 문장 빼기, 빼지 않은 문장 되돌리기는 상태 그대로다', () => {
    const before = recheck(base(), { kind: 'remove', id: 'm2' }, options).state
    for (const change of [
      { kind: 'remove', id: 'nope' },
      { kind: 'remove', id: 'm2' },
      { kind: 'restore', id: 'm1' },
    ] as const) {
      const out = recheck(before, change, options)
      expect(out.state).toBe(before)
      expect(out.results).toEqual([])
    }
  })
})

describe('recheck — 불변성', () => {
  it('얼린 입력 state로 모든 변경 종류를 불러도 예외가 없고 입력이 그대로다', () => {
    const built = checkedState(
      state(
        {
          sentences: [
            sentence('s1', '3일 동안 샤워하지 마세요.'),
            memoPhrase('m1', 'NO_ALCOHOL', 1),
            rxSentence('d1', 0),
          ],
        },
        {
          checkedCodes: ['NO_ALCOHOL'],
          meds: [med({ source: 'pdf', sourceText: '1정 1회 5일분', slotsDefaulted: true })],
        },
      ),
    )
    const snapshot = structuredClone(built)
    const frozen = deepFreeze(built)
    const changes: Change[] = [
      { kind: 'sentence', id: 's1', ko: '7일 동안 샤워하지 마세요.' },
      { kind: 'sentence', id: 'm1', code: 'WITH_WATER', evidenceLines: [0] },
      { kind: 'memoLine', line: 0, text: '5일 샤워 금지' },
      { kind: 'memoLine', line: 2, text: '새 줄' },
      {
        kind: 'med',
        index: 0,
        fields: { productName: '새 약', slots: [{ slot: 'evening' }], days: 3 },
      },
      { kind: 'remove', id: 'm1' },
    ]
    for (const change of changes) {
      expect(() => recheck(frozen, change, options)).not.toThrow()
    }
    const removed = recheck(frozen, { kind: 'remove', id: 'm1' }, options).state
    expect(() => recheck(deepFreeze(removed), { kind: 'restore', id: 'm1' })).not.toThrow()
    expect(frozen).toEqual(snapshot)
  })
})
