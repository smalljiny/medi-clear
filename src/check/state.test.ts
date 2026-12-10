import { describe, expect, it } from 'vitest'
import type { CheckResult, Reason, Sentence } from '../domain/index.ts'
import {
  ChangeSchema,
  CheckStateSchema,
  guardRule,
  statusOf,
  syncSentence,
  syncSentences,
  upsertResults,
} from './state.ts'

// 깊게 얼린 사본을 만든다(입력 불변 확인용)
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
    Object.freeze(value)
  }
  return value
}

const red: Reason = { rule: 'R2m', message: '숫자 다름' }
const yellow: Reason = { rule: 'Y7', message: '지시 누락 의심' }
const data: Reason = { rule: 'DATA', message: '문장 틀 없음' }
const exc: Reason = { rule: 'EXC', message: '검사 중 예외 (R1)' }

const baseInput = {
  lang: 'en',
  memo: '샤워 금지\n하루 3회',
  wardPhone: '02-000-0000',
  dischargeDate: '2026-12-01',
  checkedCodes: [],
  meds: [],
}

const baseSentence: Sentence = {
  id: 's1',
  section: 'dont',
  ko: '샤워하지 마세요',
  evidence: { type: 'memo', lines: [0] },
  kind: 'free',
  aiTranslated: false,
  status: 'pass',
  reasons: [],
  translateState: 'notNeeded',
  confirmed: false,
}

describe('CheckStateSchema', () => {
  it('spec §3.1 형태의 상태를 허용한다', () => {
    const state = {
      input: baseInput,
      sentences: [baseSentence],
      removed: [{ id: 's2' }, { id: 's3', uncheckedCode: 'edu.shower' }],
      results: [{ target: { kind: 'sentence', id: 's1' }, status: 'pass', reasons: [] }],
    }
    expect(CheckStateSchema.safeParse(state).success).toBe(true)
  })

  it('removed 항목에 id가 없으면 거부한다', () => {
    const state = { input: baseInput, sentences: [], removed: [{}], results: [] }
    expect(CheckStateSchema.safeParse(state).success).toBe(false)
  })

  it('input이 BookletInput 형식이 아니면 거부한다', () => {
    const state = { input: { ...baseInput, lang: 'ko' }, sentences: [], removed: [], results: [] }
    expect(CheckStateSchema.safeParse(state).success).toBe(false)
  })
})

describe('ChangeSchema', () => {
  it.each([
    { kind: 'sentence', id: 's1' },
    { kind: 'sentence', id: 's1', ko: '샤워하세요', evidenceLines: [0, 1], code: 'edu.x' },
    { kind: 'memoLine', line: 0, text: '하루 2회' },
    { kind: 'med', index: 0, fields: {} },
    {
      kind: 'med',
      index: 1,
      fields: { productName: '타이레놀', dose: 2, slots: [{ slot: 'morning' }] },
    },
    { kind: 'remove', id: 's1' },
    { kind: 'restore', id: 's1' },
  ])('허용: %o', (change) => {
    expect(ChangeSchema.safeParse(change).success).toBe(true)
  })

  it.each([
    { kind: 'unknown', id: 's1' },
    { kind: 'memoLine', line: -1, text: 'x' },
    { kind: 'sentence', id: 's1', evidenceLines: [1.5] },
    { kind: 'med', index: 0, fields: { dose: -1 } },
    { kind: 'remove' },
  ])('거부: %o', (change) => {
    expect(ChangeSchema.safeParse(change).success).toBe(false)
  })

  it('med.fields에서 편집 가능 필드가 아닌 키는 버린다', () => {
    const parsed = ChangeSchema.parse({
      kind: 'med',
      index: 0,
      fields: { days: 3, confirmed: true, source: 'pdf' },
    })
    expect(parsed).toEqual({ kind: 'med', index: 0, fields: { days: 3 } })
  })
})

describe('statusOf', () => {
  it.each([
    { name: '빈 사유 + phrase 문장', reasons: [], target: 'phrase', expected: 'phrase' },
    { name: '빈 사유 + dose 문장', reasons: [], target: 'dose', expected: 'phrase' },
    { name: '빈 사유 + free 문장', reasons: [], target: 'free', expected: 'pass' },
    { name: '빈 사유 + 약 표 행', reasons: [], target: 'med', expected: 'pass' },
    { name: '노랑만', reasons: [yellow], target: 'phrase', expected: 'yellow' },
    { name: 'EXC만', reasons: [exc], target: 'free', expected: 'yellow' },
    { name: '빨강 + 노랑', reasons: [yellow, red], target: 'free', expected: 'red' },
    { name: 'DATA만', reasons: [data], target: 'med', expected: 'red' },
  ] as const)('$name → $expected', ({ reasons, target, expected }) => {
    expect(statusOf(reasons, target)).toBe(expected)
  })

  it.each(['R1', 'R2m', 'R2t', 'R2b', 'R3m', 'R3b', 'R4', 'DATA'] as const)(
    '%s는 빨강이다',
    (rule) => {
      expect(statusOf([{ rule, message: 'x' }], 'phrase')).toBe('red')
    },
  )

  it.each(['Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'Y7', 'EXC'] as const)('%s는 노랑이다', (rule) => {
    expect(statusOf([{ rule, message: 'x' }], 'phrase')).toBe('yellow')
  })
})

describe('upsertResults', () => {
  const s1: CheckResult = { target: { kind: 'sentence', id: 's1' }, status: 'pass', reasons: [] }
  const s2: CheckResult = { target: { kind: 'sentence', id: 's2' }, status: 'pass', reasons: [] }
  const m0: CheckResult = { target: { kind: 'med', index: 0 }, status: 'pass', reasons: [] }

  it('같은 target의 결과를 교체하고 새 결과는 뒤에 붙인다', () => {
    const s1Red: CheckResult = { ...s1, status: 'red', reasons: [red] }
    const m1: CheckResult = {
      target: { kind: 'med', index: 1 },
      status: 'yellow',
      reasons: [yellow],
    }
    expect(upsertResults([s1, m0, s2], [s1Red, m1])).toEqual([s1Red, m0, s2, m1])
  })

  it('문장 id와 약 행 index를 서로 다른 대상으로 본다', () => {
    const m0Red: CheckResult = { ...m0, status: 'red', reasons: [red] }
    expect(upsertResults([s1, m0], [m0Red])).toEqual([s1, m0Red])
  })

  it('새 결과 안에 같은 target이 두 번 있으면 마지막 것을 쓴다', () => {
    const s1Yellow: CheckResult = { ...s1, status: 'yellow', reasons: [yellow] }
    const s1Red: CheckResult = { ...s1, status: 'red', reasons: [red] }
    expect(upsertResults([], [s1Yellow, s1Red])).toEqual([s1Red])
  })

  it('빈 새 결과면 같은 내용의 새 배열을 돌려준다', () => {
    const results = [s1]
    const out = upsertResults(results, [])
    expect(out).toEqual(results)
    expect(out).not.toBe(results)
  })

  it('얼린 입력에도 예외 없이 동작하고 원본을 바꾸지 않는다', () => {
    const results = deepFreeze(structuredClone([s1, m0]))
    const incoming = deepFreeze(
      structuredClone([{ ...s1, status: 'red' as const, reasons: [red] }]),
    )
    const before = structuredClone(results)
    const beforeIncoming = structuredClone(incoming)
    expect(() => upsertResults(results, incoming)).not.toThrow()
    expect(results).toEqual(before)
    expect(incoming).toEqual(beforeIncoming)
  })
})

describe('syncSentence', () => {
  it('결과의 status·reasons로 맞춘 새 문장을 돌려준다', () => {
    const result: CheckResult = {
      target: { kind: 'sentence', id: 's1' },
      status: 'red',
      reasons: [red, yellow],
    }
    const out = syncSentence(baseSentence, result)
    expect(out).toEqual({ ...baseSentence, status: 'red', reasons: [red, yellow] })
    expect(out).not.toBe(baseSentence)
  })

  it('다른 대상의 결과면 문장을 그대로 돌려준다', () => {
    const result: CheckResult = {
      target: { kind: 'sentence', id: 'other' },
      status: 'red',
      reasons: [red],
    }
    expect(syncSentence(baseSentence, result)).toBe(baseSentence)
    const medResult: CheckResult = {
      target: { kind: 'med', index: 0 },
      status: 'red',
      reasons: [red],
    }
    expect(syncSentence(baseSentence, medResult)).toBe(baseSentence)
  })

  it('얼린 입력에도 예외 없이 동작하고 원본을 바꾸지 않는다', () => {
    const sentence = deepFreeze(structuredClone(baseSentence))
    const result = deepFreeze<CheckResult>({
      target: { kind: 'sentence', id: 's1' },
      status: 'yellow',
      reasons: [yellow],
    })
    const before = structuredClone(sentence)
    const out = syncSentence(sentence, result)
    expect(sentence).toEqual(before)
    // 돌려받은 reasons는 결과와 분리된 사본이다
    expect(out.reasons).not.toBe(result.reasons)
    expect(out.reasons).toEqual([yellow])
  })
})

describe('syncSentences', () => {
  it('결과가 있는 문장만 맞추고 나머지는 그대로 둔다', () => {
    const s2: Sentence = { ...baseSentence, id: 's2', kind: 'phrase', status: 'phrase' }
    const results: CheckResult[] = [
      { target: { kind: 'sentence', id: 's1' }, status: 'red', reasons: [red] },
      { target: { kind: 'med', index: 0 }, status: 'yellow', reasons: [yellow] },
    ]
    const out = syncSentences([baseSentence, s2], results)
    expect(out).toEqual([{ ...baseSentence, status: 'red', reasons: [red] }, s2])
    expect(out[1]).toBe(s2)
  })

  it('얼린 입력에도 예외 없이 동작하고 원본을 바꾸지 않는다', () => {
    const sentences = deepFreeze([structuredClone(baseSentence)])
    const results = deepFreeze<CheckResult[]>([
      { target: { kind: 'sentence', id: 's1' }, status: 'red', reasons: [red] },
    ])
    const before = structuredClone(sentences)
    expect(() => syncSentences(sentences, results)).not.toThrow()
    expect(sentences).toEqual(before)
  })
})

describe('guardRule', () => {
  it('함수가 정상 반환하면 그 사유를 그대로 돌려준다', () => {
    expect(guardRule('R2m', () => [red])).toEqual([red])
    expect(guardRule('R1', () => [])).toEqual([])
  })

  it('함수가 던지면 EXC 노랑 사유 하나를 돌려준다', () => {
    const out = guardRule('R3m', () => {
      throw new Error('boom')
    })
    expect(out).toEqual([{ rule: 'EXC', message: '검사 중 예외 (R3m)' }])
    expect(statusOf(out, 'free')).toBe('yellow')
  })

  it('Error가 아닌 값을 던져도 EXC로 감싼다', () => {
    expect(
      guardRule('R4', () => {
        throw 'string'
      }),
    ).toEqual([{ rule: 'EXC', message: '검사 중 예외 (R4)' }])
  })
})
