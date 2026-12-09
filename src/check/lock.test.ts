import { describe, expect, it } from 'vitest'
import type { CheckResult, Medication, Reason, RuleId, Sentence } from '../domain/index.ts'
import { type LoadPhrasesResult, loadPhrases, type PhraseData } from '../phrases/index.ts'
import { type CheckState, computeLock, recheck } from './index.ts'

// 번들 데이터(정상). 깨진 결과는 테스트마다 만들어 주입한다
const bundled = loadPhrases()
function bundledData(): PhraseData {
  if (!bundled.ok) throw new Error('번들 문장 데이터가 깨져 있다')
  return bundled.data
}

type LanguageFile = PhraseData['languages']['ko']

// 한 언어 파일의 한 영역에서 키 하나를 지운 정상(ok:true) 결과
function withoutKey(
  lang: keyof PhraseData['languages'],
  section: 'education' | 'units' | 'slots' | 'meals',
  key: string,
): LoadPhrasesResult {
  const data = bundledData()
  const file = data.languages[lang]
  const { [key]: _removed, ...rest } = file[section] as Record<string, string>
  const changed = { ...file, [section]: rest } as unknown as LanguageFile
  return { ok: true, data: { ...data, languages: { ...data.languages, [lang]: changed } } }
}

function broken(
  ...errors: { lang: 'ko' | 'en' | 'zh' | 'vi' | 'th' | 'ingredients'; path: string }[]
): LoadPhrasesResult {
  return { ok: false, errors: errors.map((error) => ({ ...error, message: '테스트 오류' })) }
}

// 확인을 마친 검수 문장(메모 0번 줄 근거)
function phraseSentence(id: string, code: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'dont',
    ko: '술을 마시지 마세요.',
    evidence: { type: 'memo', lines: [0] },
    kind: 'phrase',
    code,
    aiTranslated: false,
    status: 'phrase',
    reasons: [],
    translateState: 'notNeeded',
    confirmed: true,
    ...overrides,
  }
}

// 확인을 마친 free 문장
function freeSentence(id: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'todo',
    ko: '3일 동안 샤워하지 마세요.',
    evidence: { type: 'memo', lines: [1] },
    kind: 'free',
    translated: 'Do not shower for 3 days.',
    backTranslated: '3일 동안 샤워하지 마세요.',
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: true,
    ...overrides,
  }
}

// 약 표 행 근거 복용 문장
function doseSentence(id: string, medIndex: number): Sentence {
  return {
    id,
    section: 'myMeds',
    ko: '1회 1정, 하루 1번 아침에 7일 동안 드세요.',
    evidence: { type: 'prescription', medIndex },
    kind: 'dose',
    aiTranslated: false,
    status: 'phrase',
    reasons: [],
    translateState: 'notNeeded',
    confirmed: true,
  }
}

function med(overrides: Partial<Medication> = {}): Medication {
  return {
    productName: '노바스크정5밀리그램',
    ingredientCode: 'C08CA01',
    dose: 1,
    unitCode: 'TAB',
    frequency: 1,
    slots: [{ slot: 'morning', mealCode: 'AFTER_MEAL' }],
    days: 7,
    irregular: false,
    confirmed: true,
    manualFields: [],
    source: 'krcore',
    ...overrides,
  }
}

const sentenceResult = (id: string, status: CheckResult['status'], reasons: Reason[] = []) =>
  ({ target: { kind: 'sentence', id }, status, reasons }) satisfies CheckResult

const medResult = (index: number, status: CheckResult['status'], reasons: Reason[] = []) =>
  ({ target: { kind: 'med', index }, status, reasons }) satisfies CheckResult

// 네 잠금 이유가 모두 없는 상태: 모두 확인, 빨강 없음, 병동 전화 있음, 틀 완비
function clearState(overrides: Partial<CheckState> = {}, input: Partial<CheckState['input']> = {}) {
  const base: CheckState = {
    input: {
      lang: 'en',
      memo: '술 금지\n3일 샤워 금지',
      wardPhone: '02-000-0000',
      dischargeDate: '2026-12-10',
      checkedCodes: [],
      meds: [med()],
      ...input,
    },
    sentences: [phraseSentence('s1', 'NO_ALCOHOL'), freeSentence('s2'), doseSentence('d0', 0)],
    removed: [],
    results: [
      sentenceResult('s1', 'phrase'),
      sentenceResult('s2', 'pass'),
      sentenceResult('d0', 'phrase'),
      medResult(0, 'pass'),
    ],
  }
  return { ...base, ...overrides }
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

const rules = (reasons: readonly Reason[]): RuleId[] => reasons.map((reason) => reason.rule)

function resultFor(list: readonly CheckResult[], target: CheckResult['target']): CheckResult {
  const found = list.find((r) =>
    r.target.kind === 'sentence'
      ? target.kind === 'sentence' && r.target.id === target.id
      : target.kind === 'med' && r.target.index === target.index,
  )
  if (found === undefined) throw new Error(`결과 없음: ${JSON.stringify(target)}`)
  return found
}

const R1: Reason = { rule: 'R1', message: '근거 메모 줄 없음' }

describe('computeLock — 잠금 이유 네 가지', () => {
  it('넷 다 없으면 열린다', () => {
    const lock = computeLock(clearState())
    expect(lock.outputLocked).toBe(false)
    expect(lock.lockReasons).toEqual([])
    expect(lock.missingTemplates).toEqual([])
  })

  it('기본 인자(번들 데이터)로도 같은 결과다', () => {
    expect(computeLock(clearState())).toEqual(computeLock(clearState(), bundled))
  })

  it('unconfirmed 단독: 빼지 않은 문장 하나가 확인 전', () => {
    const state = clearState({
      sentences: [phraseSentence('s1', 'NO_ALCOHOL'), freeSentence('s2', { confirmed: false })],
    })
    const lock = computeLock(state)
    expect(lock.outputLocked).toBe(true)
    expect(lock.lockReasons).toEqual(['unconfirmed'])
  })

  it('unconfirmed 단독: 약 표 행이 확인 전', () => {
    const lock = computeLock(clearState({}, { meds: [med({ confirmed: false })] }))
    expect(lock.lockReasons).toEqual(['unconfirmed'])
  })

  it('뺀 문장은 확인 전이어도 잠그지 않는다', () => {
    const state = clearState({
      sentences: [phraseSentence('s1', 'NO_ALCOHOL'), freeSentence('s2', { confirmed: false })],
      removed: [{ id: 's2' }],
    })
    expect(computeLock(state).outputLocked).toBe(false)
  })

  it('red 단독: 빼지 않은 대상에 R 규칙 사유', () => {
    const state = clearState({
      results: [sentenceResult('s1', 'phrase'), sentenceResult('s2', 'red', [R1])],
    })
    const lock = computeLock(state)
    expect(lock.outputLocked).toBe(true)
    expect(lock.lockReasons).toEqual(['red'])
  })

  it('red 단독: 약 표 행의 R4', () => {
    const state = clearState({
      results: [medResult(0, 'red', [{ rule: 'R4', message: '원문에 없는 숫자', field: 'dose' }])],
    })
    expect(computeLock(state).lockReasons).toEqual(['red'])
  })

  it('결과가 없는 문장은 문장의 reasons로 빨강을 본다', () => {
    const state = clearState({
      sentences: [freeSentence('s9', { status: 'red', reasons: [R1] })],
      results: [],
    })
    expect(computeLock(state).lockReasons).toEqual(['red'])
  })

  it('결과에 R 사유가 없어도 문장 자체 사유에 R이 있으면 빨강을 숨기지 않는다', () => {
    const state = clearState({
      sentences: [freeSentence('s2', { status: 'red', reasons: [R1] })],
      results: [sentenceResult('s2', 'pass')],
    })
    expect(computeLock(state).lockReasons).toEqual(['red'])
  })

  it('뺀 문장의 빨강·노랑과 EXC 노랑은 잠그지 않는다', () => {
    const state = clearState({
      removed: [{ id: 's2' }],
      results: [
        sentenceResult('s1', 'yellow', [{ rule: 'EXC', message: '숫자 비교 불가 (R2m)' }]),
        sentenceResult('s2', 'red', [R1]),
      ],
    })
    expect(computeLock(state).outputLocked).toBe(false)
  })

  it('이미 있던 DATA 사유만으로는 red가 아니다(G7)', () => {
    const state = clearState({
      results: [sentenceResult('s2', 'red', [{ rule: 'DATA', message: '이전 DATA' }])],
    })
    const lock = computeLock(state)
    expect(lock.lockReasons).toEqual([])
    // 이전 DATA는 다시 계산해 지운다
    expect(resultFor(lock.results, { kind: 'sentence', id: 's2' }).reasons).toEqual([])
  })

  it('noWardPhone 단독: 공백뿐인 병동 전화', () => {
    const lock = computeLock(clearState({}, { wardPhone: '   ' }))
    expect(lock.outputLocked).toBe(true)
    expect(lock.lockReasons).toEqual(['noWardPhone'])
  })

  it('missingTemplate 단독: 선택 언어의 책자 틀 누락', () => {
    const lock = computeLock(clearState(), broken({ lang: 'en', path: 'fixed.disclaimer' }))
    expect(lock.outputLocked).toBe(true)
    expect(lock.lockReasons).toEqual(['missingTemplate'])
    expect(lock.missingTemplates).toEqual(['en:fixed.disclaimer'])
  })

  it('여러 이유는 정해진 순서로 모두 담는다', () => {
    const state = clearState(
      {
        sentences: [freeSentence('s2', { confirmed: false })],
        results: [sentenceResult('s2', 'red', [R1])],
      },
      { wardPhone: '' },
    )
    const lock = computeLock(state, broken({ lang: 'en', path: 'templates.dose' }))
    expect(lock.lockReasons).toEqual(['unconfirmed', 'red', 'noWardPhone', 'missingTemplate'])
  })
})

describe('computeLock — 문장 틀 완비(G9)', () => {
  it('선택 언어 파일이 깨지면 missingTemplates에 넣고, 그 언어를 쓰는 문장·행에 DATA', () => {
    const lock = computeLock(clearState(), broken({ lang: 'en', path: 'templates.dose' }))
    expect(lock.missingTemplates).toEqual(['en:templates.dose'])
    expect(lock.lockReasons).toEqual(['missingTemplate'])

    const phrase = resultFor(lock.results, { kind: 'sentence', id: 's1' })
    expect(phrase.status).toBe('red')
    expect(phrase.reasons).toContainEqual({
      rule: 'DATA',
      message: '문장 틀 없음 — en:education.NO_ALCOHOL',
    })
    const row = resultFor(lock.results, { kind: 'med', index: 0 })
    expect(row.status).toBe('red')
    expect(row.reasons).toEqual(
      expect.arrayContaining([
        { rule: 'DATA', message: '문장 틀 없음 — en:units.TAB', field: 'unitCode' },
        { rule: 'DATA', message: '문장 틀 없음 — en:slots.morning', field: 'slots' },
        { rule: 'DATA', message: '문장 틀 없음 — en:meals.AFTER_MEAL', field: 'slots' },
      ]),
    )
    // 교육 코드·약 행을 쓰지 않는 free 문장은 DATA 없음
    expect(resultFor(lock.results, { kind: 'sentence', id: 's2' }).reasons).toEqual([])
  })

  it('ko·ingredients 오류도 책자를 잠그고, 다른 언어만 깨지면 잠그지 않는다', () => {
    const lock = computeLock(
      clearState(),
      broken(
        { lang: 'ko', path: 'fixed.langName' },
        { lang: 'ingredients', path: 'C08CA01' },
        { lang: 'th', path: 'templates.dose' },
        { lang: 'ko', path: 'fixed.langName' },
      ),
    )
    expect(lock.missingTemplates).toEqual(['ko:fixed.langName', 'ingredients:C08CA01'])
    expect(lock.lockReasons).toEqual(['missingTemplate'])

    const others = computeLock(clearState(), broken({ lang: 'th', path: 'templates.dose' }))
    expect(others.outputLocked).toBe(false)
    expect(others.missingTemplates).toEqual([])
  })

  it('오류 목록 없이 ok:false면 선택 언어·ko·성분 사전 모두 잠그고 문장·행에 DATA', () => {
    const lock = computeLock(clearState(), { ok: false, errors: [] })
    expect(lock.missingTemplates).toEqual(['en:*', 'ko:*', 'ingredients:*'])
    expect(lock.lockReasons).toEqual(['missingTemplate'])
    expect(resultFor(lock.results, { kind: 'sentence', id: 's1' }).status).toBe('red')
    expect(resultFor(lock.results, { kind: 'med', index: 0 }).status).toBe('red')
  })

  it('ok:true인데 문장 코드가 선택 언어 파일에 없으면 그 문장만 DATA, missingTemplates는 비어 있다', () => {
    const lock = computeLock(clearState(), withoutKey('en', 'education', 'NO_ALCOHOL'))
    expect(lock.lockReasons).toEqual(['missingTemplate'])
    expect(lock.missingTemplates).toEqual([])
    const phrase = resultFor(lock.results, { kind: 'sentence', id: 's1' })
    expect(phrase.status).toBe('red')
    expect(phrase.reasons).toEqual([
      { rule: 'DATA', message: '문장 틀 없음 — en:education.NO_ALCOHOL' },
    ])
    expect(resultFor(lock.results, { kind: 'med', index: 0 }).reasons).toEqual([])
  })

  it('체크 근거 문장의 코드가 ko 파일에 없어도 DATA', () => {
    const checked = phraseSentence('c1', 'NO_DRIVING', {
      evidence: { type: 'checked', code: 'NO_DRIVING' },
    })
    const lock = computeLock(
      clearState({ sentences: [checked], results: [] }),
      withoutKey('ko', 'education', 'NO_DRIVING'),
    )
    expect(lock.lockReasons).toEqual(['missingTemplate'])
    expect(resultFor(lock.results, { kind: 'sentence', id: 'c1' }).reasons).toEqual([
      { rule: 'DATA', message: '문장 틀 없음 — ko:education.NO_DRIVING' },
    ])
  })

  it('사전에 없는 unitCode는 그 행과 그 행의 복용 문장에 DATA, 앞선 사유는 남긴다', () => {
    const y2: Reason = { rule: 'Y2', message: '횟수 범위 밖' }
    const state = clearState(
      { results: [sentenceResult('d0', 'phrase'), medResult(0, 'yellow', [y2])] },
      { meds: [med({ unitCode: 'BOTTLE' })] },
    )
    const lock = computeLock(state)
    expect(lock.lockReasons).toEqual(['missingTemplate'])
    const row = resultFor(lock.results, { kind: 'med', index: 0 })
    expect(row.status).toBe('red')
    expect(row.reasons).toEqual([
      y2,
      { rule: 'DATA', message: '문장 틀 없음 — en:units.BOTTLE', field: 'unitCode' },
      { rule: 'DATA', message: '문장 틀 없음 — ko:units.BOTTLE', field: 'unitCode' },
    ])
    const dose = resultFor(lock.results, { kind: 'sentence', id: 'd0' })
    expect(dose.status).toBe('red')
    expect(rules(dose.reasons)).toEqual(['DATA', 'DATA'])
  })

  it('사전에 없는 mealCode·칸도 그 행에 DATA', () => {
    const lock = computeLock(
      clearState({}, { meds: [med({ slots: [{ slot: 'noon', mealCode: 'WITH_JUICE' }] })] }),
      withoutKey('en', 'slots', 'noon'),
    )
    const row = resultFor(lock.results, { kind: 'med', index: 0 })
    expect(row.reasons).toEqual([
      { rule: 'DATA', message: '문장 틀 없음 — en:slots.noon', field: 'slots' },
      { rule: 'DATA', message: '문장 틀 없음 — en:meals.WITH_JUICE', field: 'slots' },
      { rule: 'DATA', message: '문장 틀 없음 — ko:meals.WITH_JUICE', field: 'slots' },
    ])
  })

  it('뺀 문장은 틀이 없어도 DATA·잠금 대상이 아니다', () => {
    const state = clearState({
      sentences: [phraseSentence('s1', 'UNKNOWN_CODE')],
      removed: [{ id: 's1' }],
      results: [],
    })
    const lock = computeLock(state)
    expect(lock.outputLocked).toBe(false)
    expect(lock.results).toEqual([])
  })

  it('코드 없는 검수 문장·빈 칸 행은 틀을 쓰지 않는다', () => {
    const state = clearState(
      { sentences: [phraseSentence('s1', 'X', { code: undefined })], results: [] },
      { meds: [med({ unitCode: undefined, slots: [] })] },
    )
    expect(computeLock(state, broken({ lang: 'en', path: 'units' })).results).toEqual([])
  })

  it('DATA 대상이 결과 목록에 없으면 새 결과를 만든다(문장 종류로 등급 계산)', () => {
    const state = clearState({ sentences: [phraseSentence('s1', 'UNKNOWN_CODE')], results: [] })
    const lock = computeLock(state)
    expect(lock.results).toEqual([
      {
        target: { kind: 'sentence', id: 's1' },
        status: 'red',
        reasons: [
          { rule: 'DATA', message: '문장 틀 없음 — en:education.UNKNOWN_CODE' },
          { rule: 'DATA', message: '문장 틀 없음 — ko:education.UNKNOWN_CODE' },
        ],
      },
    ])
  })
})

describe('computeLock — 경계', () => {
  it('식사 조건 없는 칸은 칸 틀만 본다', () => {
    const lock = computeLock(
      clearState({}, { meds: [med({ slots: [{ slot: 'bedtime' }] })] }),
      withoutKey('ko', 'slots', 'bedtime'),
    )
    expect(resultFor(lock.results, { kind: 'med', index: 0 }).reasons).toEqual([
      { rule: 'DATA', message: '문장 틀 없음 — ko:slots.bedtime', field: 'slots' },
    ])
  })

  it('없는 행을 가리키는 복용 문장은 행 DATA를 받지 않는다', () => {
    const state = clearState(
      { sentences: [doseSentence('d9', 9)], results: [] },
      { meds: [med({ unitCode: 'BOTTLE' })] },
    )
    const lock = computeLock(state)
    expect(lock.results.map((r) => r.target)).toEqual([{ kind: 'med', index: 0 }])
  })

  it('사라진 문장의 이전 결과에서 DATA를 지우면 free처럼 등급을 다시 계산한다', () => {
    const state = clearState({
      results: [sentenceResult('gone', 'red', [{ rule: 'DATA', message: '이전 DATA' }])],
    })
    const lock = computeLock(state)
    expect(resultFor(lock.results, { kind: 'sentence', id: 'gone' })).toEqual(
      sentenceResult('gone', 'pass'),
    )
    expect(lock.outputLocked).toBe(false)
  })
})

describe('computeLock — 불변·재잠금', () => {
  it('얼린 입력 state를 바꾸지 않는다', () => {
    const state = deepFreeze(clearState({}, { meds: [med({ unitCode: 'BOTTLE' })] }))
    const snapshot = structuredClone(state)
    expect(() => computeLock(state)).not.toThrow()
    expect(state).toEqual(snapshot)
  })

  it('확인 완료 뒤 recheck로 문장 하나를 고치면 다시 unconfirmed로 잠근다', () => {
    const state = clearState()
    expect(computeLock(state).outputLocked).toBe(false)
    const changed = recheck(state, { kind: 'sentence', id: 's2', evidenceLines: [1] })
    const lock = computeLock(changed.state)
    expect(lock.outputLocked).toBe(true)
    expect(lock.lockReasons).toEqual(['unconfirmed'])
  })
})
