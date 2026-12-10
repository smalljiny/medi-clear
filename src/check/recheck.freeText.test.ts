// 자유 용법 약의 freeText를 비울 때 free 문장 처리(PR 리뷰 MEDIUM 6)
import { describe, expect, it } from 'vitest'
import type { CheckResult, Medication, Reason, RuleId, Sentence } from '../domain/index.ts'
import { type CheckState, recheck } from './index.ts'

// 약 표 행 근거 free 문장(번역 성공)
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

function state(overrides: Partial<CheckState>, input: Partial<CheckState['input']>): CheckState {
  return {
    input: {
      lang: 'en',
      memo: '메모',
      wardPhone: '02-000-0000',
      dischargeDate: '2026-12-10',
      checkedCodes: [],
      meds: [],
      ...input,
    },
    sentences: [],
    removed: [],
    results: [],
    ...overrides,
  }
}

const Y5_FORWARD: Reason = {
  rule: 'Y5',
  message: '번역 없음 — 다시 번역 필요',
  field: 'translated',
}
const rules = (reasons: readonly Reason[]): RuleId[] => reasons.map((reason) => reason.rule)

function sentenceOf(s: CheckState, id: string): Sentence {
  const found = s.sentences.find((x) => x.id === id)
  if (found === undefined) throw new Error(`문장 없음: ${id}`)
  return found
}

const resultOf = (results: readonly CheckResult[], id: string) =>
  results.find((r) => r.target.kind === 'sentence' && r.target.id === id)
const medResultOf = (results: readonly CheckResult[], index: number) =>
  results.find((r) => r.target.kind === 'med' && r.target.index === index)

describe('recheck — 자유 용법 약의 freeText 비우기', () => {
  it('정기 약에 붙은 free 문장은 다시 만들지 않고 번역도 남긴다', () => {
    const free = rxSentence('f1', 0, {
      kind: 'free',
      ko: '아플 때 1정',
      translated: 'one tablet when in pain',
      aiTranslated: true,
      translateState: 'ok',
      status: 'pass',
    })
    const { state: next } = recheck(state({ sentences: [free] }, { meds: [med()] }), {
      kind: 'med',
      index: 0,
      fields: { freeText: '' },
    })
    const f1 = sentenceOf(next, 'f1')
    expect(f1.ko).toBe('아플 때 1정')
    expect(f1.translated).toBe('one tablet when in pain')
    expect(f1.confirmed).toBe(false)
  })

  // 옛 용법·옛 번역문이 인쇄되지 않도록 한국어와 번역을 지운다(PR 리뷰 MEDIUM 6)
  it.each([
    ['빈 문자열', ''],
    ['공백뿐', ' \t'],
  ])(
    '자유 용법 약의 freeText가 %s이면 free 문장의 한국어·번역을 지우고 번역 실패로 둔다',
    (_l, text) => {
      const irregular = med({ irregular: true, freeText: '아플 때 1정', frequency: undefined })
      const free = rxSentence('f1', 0, {
        kind: 'free',
        ko: '아플 때 1정',
        translated: 'one tablet when in pain',
        backTranslated: '아플 때 1정',
        aiTranslated: true,
        translateState: 'ok',
        status: 'pass',
      })
      const { state: next, results } = recheck(
        state({ sentences: [free] }, { meds: [irregular] }),
        {
          kind: 'med',
          index: 0,
          fields: { freeText: text },
        },
      )
      const f1 = sentenceOf(next, 'f1')
      expect(f1.ko).toBe('')
      expect(f1.translated).toBeUndefined()
      expect(f1.backTranslated).toBeUndefined()
      expect(f1.translateState).toBe('forwardFailed')
      expect(f1.reasons).toEqual([Y5_FORWARD])
      expect(f1.status).toBe('yellow')
      expect(f1.confirmed).toBe(false)
      expect(resultOf(results, 'f1')?.reasons).toEqual([Y5_FORWARD])
      expect(rules(medResultOf(results, 0)?.reasons ?? [])).toContain('Y1')
    },
  )
})
