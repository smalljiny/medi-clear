import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLEAN_IDS, loadClean, readJson } from '../../fixtures/examples/checkFixtures.ts'
import { recheck } from '../check/index.ts'
import { CheckStateSchema } from '../check/state.ts'
import type { BookletInput, Medication } from '../domain/index.ts'
import { fillDose, phraseText } from '../phrases/index.ts'
import { buildState } from './build.ts'
import { type OrganizeResponse, OrganizeResponseSchema } from './organizeContract.ts'

const ORGANIZE_DIR = join(import.meta.dirname, '../../fixtures/api/organize')

function exampleInput(id: string): BookletInput {
  return loadClean(id).input
}

function organized(id: string): OrganizeResponse {
  return OrganizeResponseSchema.parse(readJson(join(ORGANIZE_DIR, `${id}.json`)))
}

const regularMed: Medication = {
  productName: '다이아벡스정500밀리그램',
  dose: 1,
  unitCode: 'TAB',
  frequency: 2,
  slots: [
    { slot: 'morning', mealCode: 'WITH_MEAL' },
    { slot: 'evening', mealCode: 'AFTER_MEAL' },
  ],
  days: 14,
  irregular: false,
  confirmed: false,
  manualFields: [],
  source: 'text',
}

const irregularMed: Medication = {
  productName: '타이레놀정500밀리그램',
  slots: [],
  freeText: '아플 때 1알 드세요.',
  irregular: true,
  confirmed: false,
  manualFields: [],
  source: 'text',
}

function baseInput(overrides: Partial<BookletInput> = {}): BookletInput {
  return {
    lang: 'en',
    memo: '첫째 줄\n둘째 줄',
    wardPhone: '02-1234-5678',
    dischargeDate: '2026-12-09',
    checkedCodes: [],
    meds: [],
    ...overrides,
  }
}

const EMPTY: OrganizeResponse = { sentences: [] }
const INITIAL = { status: 'pass', reasons: [], confirmed: false } as const

describe('buildState — 체크한 코드', () => {
  it('목록 안 코드는 c:<code> 검수 문장이 되고 FR-02 묶음 항목에 들어간다', () => {
    const state = buildState(baseInput({ checkedCodes: ['NO_ALCOHOL', 'STORE_FRIDGE'] }), EMPTY)
    expect(state.sentences).toEqual([
      {
        id: 'c:NO_ALCOHOL',
        section: 'dont',
        ko: phraseText('ko', 'NO_ALCOHOL'),
        evidence: { type: 'checked', code: 'NO_ALCOHOL' },
        kind: 'phrase',
        code: 'NO_ALCOHOL',
        aiTranslated: false,
        translateState: 'notNeeded',
        ...INITIAL,
      },
      {
        id: 'c:STORE_FRIDGE',
        section: 'myMeds',
        ko: phraseText('ko', 'STORE_FRIDGE'),
        evidence: { type: 'checked', code: 'STORE_FRIDGE' },
        kind: 'phrase',
        code: 'STORE_FRIDGE',
        aiTranslated: false,
        translateState: 'notNeeded',
        ...INITIAL,
      },
    ])
  })

  it('목록 밖 코드는 문장을 만들지 않는다', () => {
    const state = buildState(
      baseInput({ checkedCodes: ['UNKNOWN', 'DIZZY_SIT', '__proto__'] }),
      EMPTY,
    )
    expect(state.sentences.map((s) => s.id)).toEqual(['c:DIZZY_SIT'])
    expect(state.sentences[0]?.section).toBe('callIf')
  })

  it('같은 코드를 여러 번 체크해도 문장은 처음 것 하나다(문장 id가 겹치지 않게)', () => {
    const state = buildState(
      baseInput({ checkedCodes: ['NO_ALCOHOL', 'DIZZY_SIT', 'NO_ALCOHOL'] }),
      EMPTY,
    )
    expect(state.sentences.map((s) => s.id)).toEqual(['c:NO_ALCOHOL', 'c:DIZZY_SIT'])
  })
})

describe('buildState — 정리 결과', () => {
  it('code 없는 문장은 m:<순번> free 문장이고 번역 전 상태(forwardFailed)다', () => {
    const state = buildState(baseInput(), {
      sentences: [
        { section: 'myCondition', ko: '퇴원합니다.', lines: [0], code: null },
        { section: 'todo', ko: '걸으세요.', lines: [1, 0], code: null },
      ],
    })
    expect(state.sentences).toEqual([
      {
        id: 'm:0',
        section: 'myCondition',
        ko: '퇴원합니다.',
        evidence: { type: 'memo', lines: [0] },
        kind: 'free',
        aiTranslated: true,
        translateState: 'forwardFailed',
        ...INITIAL,
      },
      {
        id: 'm:1',
        section: 'todo',
        ko: '걸으세요.',
        evidence: { type: 'memo', lines: [1, 0] },
        kind: 'free',
        aiTranslated: true,
        translateState: 'forwardFailed',
        ...INITIAL,
      },
    ])
    expect(state.sentences[0]).not.toHaveProperty('code')
  })

  it('code 있는 문장은 phrase이고 ko는 AI 문장이 아니라 코드 문장이다', () => {
    const state = buildState(baseInput(), {
      sentences: [{ section: 'dont', ko: '술은 드시지 마세요.', lines: [1], code: 'NO_ALCOHOL' }],
    })
    expect(state.sentences).toEqual([
      {
        id: 'm:0',
        section: 'dont',
        ko: phraseText('ko', 'NO_ALCOHOL'),
        evidence: { type: 'memo', lines: [1] },
        kind: 'phrase',
        code: 'NO_ALCOHOL',
        aiTranslated: false,
        translateState: 'notNeeded',
        ...INITIAL,
      },
    ])
  })

  it('section은 코드 묶음이 아니라 응답 값을 쓴다', () => {
    const state = buildState(baseInput(), {
      sentences: [{ section: 'todo', ko: '술 금지', lines: [0], code: 'NO_ALCOHOL' }],
    })
    expect(state.sentences[0]?.section).toBe('todo')
  })
})

describe('buildState — 약 표 행', () => {
  it('정기 약은 d:<medIndex> dose 문장이고 ko는 fillDose 결과다', () => {
    const state = buildState(baseInput({ meds: [regularMed] }), EMPTY)
    const filled = fillDose('ko', regularMed)
    expect(filled.ok).toBe(true)
    expect(state.sentences).toEqual([
      {
        id: 'd:0',
        section: 'myMeds',
        ko: filled.ok ? filled.text : 'unreachable',
        evidence: { type: 'prescription', medIndex: 0 },
        kind: 'dose',
        aiTranslated: false,
        translateState: 'notNeeded',
        ...INITIAL,
      },
    ])
  })

  it('fillDose가 실패한 정기 약도 ko가 빈 dose 문장을 만든다', () => {
    const { dose: _dose, ...withoutDose } = regularMed
    const state = buildState(baseInput({ meds: [withoutDose] }), EMPTY)
    expect(state.sentences).toHaveLength(1)
    expect(state.sentences[0]).toMatchObject({ id: 'd:0', kind: 'dose', ko: '' })
  })

  it('자유 용법(irregular) 약은 freeText로 free 문장을 만든다', () => {
    const state = buildState(baseInput({ meds: [regularMed, irregularMed] }), EMPTY)
    expect(state.sentences[1]).toEqual({
      id: 'd:1',
      section: 'myMeds',
      ko: '아플 때 1알 드세요.',
      evidence: { type: 'prescription', medIndex: 1 },
      kind: 'free',
      aiTranslated: true,
      translateState: 'forwardFailed',
      ...INITIAL,
    })
  })

  it.each([
    ['없음', undefined],
    ['빈 문자열', ''],
    ['공백뿐', '  \n\t '],
  ])(
    'freeText가 %s인 자유 용법 약은 빈 ko의 free 문장을 만든다(recheck가 freeText를 비울 때와 같은 표현)',
    (_label, freeText) => {
      const { freeText: _f, ...rest } = irregularMed
      const med: Medication = freeText === undefined ? rest : { ...rest, freeText }
      const state = buildState(baseInput({ meds: [med, regularMed] }), EMPTY)
      expect(state.sentences.map((s) => s.id)).toEqual(['d:0', 'd:1'])
      expect(state.sentences[0]).toMatchObject({
        id: 'd:0',
        ko: '',
        kind: 'free',
        aiTranslated: true,
        translateState: 'forwardFailed',
      })
    },
  )

  it('빈 freeText 약에 나중에 freeText를 채우면 recheck가 그 약의 문장을 다시 만든다(spec §3.3)', () => {
    const { freeText: _f, ...rest } = irregularMed
    const state = buildState(baseInput({ meds: [rest] }), EMPTY)
    const { state: next } = recheck(state, {
      kind: 'med',
      index: 0,
      fields: { freeText: '아플 때 1알 드세요.' },
    })
    expect(next.sentences.find((s) => s.id === 'd:0')).toMatchObject({
      ko: '아플 때 1알 드세요.',
      kind: 'free',
      translateState: 'forwardFailed',
    })
  })
})

describe('buildState — 상태 전체', () => {
  it('순서는 정리 결과 → 약(medIndex 순) → 체크 코드(checkedCodes 순)이고 같은 코드도 합치지 않는다', () => {
    const state = buildState(
      baseInput({ meds: [regularMed, irregularMed], checkedCodes: ['DIZZY_SIT', 'NO_ALCOHOL'] }),
      {
        sentences: [
          { section: 'dont', ko: '술 금지', lines: [0], code: 'NO_ALCOHOL' },
          { section: 'todo', ko: '걸으세요.', lines: [1], code: null },
        ],
      },
    )
    expect(state.sentences.map((s) => s.id)).toEqual([
      'm:0',
      'm:1',
      'd:0',
      'd:1',
      'c:DIZZY_SIT',
      'c:NO_ALCOHOL',
    ])
  })

  it('input을 담고 removed·results는 비어 있으며 CheckStateSchema를 통과한다', () => {
    const input = baseInput({ meds: [regularMed], checkedCodes: ['WITH_WATER'] })
    const state = buildState(input, EMPTY)
    expect(state.input).toEqual(input)
    expect(state.removed).toEqual([])
    expect(state.results).toEqual([])
    expect(CheckStateSchema.safeParse(state).success).toBe(true)
  })

  it('같은 입력과 같은 응답이면 같은 상태를 만든다', () => {
    const input = exampleInput('ex02')
    expect(buildState(input, organized('ex02'))).toEqual(buildState(input, organized('ex02')))
  })
})

describe('buildState — 예시 세트 10건(L1)', () => {
  it.each(CLEAN_IDS)('%s: m: 문장의 evidence.lines·section·ko가 정리 픽스처와 같다', (id) => {
    const input = exampleInput(id)
    const response = organized(id)
    const state = buildState(input, response)
    expect(CheckStateSchema.safeParse(state).success).toBe(true)

    const memoSentences = state.sentences.filter((s) => s.id.startsWith('m:'))
    expect(memoSentences).toHaveLength(response.sentences.length)
    response.sentences.forEach((expected, index) => {
      const sentence = memoSentences[index]
      expect(sentence?.id).toBe(`m:${index}`)
      expect(sentence?.evidence).toEqual({ type: 'memo', lines: expected.lines })
      expect(sentence?.section).toBe(expected.section)
      expect(sentence?.ko).toBe(
        expected.code === null ? expected.ko : phraseText('ko', expected.code),
      )
    })
  })

  it.each(CLEAN_IDS)('%s: 입력·응답 객체를 바꾸지 않는다', (id) => {
    const input = exampleInput(id)
    const response = organized(id)
    const inputBefore = structuredClone(input)
    const responseBefore = structuredClone(response)
    buildState(input, response)
    expect(input).toEqual(inputBefore)
    expect(response).toEqual(responseBefore)
  })

  it('ex02의 NO_ALCOHOL 정리 문장은 phrase이고 코드 문장을 쓴다', () => {
    const state = buildState(exampleInput('ex02'), organized('ex02'))
    const coded = state.sentences.filter((s) => s.id.startsWith('m:') && s.kind === 'phrase')
    expect(coded).toHaveLength(1)
    expect(coded[0]).toMatchObject({
      code: 'NO_ALCOHOL',
      ko: phraseText('ko', 'NO_ALCOHOL'),
      translateState: 'notNeeded',
      aiTranslated: false,
    })
  })
})
