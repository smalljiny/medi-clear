import { describe, expect, it } from 'vitest'
import type { Medication, Sentence } from '../domain/index.ts'
import {
  type CheckState,
  checkStageA,
  checkStageB,
  computeLock,
  type StageAOptions,
} from './index.ts'

// 테스트용 문장. 기본은 메모 0번 줄을 근거로 둔 free 문장
function sentence(id: string, ko: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'dont',
    ko,
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    aiTranslated: false,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: false,
    ...overrides,
  }
}

// 체크 근거 검수 문장
function checkedSentence(id: string, code: string): Sentence {
  return sentence(id, '술을 마시지 마세요.', {
    kind: 'phrase',
    code,
    evidence: { type: 'checked', code },
  })
}

// 메모 근거 검수 문장
function memoPhrase(id: string, code: string, line = 0): Sentence {
  return sentence(id, '술을 마시지 마세요.', {
    kind: 'phrase',
    code,
    evidence: { type: 'memo', lines: [line] },
  })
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
    confirmed: false,
    manualFields: [],
    source: 'krcore',
    ...overrides,
  }
}

function state(overrides: Partial<CheckState> = {}, input: Partial<CheckState['input']> = {}) {
  const base: CheckState = {
    input: {
      lang: 'en',
      memo: '술 금지\n3일 샤워 금지',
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

describe('checkStageA — 같은 검수 문장 합치기', () => {
  it('checked 문장과 같은 code의 memo 문장이 있으면 memo 문장만 남긴다', () => {
    const input = state(
      { sentences: [checkedSentence('c1', 'NO_ALCOHOL'), memoPhrase('m1', 'NO_ALCOHOL')] },
      { checkedCodes: ['NO_ALCOHOL'] },
    )
    const { state: next } = checkStageA(input, options)
    const same = next.sentences.filter((s) => s.code === 'NO_ALCOHOL')
    expect(same).toHaveLength(1)
    expect(same[0]?.id).toBe('m1')
    expect(same[0]?.evidence.type).toBe('memo')
    expect(next.input.checkedCodes).toEqual(['NO_ALCOHOL'])
  })

  it('합쳐서 빠진 checked 문장의 결과는 남지 않는다', () => {
    const input = state(
      { sentences: [checkedSentence('c1', 'NO_ALCOHOL'), memoPhrase('m1', 'NO_ALCOHOL')] },
      { checkedCodes: ['NO_ALCOHOL'] },
    )
    const { state: next, results } = checkStageA(input, options)
    const ids = (list: typeof results) =>
      list.flatMap((r) => (r.target.kind === 'sentence' ? [r.target.id] : []))
    expect(ids(results)).toEqual(['m1'])
    expect(ids(next.results)).toEqual(['m1'])
  })

  it('같은 code의 memo 문장이 없으면 checked 문장을 남긴다', () => {
    const input = state(
      { sentences: [checkedSentence('c1', 'NO_ALCOHOL'), memoPhrase('m1', 'NO_BATH')] },
      { checkedCodes: ['NO_ALCOHOL'] },
    )
    const { state: next } = checkStageA(input, options)
    expect(next.sentences.map((s) => s.id)).toEqual(['c1', 'm1'])
  })

  it('checked 문장의 code가 없거나 달라도 evidence.code로 짝을 찾는다', () => {
    const noCode = sentence('c1', '술을 마시지 마세요.', {
      kind: 'phrase',
      evidence: { type: 'checked', code: 'NO_ALCOHOL' },
    })
    const otherCode = sentence('c2', '술을 마시지 마세요.', {
      kind: 'phrase',
      code: 'NO_BATH',
      evidence: { type: 'checked', code: 'NO_ALCOHOL' },
    })
    const input = state({ sentences: [noCode, otherCode, memoPhrase('m1', 'NO_ALCOHOL')] })
    const { state: next } = checkStageA(input, options)
    expect(next.sentences.map((s) => s.id)).toEqual(['m1'])
  })

  it('같은 code의 checked 문장이 둘이고 memo 문장이 하나면 checked 문장 둘 다 빠진다', () => {
    const input = state({
      sentences: [
        checkedSentence('c1', 'NO_ALCOHOL'),
        checkedSentence('c2', 'NO_ALCOHOL'),
        memoPhrase('m1', 'NO_ALCOHOL'),
      ],
    })
    const { state: next } = checkStageA(input, options)
    expect(next.sentences.map((s) => s.id)).toEqual(['m1'])
  })

  it('removed인 memo 문장은 짝으로 쓰지 않아 checked 문장이 남는다', () => {
    const input = state({
      sentences: [checkedSentence('c1', 'NO_ALCOHOL'), memoPhrase('m1', 'NO_ALCOHOL')],
      removed: [{ id: 'm1' }],
    })
    const { state: next } = checkStageA(input, options)
    expect(next.sentences.map((s) => s.id)).toEqual(['c1', 'm1'])
  })

  it('removed인 checked 문장은 같은 code의 memo 문장이 있어도 지우지 않는다', () => {
    const input = state({
      sentences: [checkedSentence('c1', 'NO_ALCOHOL'), memoPhrase('m1', 'NO_ALCOHOL')],
      removed: [{ id: 'c1' }],
    })
    const { state: next } = checkStageA(input, options)
    expect(next.sentences.map((s) => s.id)).toEqual(['c1', 'm1'])
  })

  it('code 없는 memo 문장은 checked 문장과 합치지 않는다', () => {
    const input = state({
      sentences: [checkedSentence('c1', 'NO_ALCOHOL'), sentence('f1', '술을 마시지 마세요')],
    })
    const { state: next } = checkStageA(input, options)
    expect(next.sentences.map((s) => s.id)).toEqual(['c1', 'f1'])
  })
})

describe('checkStageA — 전체 판정', () => {
  const sentences = [
    sentence('f1', '술을 마시지 마세요'),
    // 근거 줄 범위 밖 → R1 빨강
    sentence('f2', '샤워하지 마세요', { evidence: { type: 'memo', lines: [9] } }),
    memoPhrase('m1', 'NO_ALCOHOL'),
  ]
  const meds = [med(), med({ dose: undefined })]

  it('반환 results에는 removed가 아닌 문장과 모든 약 표 행의 결과를 넣는다', () => {
    const input = state(
      { sentences: [...sentences, sentence('x1', '샤워하세요')], removed: [{ id: 'x1' }] },
      { meds },
    )
    const { state: next, results } = checkStageA(input, options)
    const targets = results.map((r) => r.target)
    expect(targets).toEqual([
      { kind: 'sentence', id: 'f1' },
      { kind: 'sentence', id: 'f2' },
      { kind: 'sentence', id: 'm1' },
      { kind: 'med', index: 0 },
      { kind: 'med', index: 1 },
    ])
    expect(next.results.map((r) => r.target)).toEqual([
      { kind: 'sentence', id: 'f1' },
      { kind: 'sentence', id: 'f2' },
      { kind: 'sentence', id: 'm1' },
      { kind: 'sentence', id: 'x1' },
      { kind: 'med', index: 0 },
      { kind: 'med', index: 1 },
    ])
  })

  it('문장의 status·reasons를 결과와 맞추고 등급을 매긴다', () => {
    const { state: next, results } = checkStageA(state({ sentences }, { meds }), options)
    for (const s of next.sentences) {
      const result = results.find((r) => r.target.kind === 'sentence' && r.target.id === s.id)
      expect(result).toBeDefined()
      expect(s.status).toBe(result?.status)
      expect(s.reasons).toEqual(result?.reasons)
    }
    expect(next.sentences.map((s) => s.status)).toEqual(['pass', 'red', 'phrase'])
    expect(results[4]?.status).toBe('yellow')
  })

  it('removed 문장의 결과는 state.results에 있고 반환 results에는 없다', () => {
    const removedSentence = sentence('x1', '술을 마시지 마세요', { status: 'yellow' })
    const input = state({ sentences: [removedSentence], removed: [{ id: 'x1' }] })
    const { state: next, results } = checkStageA(input, options)
    expect(results).toEqual([])
    expect(next.results).toEqual([
      { target: { kind: 'sentence', id: 'x1' }, status: 'pass', reasons: [] },
    ])
    expect(next.sentences).toEqual([{ ...removedSentence, status: 'pass', reasons: [] }])
    expect(next.removed).toEqual([{ id: 'x1' }])
  })

  it('빨강 사유가 있는 removed 문장은 state.results와 문장 status에서 빨강으로 남는다', () => {
    // 근거 줄 범위 밖 → R1 빨강
    const removedSentence = sentence('x1', '샤워하지 마세요', {
      evidence: { type: 'memo', lines: [9] },
    })
    const input = state({ sentences: [removedSentence], removed: [{ id: 'x1' }] })
    const { state: next, results } = checkStageA(input, options)
    expect(results).toEqual([])
    expect(next.results).toHaveLength(1)
    expect(next.results[0]?.status).toBe('red')
    expect(next.results[0]?.reasons.map((r) => r.rule)).toEqual(['R1'])
    expect(next.sentences[0]?.status).toBe('red')
    expect(next.sentences[0]?.reasons).toEqual(next.results[0]?.reasons)
  })

  it('이전 결과는 같은 대상의 이번 결과로 바뀌고 사라진 대상의 결과는 남지 않는다', () => {
    const staleSame = {
      target: { kind: 'sentence' as const, id: 'f1' },
      status: 'red' as const,
      reasons: [{ rule: 'R1' as const, message: '이전 사유' }],
    }
    const staleGone = {
      target: { kind: 'sentence' as const, id: 'gone' },
      status: 'red' as const,
      reasons: [],
    }
    const { state: next } = checkStageA(
      state({
        sentences: [sentence('f1', '술을 마시지 마세요')],
        results: [staleSame, staleGone],
      }),
      options,
    )
    expect(next.results).toEqual([
      { target: { kind: 'sentence', id: 'f1' }, status: 'pass', reasons: [] },
    ])
  })

  it('빈 state는 빈 결과를 돌려준다', () => {
    const { state: next, results } = checkStageA(state(), options)
    expect(results).toEqual([])
    expect(next.sentences).toEqual([])
  })
})

describe('checkStageA — 단계 B 사유 유지(G5, 리뷰 HIGH 3)', () => {
  // 메모와 최종 한국어는 같고, 번역문·역번역만 숫자가 틀린 free 문장
  const translatedWrong = (): CheckState =>
    state(
      {
        sentences: [
          sentence('f1', '1회 2정 드세요', {
            aiTranslated: true,
            translated: 'Take 3 tablets 1 time',
            backTranslated: '1회 3정 드세요',
          }),
        ],
      },
      { memo: '1회 2정 드세요' },
    )

  const confirmAll = (s: CheckState): CheckState => ({
    ...s,
    sentences: s.sentences.map((x) => ({ ...x, confirmed: true })),
  })

  it('A → B → A로 다시 불러도 free 문장의 단계 B 빨강 사유가 남아 잠금이 풀리지 않는다', () => {
    const afterA = checkStageA(translatedWrong()).state
    const afterB = checkStageB(afterA, 'f1').state
    const afterA2 = checkStageA(afterB)
    const [again] = afterA2.state.sentences
    expect(again?.reasons.map((r) => r.rule)).toEqual(expect.arrayContaining(['R2t', 'R2b']))
    expect(again?.status).toBe('red')
    expect(afterA2.results[0]?.status).toBe('red')
    expect(computeLock(confirmAll(afterA2.state)).lockReasons).toContain('red')
  })

  it('단계 B 사유는 단계 A 사유 뒤에 두고, 단계 A 사유는 이번 판정으로 바꾼다', () => {
    const stageB = { rule: 'R2t', message: 'B', field: 'translated' } as const
    const stale = { rule: 'R3m', message: '이전 A 사유' } as const
    const input = state(
      { sentences: [sentence('f1', '샤워하세요', { reasons: [stale, stageB], status: 'red' })] },
      { memo: '샤워 금지' },
    )
    const [result] = checkStageA(input).results
    const rules = result?.reasons.map((r) => r.rule)
    expect(rules?.at(-1)).toBe('R2t')
    expect(result?.reasons).not.toContainEqual(stale)
    expect(rules).toContain('R3m')
  })

  it('검수 문장(phrase)에는 단계 B 사유를 붙이지 않는다', () => {
    const stageB = { rule: 'R2t', message: 'B', field: 'translated' } as const
    const input = state({
      sentences: [{ ...memoPhrase('m1', 'NO_ALCOHOL'), reasons: [stageB], status: 'red' }],
    })
    const [result] = checkStageA(input, options).results
    expect(result?.reasons).toEqual([])
    expect(result?.status).toBe('phrase')
  })
})

describe('checkStageA — 불변성', () => {
  it('얼린 입력 state로 불러도 예외가 없고 입력이 그대로다', () => {
    const input = state(
      {
        sentences: [
          checkedSentence('c1', 'NO_ALCOHOL'),
          memoPhrase('m1', 'NO_ALCOHOL'),
          sentence('f2', '샤워하지 마세요', { evidence: { type: 'memo', lines: [9] } }),
        ],
        removed: [{ id: 'none' }],
      },
      { checkedCodes: ['NO_ALCOHOL'], meds: [med(), med({ dose: undefined })] },
    )
    const snapshot = structuredClone(input)
    deepFreeze(input)
    expect(() => checkStageA(input, options)).not.toThrow()
    expect(input).toEqual(snapshot)
  })

  it('옵션 없이도 기본 데이터로 판정한다', () => {
    const { results } = checkStageA(state({ sentences: [sentence('f1', '술을 마시지 마세요')] }))
    expect(results).toHaveLength(1)
  })
})
