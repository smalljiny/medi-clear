import { describe, expect, it } from 'vitest'
import { type CheckState, computeLock } from '../../check/index.ts'
import type { BookletCheck, CheckResult, Medication, Sentence } from '../../domain/index.ts'
import type { LoadPhrasesResult } from '../../phrases/index.ts'
import { unlockedCheckState } from '../../test/checkStateFixture.ts'
import {
  confirmMed,
  confirmSentence,
  dataErrorLines,
  evidenceLabel,
  lockMessages,
  medErrorMessages,
  medRetranslateIds,
  medRows,
  medSentences,
  memoEvidenceLines,
  sentenceRows,
  summarize,
  translateFailed,
} from './model.ts'

// 확인 전 free 문장(메모 0번 줄 근거). 틀을 쓰지 않아 DATA 사유가 생기지 않는다
function sentence(id: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'todo',
    ko: '3일 동안 샤워하지 마세요.',
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    translated: 'Do not shower for 3 days.',
    backTranslated: '3일 동안 샤워하지 마세요.',
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: false,
    ...overrides,
  }
}

const RED: Partial<Sentence> = {
  status: 'red',
  reasons: [{ rule: 'R1', message: '숫자 다름' }],
}
const YELLOW: Partial<Sentence> = {
  status: 'yellow',
  reasons: [{ rule: 'Y1', message: '부정 의심' }],
}

// 틀을 쓰지 않는 약 표 행(단위·복용 칸 없음)
function med(overrides: Partial<Medication> = {}): Medication {
  return {
    productName: '타이레놀',
    slots: [],
    irregular: false,
    confirmed: false,
    manualFields: [],
    source: 'text',
    ...overrides,
  }
}

function medResult(index: number, status: CheckResult['status']): CheckResult {
  return {
    target: { kind: 'med', index },
    status,
    reasons: status === 'red' ? [{ rule: 'R3m', message: '용량 다름' }] : [],
  }
}

function stateWith(overrides: Partial<CheckState>, input: Partial<CheckState['input']> = {}) {
  const base = unlockedCheckState()
  return { ...base, ...overrides, input: { ...base.input, ...input } }
}

// 상태를 깊게 얼린다(입력 불변 확인용)
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

// vi 언어 파일이 깨진 문장 데이터(ko·성분 사전은 정상)
const brokenVi: LoadPhrasesResult = {
  ok: false,
  errors: [{ lang: 'vi', path: 'education.X', message: '테스트 오류' }],
}

// 틀을 쓰는 검수 문장 하나와 단위 코드가 있는 약 행 하나(vi가 깨지면 둘 다 DATA 사유만 생긴다)
function dataOnlyState(): CheckState {
  return stateWith(
    { sentences: [sentence('p1', { kind: 'phrase', code: 'EDU_X', status: 'phrase' })] },
    { lang: 'vi', meds: [med({ unitCode: 'TAB' })] },
  )
}

const DATA_ONLY_RESULT: CheckResult = {
  target: { kind: 'sentence', id: 's1' },
  status: 'red',
  reasons: [{ rule: 'DATA', message: '문장 틀 없음 — vi:education.X' }],
}

describe('summarize', () => {
  it('뺀 문장을 빼고 문장 수와 약 행 수를 더해 m을 센다', () => {
    const state = stateWith(
      {
        sentences: [
          sentence('s1', { ...RED }),
          sentence('s2', { ...YELLOW, confirmed: true }),
          sentence('s3', { ...RED }),
        ],
        removed: [{ id: 's3' }],
        results: [medResult(0, 'red')],
      },
      { meds: [med(), med({ confirmed: true })] },
    )
    expect(summarize(state)).toEqual({ confirmed: 2, total: 4, red: 2, yellow: 1 })
  })

  it('빈 상태는 모두 0이다', () => {
    expect(summarize(unlockedCheckState())).toEqual({ confirmed: 0, total: 0, red: 0, yellow: 0 })
  })

  it('결과(check.results)가 빨강이면 문장 자체 상태가 통과여도 빨강으로 센다', () => {
    const state = stateWith({ sentences: [sentence('s1')] })
    const check: BookletCheck = {
      results: [{ target: { kind: 'sentence', id: 's1' }, status: 'red', reasons: [] }],
      outputLocked: true,
      lockReasons: ['red'],
      missingTemplates: [],
    }
    expect(summarize(state, check).red).toBe(1)
  })
})

describe('confirmSentence', () => {
  it('빨강 문장은 거절하고 state를 바꾸지 않는다', () => {
    const state = deepFreeze(stateWith({ sentences: [sentence('s1', { ...RED })] }))
    const out = confirmSentence(state, 's1')
    expect(out).toEqual({ refused: '빨강 줄은 고치거나 빼야 확인할 수 있습니다' })
    expect(state.sentences[0]?.confirmed).toBe(false)
  })

  it('번역 실패(forwardFailed) 문장은 거절한다', () => {
    const state = deepFreeze(
      stateWith({ sentences: [sentence('s1', { translateState: 'forwardFailed' })] }),
    )
    expect(confirmSentence(state, 's1')).toEqual({
      refused: '번역하지 못한 줄은 다시 시도하거나 고쳐야 확인할 수 있습니다',
    })
  })

  it('노랑 문장은 그 문장만 확인한 새 state를 돌려준다', () => {
    const state = deepFreeze(
      stateWith({ sentences: [sentence('s1', { ...YELLOW }), sentence('s2')] }),
    )
    const out = confirmSentence(state, 's1')
    if (!('state' in out)) throw new Error('거절되면 안 된다')
    expect(out.state.sentences[0]?.confirmed).toBe(true)
    expect(out.state.sentences[1]).toBe(state.sentences[1])
    expect(out.state.input).toBe(state.input)
    expect(state.sentences[0]?.confirmed).toBe(false)
  })

  it('빨강이 check.results에서만 오면(문장 자체는 통과) 거절한다', () => {
    const state = deepFreeze(stateWith({ sentences: [sentence('s1')] }))
    const check: BookletCheck = {
      results: [
        {
          target: { kind: 'sentence', id: 's1' },
          status: 'red',
          reasons: [{ rule: 'R2t', message: '시간 다름' }],
        },
      ],
      outputLocked: true,
      lockReasons: ['unconfirmed', 'red'],
      missingTemplates: [],
    }
    expect(confirmSentence(state, 's1', check)).toEqual({
      refused: '빨강 줄은 고치거나 빼야 확인할 수 있습니다',
    })
  })

  it('DATA 사유만 있는 빨강 문장은 확인할 수 있다(잠금은 missingTemplate이 유지한다)', () => {
    const state = deepFreeze(dataOnlyState())
    const check = computeLock(state, brokenVi)
    const out = confirmSentence(state, 'p1', check)
    if (!('state' in out)) throw new Error('거절되면 안 된다')
    expect(out.state.sentences[0]?.confirmed).toBe(true)
  })

  it('없는 문장이나 뺀 문장은 거절한다', () => {
    const state = deepFreeze(stateWith({ sentences: [sentence('s1')], removed: [{ id: 's1' }] }))
    expect(confirmSentence(state, 's1')).toEqual({ refused: '확인할 줄을 찾을 수 없습니다' })
    expect(confirmSentence(state, 'nope')).toEqual({ refused: '확인할 줄을 찾을 수 없습니다' })
  })
})

describe('confirmMed', () => {
  it('빨강 행은 거절한다(P-7)', () => {
    const state = deepFreeze(stateWith({ results: [medResult(0, 'red')] }, { meds: [med()] }))
    expect(confirmMed(state, 0)).toEqual({ refused: '빨강 줄은 고치거나 빼야 확인할 수 있습니다' })
    expect(state.input.meds[0]?.confirmed).toBe(false)
  })

  it('통과 행은 그 행만 확인한 새 state를 돌려준다', () => {
    const state = deepFreeze(
      stateWith({ results: [medResult(1, 'red')] }, { meds: [med(), med()] }),
    )
    const out = confirmMed(state, 0)
    if (!('state' in out)) throw new Error('거절되면 안 된다')
    expect(out.state.input.meds[0]?.confirmed).toBe(true)
    expect(out.state.input.meds[1]).toBe(state.input.meds[1])
    expect(out.state.sentences).toBe(state.sentences)
  })

  it('DATA 사유만 있는 빨강 행은 확인할 수 있다(약 행은 뺄 수 없다)', () => {
    const state = deepFreeze(dataOnlyState())
    const check = computeLock(state, brokenVi)
    const out = confirmMed(state, 0, check)
    if (!('state' in out)) throw new Error('거절되면 안 된다')
    expect(out.state.input.meds[0]?.confirmed).toBe(true)
  })

  it('범위 밖 행은 거절한다', () => {
    const state = deepFreeze(stateWith({}, { meds: [med()] }))
    expect(confirmMed(state, 3)).toEqual({ refused: '확인할 줄을 찾을 수 없습니다' })
  })
})

describe('evidenceLabel', () => {
  const input = { ...unlockedCheckState().input, memo: 'a\nb\n샤워 금지\n3일간', checkedCodes: [] }

  it('memo 근거는 1부터 센 줄 번호와 그 줄 글자를 보인다', () => {
    const s = sentence('s1', { evidence: { type: 'memo', lines: [2, 3] } })
    expect(evidenceLabel(s, input)).toEqual({ text: '3·4줄: 샤워 금지 3일간', checked: false })
  })

  it('checked 근거는 "체크한 교육"이다', () => {
    const s = sentence('s1', { evidence: { type: 'checked', code: 'EDU1' }, code: 'EDU1' })
    expect(evidenceLabel(s, { ...input, checkedCodes: ['EDU1'] })).toEqual({
      text: '체크한 교육',
      checked: false,
    })
  })

  it('prescription 근거는 1부터 센 "처방 n행"이다', () => {
    const s = sentence('s1', { evidence: { type: 'prescription', medIndex: 1 } })
    expect(evidenceLabel(s, input)).toEqual({ text: '처방 2행', checked: false })
  })

  it('memo 근거인데 code가 checkedCodes에 있으면 "체크한 교육" 표시를 함께 단다', () => {
    const s = sentence('s1', { evidence: { type: 'memo', lines: [0] }, code: 'EDU1' })
    expect(evidenceLabel(s, { ...input, checkedCodes: ['EDU1'] })).toEqual({
      text: '1줄: a',
      checked: true,
    })
    expect(evidenceLabel(s, input).checked).toBe(false)
  })

  it('줄 번호를 정렬하고 중복을 없앤 뒤 보인다', () => {
    const s = sentence('s1', { evidence: { type: 'memo', lines: [3, 2, 3] } })
    expect(evidenceLabel(s, input).text).toBe('3·4줄: 샤워 금지 3일간')
  })

  it('근거 줄이 없으면 "메모" 표시만 보인다', () => {
    const s = sentence('s1', { evidence: { type: 'memo', lines: [] } })
    expect(evidenceLabel(s, input)).toEqual({ text: '메모', checked: false })
  })

  it('없는 줄 번호는 글자 없이 번호만 보인다', () => {
    const s = sentence('s1', { evidence: { type: 'memo', lines: [9] } })
    expect(evidenceLabel(s, input).text).toBe('10줄: ')
  })
})

describe('lockMessages', () => {
  it('네 잠금 사유를 순서대로 실제 수와 함께 문구로 바꾼다', () => {
    const state = stateWith(
      {
        sentences: [
          sentence('s1', { ...RED }),
          sentence('s2', { confirmed: true }),
          sentence('s3'),
        ],
        removed: [{ id: 's3' }],
        results: [medResult(0, 'red')],
      },
      { meds: [med(), med()], wardPhone: '' },
    )
    const check: BookletCheck = {
      results: state.results,
      outputLocked: true,
      lockReasons: ['unconfirmed', 'red', 'noWardPhone', 'missingTemplate'],
      missingTemplates: ['vi:*'],
    }
    expect(lockMessages(state, check)).toEqual([
      '확인 안 한 줄 3개',
      '빨강 2개',
      '병동 전화 없음',
      '문장 틀 없음',
    ])
  })

  it('잠금 사유가 없으면 빈 목록이다', () => {
    expect(lockMessages(unlockedCheckState())).toEqual([])
  })

  it('R 규칙 빨강과 DATA 빨강이 섞이면 R 규칙 빨강만 센다', () => {
    const state = stateWith({
      sentences: [sentence('s1', { ...RED, confirmed: true }), sentence('s2', { confirmed: true })],
    })
    const check: BookletCheck = {
      results: [{ ...DATA_ONLY_RESULT, target: { kind: 'sentence', id: 's2' } }],
      outputLocked: true,
      lockReasons: ['red', 'missingTemplate'],
      missingTemplates: [],
    }
    expect(lockMessages(state, check)).toEqual(['빨강 1개', '문장 틀 없음'])
  })

  it('기본 computeLock 경로에서 실제 수를 센다', () => {
    const state = stateWith({
      sentences: [sentence('s1', { ...RED }), sentence('s2'), sentence('s3', { confirmed: true })],
    })
    expect(lockMessages(state)).toEqual(['확인 안 한 줄 2개', '빨강 1개'])
  })
})

describe('dataErrorLines', () => {
  it('missingTemplates와 DATA 사유의 틀 ID마다 한 줄을 만든다(중복 없음)', () => {
    const data = { rule: 'DATA' as const, message: '문장 틀 없음 — vi:education.EDU9' }
    const check: BookletCheck = {
      results: [
        { target: { kind: 'sentence', id: 's1' }, status: 'red', reasons: [data] },
        { target: { kind: 'med', index: 0 }, status: 'red', reasons: [data] },
        {
          target: { kind: 'med', index: 1 },
          status: 'red',
          reasons: [{ rule: 'DATA', message: '문장 틀 없음 — ko:units.TAB' }],
        },
      ],
      outputLocked: true,
      lockReasons: ['missingTemplate'],
      missingTemplates: ['vi:education.X', 'ingredients:*'],
    }
    expect(dataErrorLines(check, 'vi')).toEqual([
      '베트남어 문장 틀 없음: vi:education.X — 관리자에게 알려 주세요',
      '성분 사전 문장 틀 없음: ingredients:* — 관리자에게 알려 주세요',
      '베트남어 문장 틀 없음: vi:education.EDU9 — 관리자에게 알려 주세요',
      '한국어 문장 틀 없음: ko:units.TAB — 관리자에게 알려 주세요',
    ])
  })

  it('실제 computeLock 결과(깨진 vi 데이터)에서 책자 단위·문장·약 행 틀 ID 줄을 만든다', () => {
    const check = computeLock(dataOnlyState(), brokenVi)
    expect(dataErrorLines(check, 'vi')).toEqual([
      '베트남어 문장 틀 없음: vi:education.X — 관리자에게 알려 주세요',
      '베트남어 문장 틀 없음: vi:education.EDU_X — 관리자에게 알려 주세요',
      '베트남어 문장 틀 없음: vi:units.TAB — 관리자에게 알려 주세요',
    ])
  })

  it('접두어를 알 수 없는 틀 ID는 선택 언어 이름을 쓴다', () => {
    const check: BookletCheck = {
      results: [],
      outputLocked: true,
      lockReasons: ['missingTemplate'],
      missingTemplates: ['weird'],
    }
    expect(dataErrorLines(check, 'th')).toEqual([
      '태국어 문장 틀 없음: weird — 관리자에게 알려 주세요',
    ])
  })

  it('틀 오류가 없으면 빈 목록이다', () => {
    const check: BookletCheck = {
      results: [{ target: { kind: 'med', index: 0 }, status: 'red', reasons: [] }],
      outputLocked: false,
      lockReasons: [],
      missingTemplates: [],
    }
    expect(dataErrorLines(check, 'en')).toEqual([])
  })
})

describe('sentenceRows', () => {
  it('뺀 문장을 빼고 SectionSchema 순서로 늘어놓는다(같은 칸은 원래 순서)', () => {
    const state = stateWith({
      sentences: [
        sentence('a', { section: 'callIf' }),
        sentence('b', { section: 'myMeds' }),
        sentence('c', { section: 'todo' }),
        sentence('d', { section: 'myMeds' }),
        sentence('e', { section: 'todo' }),
      ],
      removed: [{ id: 'e' }],
    })
    expect(sentenceRows(state).map((row) => row.sentence.id)).toEqual(['b', 'd', 'c', 'a'])
  })

  it('상태는 자체 상태와 결과 중 높은 것이고 같은 사유는 한 번만 보인다', () => {
    const reason = { rule: 'Y1' as const, message: '부정 의심' }
    const state = stateWith({
      sentences: [sentence('s1', { status: 'yellow', reasons: [reason] })],
      results: [
        {
          target: { kind: 'sentence', id: 's1' },
          status: 'red',
          reasons: [reason, { rule: 'R1', message: '숫자 다름' }],
        },
      ],
    })
    const [row] = sentenceRows(state)
    expect(row?.status).toBe('red')
    expect(row?.reasons.map((entry) => entry.message)).toEqual(['부정 의심', '숫자 다름'])
  })

  it('빈 상태는 빈 목록이다', () => {
    expect(sentenceRows(unlockedCheckState())).toEqual([])
  })
})

describe('memoEvidenceLines', () => {
  it('메모 근거 줄을 중복 없이 숫자 순서로 돌려준다', () => {
    expect(
      memoEvidenceLines(sentence('s1', { evidence: { type: 'memo', lines: [10, 2, 2, 1] } })),
    ).toEqual([1, 2, 10])
  })

  it('메모 근거가 아니면 빈 목록이다', () => {
    expect(memoEvidenceLines(sentence('s1', { evidence: { type: 'checked', code: 'X' } }))).toEqual(
      [],
    )
  })
})

describe('translateFailed', () => {
  it.each([
    ['forwardFailed', true],
    ['backFailed', true],
    ['ok', false],
    ['notNeeded', false],
  ] as const)('%s → %s', (translateState, expected) => {
    expect(translateFailed(sentence('s1', { translateState }))).toBe(expected)
  })
})

describe('medRows', () => {
  it('약 표 행을 처방 순서로, 상태는 그 행 결과 기준으로 돌려준다', () => {
    const red = {
      ...medResult(1, 'red'),
      reasons: [...medResult(1, 'red').reasons, ...medResult(1, 'red').reasons],
    }
    const state = stateWith({ results: [red] }, { meds: [med(), med({ productName: '소화제' })] })

    const rows = medRows(state)

    expect(rows.map((row) => [row.index, row.med.productName, row.status])).toEqual([
      [0, '타이레놀', 'pass'],
      [1, '소화제', 'red'],
    ])
    // 같은 사유는 한 번만 담는다
    expect(rows[1]?.reasons).toEqual([{ rule: 'R3m', message: '용량 다름' }])
  })

  it('약이 없으면 빈 목록이다', () => {
    expect(medRows(unlockedCheckState())).toEqual([])
  })
})

describe('medRetranslateIds', () => {
  it('그 행 근거의 free·forwardFailed 문장 id만 고른다(P-6)', () => {
    const rx = (medIndex: number) => ({ type: 'prescription' as const, medIndex })
    const state = stateWith({
      sentences: [
        sentence('hit', { evidence: rx(0), translateState: 'forwardFailed' }),
        sentence('ok', { evidence: rx(0), translateState: 'ok' }),
        sentence('other', { evidence: rx(1), translateState: 'forwardFailed' }),
        sentence('dose', {
          evidence: rx(0),
          kind: 'dose',
          translateState: 'forwardFailed',
        }),
        sentence('memo', { translateState: 'forwardFailed' }),
      ],
    })

    expect(medRetranslateIds(state, 0)).toEqual(['hit'])
  })
})

describe('medSentences·medErrorMessages', () => {
  const rx = (medIndex: number) => ({ type: 'prescription' as const, medIndex })
  const state = stateWith({
    sentences: [
      sentence('a', { evidence: rx(0) }),
      sentence('b', { evidence: rx(0) }),
      sentence('c', { evidence: rx(1) }),
      sentence('m'),
    ],
  })

  it('그 행을 근거로 쓰는 문장만 고른다', () => {
    expect(medSentences(state, 0).map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('그 행 근거 문장의 오류 문구를 같은 문구 한 번씩 돌려준다', () => {
    const errors = { a: 'timeout', b: 'timeout', c: 'network', m: 'network' } as const
    expect(medErrorMessages(state, 0, errors)).toEqual(['60초 안에 응답이 없었습니다'])
    expect(medErrorMessages(state, 2, errors)).toEqual([])
  })
})
