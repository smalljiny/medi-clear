// 책자 페이로드(BookletPayloadSchema·toPayload) 테스트
import { describe, expect, it } from 'vitest'
import { confirmAll } from '../../fixtures/booklet/confirmAll.ts'
import { CLEAN_IDS, loadClean } from '../../fixtures/examples/checkFixtures.ts'
import type { CheckState } from '../check/index.ts'
import type { Medication, Section, Sentence } from '../domain/index.ts'
import { type BookletPayload, BookletPayloadSchema, toPayload } from './payload.ts'

// 사전에 있는 약(ATC 키로 찾는다)
const KNOWN_MED: Medication = {
  productName: '노바스크정5밀리그램',
  ingredientCode: 'C08CA01',
  dose: 1,
  unitCode: 'TAB',
  frequency: 1,
  slots: [{ slot: 'morning', mealCode: 'afterMeal' }],
  days: 14,
  irregular: false,
  confirmed: true,
  manualFields: [],
  source: 'text',
}

// 사전에 없는 약
const UNKNOWN_MED: Medication = {
  ...KNOWN_MED,
  productName: '사전에없는약정',
  ingredientCode: undefined,
}

// 자유 용법 약(제품명으로 사전에서 찾는다)
const IRREGULAR_MED: Medication = {
  productName: '트리돌캡슐50밀리그램',
  dose: 1,
  unitCode: 'CAP',
  slots: [],
  days: 3,
  freeText: '아플 때 1캡슐',
  irregular: true,
  confirmed: true,
  manualFields: [],
  source: 'text',
}

function sentence(
  id: string,
  section: Section,
  patch: Partial<Sentence> & Pick<Sentence, 'kind'>,
): Sentence {
  return {
    id,
    section,
    ko: `${id} 한국어`,
    evidence: { type: 'memo', lines: [0] },
    aiTranslated: false,
    status: 'pass',
    reasons: [],
    translateState: 'notNeeded',
    confirmed: true,
    ...patch,
  }
}

const phrase = (id: string, section: Section, code: string) =>
  sentence(id, section, { kind: 'phrase', code })

const free = (id: string, section: Section, translated: string, ai = true) =>
  sentence(id, section, {
    kind: 'free',
    translated,
    aiTranslated: ai,
    translateState: 'ok',
  })

// 섹션 순서를 일부러 뒤섞은 기본 상태
function baseState(): CheckState {
  return {
    input: {
      lang: 'vi',
      memo: '메모',
      wardPhone: '02-1234-5678',
      dischargeDate: '2026-12-01',
      patientName: '김환자',
      nextVisit: { date: '2026-12-15', time: '09:30', deptCode: 'IM' },
      allergies: '페니실린',
      procedures: '담낭 절제술',
      checkedCodes: [],
      meds: [KNOWN_MED, UNKNOWN_MED, IRREGULAR_MED],
    },
    sentences: [
      phrase('m:0', 'callIf', 'CALL_FEVER'),
      free('m:1', 'todo', 'Walk daily'),
      phrase('m:2', 'myCondition', 'COND_A'),
      phrase('m:3', 'todo', 'TODO_B'),
      free('m:4', 'dont', 'No alcohol', false),
      sentence('d:0', 'myMeds', {
        kind: 'dose',
        evidence: { type: 'prescription', medIndex: 0 },
      }),
      sentence('d:1', 'myMeds', {
        kind: 'dose',
        evidence: { type: 'prescription', medIndex: 1 },
      }),
      sentence('d:2', 'myMeds', {
        kind: 'free',
        evidence: { type: 'prescription', medIndex: 2 },
        translated: 'Uống 1 viên khi đau',
        aiTranslated: true,
        translateState: 'ok',
      }),
      phrase('m:5', 'nextVisit', 'VISIT_X'),
    ],
    removed: [],
    results: [],
  }
}

// 항목 하나의 문장 목록(없으면 undefined)
function itemsOf(payload: BookletPayload, section: Section) {
  return payload.sections.find((s) => s.section === section)?.items
}

describe('toPayload: 항목·문장', () => {
  it('항목 순서(myMeds→…→nextVisit)와 항목 안 문장 순서를 지키고 빈 항목은 넣지 않는다', () => {
    const payload = toPayload(baseState())
    expect(payload.sections.map((s) => s.section)).toEqual([
      'myCondition',
      'todo',
      'dont',
      'callIf',
      'nextVisit',
    ])
    expect(itemsOf(payload, 'todo')).toEqual([
      { k: 'f', text: 'Walk daily', ai: true },
      { k: 'p', code: 'TODO_B' },
    ])
  })

  it('메모에서 온 myMeds 문장은 myMeds 항목으로 맨 앞에 둔다', () => {
    const state = baseState()
    const withMemoMed = {
      ...state,
      sentences: [...state.sentences, phrase('m:6', 'myMeds', 'MED_TIP')],
    }
    const payload = toPayload(withMemoMed)
    expect(payload.sections[0]).toEqual({ section: 'myMeds', items: [{ k: 'p', code: 'MED_TIP' }] })
  })

  it('뺀 문장(state.removed)은 넣지 않고, 모두 빠진 항목은 생략한다', () => {
    const state = { ...baseState(), removed: [{ id: 'm:3' }, { id: 'm:2' }] }
    const payload = toPayload(state)
    expect(payload.sections.map((s) => s.section)).not.toContain('myCondition')
    expect(itemsOf(payload, 'todo')).toEqual([{ k: 'f', text: 'Walk daily', ai: true }])
  })

  it('phrase는 코드만, free는 번역문과 aiTranslated만 담는다(한국어 없음)', () => {
    const payload = toPayload(baseState())
    expect(itemsOf(payload, 'callIf')).toEqual([{ k: 'p', code: 'CALL_FEVER' }])
    expect(itemsOf(payload, 'dont')).toEqual([{ k: 'f', text: 'No alcohol', ai: false }])
    expect(JSON.stringify(payload.sections)).not.toContain('한국어')
  })

  it('번역문이 없거나 공백뿐인 free 문장은 빈 항목으로 넣지 않는다', () => {
    const state = baseState()
    const untranslated = [
      sentence('m:6', 'todo', {
        kind: 'free',
        translateState: 'forwardFailed',
        aiTranslated: true,
      }),
      sentence('m:7', 'todo', { kind: 'free', translated: '  ', aiTranslated: true }),
    ]
    const payload = toPayload({ ...state, sentences: [...state.sentences, ...untranslated] })
    expect(itemsOf(payload, 'todo')).toEqual([
      { k: 'f', text: 'Walk daily', ai: true },
      { k: 'p', code: 'TODO_B' },
    ])
    expect(BookletPayloadSchema.safeParse(payload).success).toBe(true)
  })

  it('처방 근거 문장은 sections에 없다', () => {
    const payload = toPayload(baseState())
    expect(payload.sections.map((s) => s.section)).not.toContain('myMeds')
    expect(JSON.stringify(payload.sections)).not.toContain('Uống')
  })
})

describe('toPayload: 약', () => {
  it('사전 등재 약은 { atc }, 미등재 약은 { name: productName }을 식별자로 쓴다', () => {
    const payload = toPayload(baseState())
    expect(payload.meds.map((m) => m.id)).toEqual([
      { atc: 'C08CA01' },
      { name: '사전에없는약정' },
      { atc: 'N02AX02' },
    ])
  })

  it('정상 약은 용량·단위·횟수·칸·일수를 그대로 담는다', () => {
    const payload = toPayload(baseState())
    expect(payload.meds[0]).toEqual({
      id: { atc: 'C08CA01' },
      irregular: false,
      dose: 1,
      unitCode: 'TAB',
      frequency: 1,
      slots: [{ slot: 'morning', mealCode: 'afterMeal' }],
      days: 14,
    })
  })

  it('자유 용법 약의 번역문·aiTranslated는 meds[medIndex].text·ai에만 있다', () => {
    const payload = toPayload(baseState())
    expect(payload.meds[2]).toEqual({
      id: { atc: 'N02AX02' },
      irregular: true,
      text: 'Uống 1 viên khi đau',
      ai: true,
    })
  })

  it('자유 용법 약 문장을 뺐으면 text·ai 키가 없다(약은 남는다)', () => {
    const payload = toPayload({ ...baseState(), removed: [{ id: 'd:2' }] })
    expect(payload.meds).toHaveLength(3)
    expect(payload.meds[2]).toEqual({ id: { atc: 'N02AX02' }, irregular: true })
    expect(Object.keys(payload.meds[2] ?? {})).not.toContain('text')
    expect(Object.keys(payload.meds[2] ?? {})).not.toContain('ai')
  })

  it('자유 용법 약 문장에 번역문이 없으면(forwardFailed) text·ai 없이 이름만 담는다', () => {
    const state = baseState()
    const sentences = state.sentences.map((s) =>
      s.id === 'd:2'
        ? { ...s, ko: '', translated: undefined, translateState: 'forwardFailed' as const }
        : s,
    )
    const payload = toPayload({ ...state, sentences })
    expect(payload.meds[2]).toEqual({ id: { atc: 'N02AX02' }, irregular: true })
  })

  it.each(['dose', 'unitCode', 'frequency', 'days'] as const)(
    '정상 약에 %s가 빠지면 irregular: true, text 없이 이름만 담는다',
    (field) => {
      const state = baseState()
      const broken: Medication = { ...KNOWN_MED, [field]: undefined }
      const payload = toPayload({ ...state, input: { ...state.input, meds: [broken] } })
      expect(payload.meds).toEqual([{ id: { atc: 'C08CA01' }, irregular: true }])
    },
  )
})

describe('toPayload: 입력 정보', () => {
  it('emergency·nextVisit·wardPhone·dischargeDate·lang을 복사하고 v는 1이다', () => {
    const payload = toPayload(baseState())
    expect(payload.v).toBe(1)
    expect(payload.lang).toBe('vi')
    expect(payload.wardPhone).toBe('02-1234-5678')
    expect(payload.dischargeDate).toBe('2026-12-01')
    expect(payload.nextVisit).toEqual({ date: '2026-12-15', time: '09:30', deptCode: 'IM' })
    expect(payload.emergency).toEqual({ procedures: '담낭 절제술', allergies: '페니실린' })
  })

  it('다음 진료·수술·알레르기가 없으면 키를 두지 않는다', () => {
    const state = baseState()
    const { nextVisit: _n, allergies: _a, procedures: _p, ...rest } = state.input
    const payload = toPayload({ ...state, input: rest })
    expect(Object.hasOwn(payload, 'nextVisit')).toBe(false)
    expect(payload.emergency).toEqual({})
  })

  it.each(['', '   '])('수술·알레르기가 비었거나 공백뿐(%j)이면 키를 두지 않는다', (blank) => {
    const state = baseState()
    const payload = toPayload({
      ...state,
      input: { ...state.input, procedures: blank, allergies: blank },
    })
    expect(payload.emergency).toEqual({})
    expect(BookletPayloadSchema.safeParse(payload).success).toBe(true)
  })

  it('patientName을 넣은 상태에서도 페이로드에 이름이 없다', () => {
    const payload = toPayload(baseState())
    expect(JSON.stringify(payload)).not.toContain('김환자')
    expect(Object.hasOwn(payload, 'patientName')).toBe(false)
  })

  it('입력 상태를 바꾸지 않는다', () => {
    const state = baseState()
    const before = structuredClone(state)
    toPayload(state)
    toPayload({ ...state, removed: [{ id: 'd:2' }] })
    expect(state).toEqual(before)
  })
})

describe('BookletPayloadSchema', () => {
  const valid = () => toPayload(baseState())

  it.each([
    ['v가 1이 아님', { v: 2 }],
    ['지원하지 않는 언어', { lang: 'ko' }],
    ['실재하지 않는 날짜', { dischargeDate: '2026-02-30' }],
    ['patientName 같은 모르는 키', { patientName: '김환자' }],
  ])('%s이면 거부한다', (_label, patch) => {
    expect(BookletPayloadSchema.safeParse({ ...valid(), ...patch }).success).toBe(false)
  })

  it('알 수 없는 항목·문장 형식을 거부한다', () => {
    const badSection = { ...valid(), sections: [{ section: 'other', items: [] }] }
    const badItem = {
      ...valid(),
      sections: [{ section: 'todo', items: [{ k: 'f', text: 'x' }] }],
    }
    expect(BookletPayloadSchema.safeParse(badSection).success).toBe(false)
    expect(BookletPayloadSchema.safeParse(badItem).success).toBe(false)
  })

  it.each(['', '  '])('번역문이 비었거나 공백뿐(%j)이면 거부한다', (text) => {
    const sections = [{ section: 'todo', items: [{ k: 'f', text, ai: true }] }]
    const meds = [{ id: { name: 'x' }, irregular: true, text, ai: true }]
    expect(BookletPayloadSchema.safeParse({ ...valid(), sections }).success).toBe(false)
    expect(BookletPayloadSchema.safeParse({ ...valid(), meds }).success).toBe(false)
  })

  it('nextVisit에 모르는 키가 있으면 거부한다', () => {
    const payload = valid()
    const nextVisit = { date: '2026-12-15', patientName: '김환자' }
    expect(BookletPayloadSchema.safeParse({ ...payload, nextVisit }).success).toBe(false)
  })

  it('정상 약의 복용 칸(slots[])에 모르는 키가 있으면 거부한다', () => {
    const payload = valid()
    const [first, ...rest] = payload.meds
    if (first === undefined || first.irregular) throw new Error('첫 약은 정상 약이다')
    const slots = [{ slot: 'morning', mealCode: 'afterMeal', extra: 1 }]
    const meds = [{ ...first, slots }, ...rest]
    expect(BookletPayloadSchema.safeParse({ ...payload, meds }).success).toBe(false)
  })

  it('정상 약에 필수 값이 빠지면 거부한다', () => {
    const payload = valid()
    const meds = [{ id: { atc: 'C08CA01' }, irregular: false, dose: 1 }]
    expect(BookletPayloadSchema.safeParse({ ...payload, meds }).success).toBe(false)
  })

  it.each(CLEAN_IDS)('%s: 확인을 마친 예시 상태의 페이로드가 스키마를 통과한다', (id) => {
    const result = BookletPayloadSchema.safeParse(toPayload(confirmAll(loadClean(id))))
    expect(result.success).toBe(true)
  })
})
