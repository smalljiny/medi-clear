// 책자 뷰(buildView) 테스트: 장 순서·문장 채우기·약 이름·시간표·복용 문장·빠진 코드
import { describe, expect, it } from 'vitest'
import { confirmAll } from '../../fixtures/booklet/confirmAll.ts'
import { CLEAN_IDS, loadClean } from '../../fixtures/examples/checkFixtures.ts'
import type { Lang, Medication } from '../domain/index.ts'
import { fillDoseWith } from '../phrases/fillDose.ts'
import { loadPhrases, type PhraseData } from '../phrases/load.ts'
import type { LanguageFile } from '../phrases/schema.ts'
import { type Raw, remove } from '../phrases/testFixtures.ts'
import type { HelpLine } from './helpLines.ts'
import { type BookletPayload, type PayloadMed, toPayload } from './payload.ts'
import { buildView } from './view.ts'
import type { BookletView, Chapter, ChapterId, MedView } from './viewTypes.ts'

function realPhrases(): PhraseData {
  const loaded = loadPhrases()
  if (!loaded.ok) throw new Error('번들 문장 데이터가 깨졌다')
  return loaded.data
}

const PHRASES = realPhrases()

// 사전에 있는 정상 약(아침 식후·저녁 식후)
const REGULAR_MED: PayloadMed = {
  id: { atc: 'C08CA01' },
  irregular: false,
  dose: 1,
  unitCode: 'TAB',
  frequency: 2,
  slots: [
    { slot: 'evening', mealCode: 'AFTER_MEAL' },
    { slot: 'morning', mealCode: 'AFTER_MEAL' },
  ],
  days: 7,
}

function basePayload(lang: Lang = 'en'): BookletPayload {
  return {
    v: 1,
    lang,
    dischargeDate: '2026-12-01',
    wardPhone: '02-1234-5678',
    nextVisit: { date: '2026-12-15', time: '09:30', deptCode: 'IM' },
    sections: [
      { section: 'myMeds', items: [{ k: 'p', code: 'SWALLOW_WHOLE' }] },
      { section: 'myCondition', items: [{ k: 'f', text: 'Your wound is healing.', ai: true }] },
      {
        section: 'todo',
        items: [
          { k: 'f', text: 'Walk daily', ai: true },
          { k: 'p', code: 'WITH_WATER' },
        ],
      },
      {
        section: 'dont',
        items: [
          { k: 'p', code: 'NO_ALCOHOL' },
          { k: 'f', text: 'No heavy lifting', ai: false },
        ],
      },
      { section: 'callIf', items: [{ k: 'p', code: 'CALL_IF_RASH' }] },
      { section: 'nextVisit', items: [{ k: 'f', text: 'Bring your medicines.', ai: false }] },
    ],
    meds: [REGULAR_MED],
    emergency: { procedures: '담낭 절제술', allergies: '페니실린' },
  }
}

function viewOf(payload: BookletPayload, phrases: PhraseData = PHRASES): BookletView {
  const result = buildView(payload, phrases)
  if (!result.ok) throw new Error(`missing: ${result.missing.join(', ')}`)
  return result.view
}

function chapter<Id extends ChapterId>(view: BookletView, id: Id): Extract<Chapter, { id: Id }> {
  const found = view.chapters.find((c): c is Extract<Chapter, { id: Id }> => c.id === id)
  if (found === undefined) throw new Error(`장 없음: ${id}`)
  return found
}

function firstMed(view: BookletView): MedView {
  const med = chapter(view, 'myMeds').meds[0]
  if (med === undefined) throw new Error('약 없음')
  return med
}

// 언어 파일의 fixed 점 경로 하나를 뺀 문장 데이터(원본은 그대로)
function withoutFixed(lang: 'ko' | Lang, path: string): PhraseData {
  const file = PHRASES.languages[lang]
  const fixed = remove(file.fixed as Raw, path) as LanguageFile['fixed']
  return { ...PHRASES, languages: { ...PHRASES.languages, [lang]: { ...file, fixed } } }
}

// 언어 파일 하나를 바꾼 문장 데이터(원본은 그대로)
function withFile(lang: Lang, patch: (file: LanguageFile) => LanguageFile): PhraseData {
  return {
    ...PHRASES,
    languages: { ...PHRASES.languages, [lang]: patch(PHRASES.languages[lang]) },
  }
}

// 영역에서 키 하나를 뺀 새 레코드(계약상 빠질 수 없는 키라 타입을 넓힌다)
function without<T extends Record<string, unknown>>(table: T, key: string): T {
  const { [key]: _removed, ...rest } = table
  return rest as T
}

describe('buildView: 장 순서와 제목', () => {
  it('장 10개를 정해진 순서로 만든다', () => {
    const view = viewOf(basePayload())
    expect(view.chapters.map((c) => c.id)).toEqual([
      'cover',
      'myMeds',
      'myCondition',
      'todoDont',
      'callIf',
      'nextVisit',
      'record',
      'help',
      'questions',
      'emergency',
    ])
  })

  it('장 제목은 책자 언어 fixed.chapters.*에서 온다', () => {
    const view = viewOf(basePayload('en'))
    expect(view.chapters.map((c) => c.title)).toEqual([
      'Going Home Instructions',
      'My Medicines',
      'My Condition',
      'What to Do · What Not to Do',
      'Call If',
      'My Next Visit',
      'My Daily Record',
      'Phone Help',
      'My Questions',
      'Emergency Card',
    ])
  })

  it('문장이 없는 페이로드에서도 장 10개가 모두 있다', () => {
    const view = viewOf({ ...basePayload(), sections: [], meds: [] })
    expect(view.chapters).toHaveLength(10)
    expect(chapter(view, 'myCondition').sentences).toEqual([])
    expect(chapter(view, 'myMeds').meds).toEqual([])
  })

  it('표지에 퇴원일·병동 전화, 다음 진료 장에 날짜·과 이름이 있다', () => {
    const view = viewOf(basePayload())
    expect(chapter(view, 'cover')).toMatchObject({
      dischargeDate: '2026-12-01',
      wardPhone: '02-1234-5678',
    })
    expect(chapter(view, 'nextVisit').nextVisit).toEqual({
      date: '2026-12-15',
      time: '09:30',
      deptCode: 'IM',
      deptName: PHRASES.languages.en.departments.IM,
    })
    expect(view.lang).toBe('en')
    expect(view.labels.langName).toBe(PHRASES.languages.en.fixed.langName)
  })

  it('다음 진료가 없으면 nextVisit 키가 없다', () => {
    const { nextVisit: _omit, ...rest } = basePayload()
    const view = viewOf(rest)
    expect(chapter(view, 'nextVisit')).not.toHaveProperty('nextVisit')
  })
})

describe('buildView: 문장 채우기', () => {
  it('p는 책자 언어 education[code], f는 text 그대로 + ai', () => {
    const view = viewOf(basePayload('zh'))
    const education = PHRASES.languages.zh.education
    expect(chapter(view, 'myCondition').sentences).toEqual([
      { kind: 'free', text: 'Your wound is healing.', ai: true },
    ])
    expect(chapter(view, 'callIf').sentences).toEqual([
      { kind: 'phrase', code: 'CALL_IF_RASH', text: education.CALL_IF_RASH },
    ])
    expect(chapter(view, 'nextVisit').sentences).toEqual([
      { kind: 'free', text: 'Bring your medicines.', ai: false },
    ])
  })

  it('todo·dont는 todoDont 장 하나에 모이고 문장마다 todo/dont 구분이 남는다', () => {
    const view = viewOf(basePayload())
    const education = PHRASES.languages.en.education
    expect(chapter(view, 'todoDont').sentences).toEqual([
      { mark: 'todo', kind: 'free', text: 'Walk daily', ai: true },
      { mark: 'todo', kind: 'phrase', code: 'WITH_WATER', text: education.WITH_WATER },
      { mark: 'dont', kind: 'phrase', code: 'NO_ALCOHOL', text: education.NO_ALCOHOL },
      { mark: 'dont', kind: 'free', text: 'No heavy lifting', ai: false },
    ])
  })

  it('myMeds 항목의 문장은 내 약 장에 약 목록과 함께 들어간다', () => {
    const view = viewOf(basePayload())
    expect(chapter(view, 'myMeds').sentences).toEqual([
      {
        kind: 'phrase',
        code: 'SWALLOW_WHOLE',
        text: PHRASES.languages.en.education.SWALLOW_WHOLE,
      },
    ])
  })
})

describe('buildView: 약 이름', () => {
  it('zh는 사전 names.innZh', () => {
    expect(firstMed(viewOf(basePayload('zh'))).name).toBe('氨氯地平')
  })

  it('zh 밖 언어는 사전 names.inn', () => {
    expect(firstMed(viewOf(basePayload('th'))).name).toBe('amlodipine')
  })

  it('미등재 약({ name })은 제품명', () => {
    const payload = { ...basePayload(), meds: [{ ...REGULAR_MED, id: { name: '사전에없는약정' } }] }
    expect(firstMed(viewOf(payload)).name).toBe('사전에없는약정')
  })
})

describe('buildView: 시간표와 복용 문장', () => {
  it('4칸을 시점 순서로 만들고 칸마다 복용 여부와 식사 조건 문구를 둔다', () => {
    const file = PHRASES.languages.en
    const med = firstMed(viewOf(basePayload()))
    if (med.irregular) throw new Error('정상 약이어야 한다')
    expect(med.slots).toEqual([
      { slot: 'morning', label: file.slots.morning, taken: true, meal: file.meals.AFTER_MEAL },
      { slot: 'noon', label: file.slots.noon, taken: false },
      { slot: 'evening', label: file.slots.evening, taken: true, meal: file.meals.AFTER_MEAL },
      { slot: 'bedtime', label: file.slots.bedtime, taken: false },
    ])
    expect(med.days).toBe(7)
  })

  it('식사 조건이 없는 칸은 meal 키가 없다', () => {
    const payload = {
      ...basePayload(),
      meds: [{ ...REGULAR_MED, frequency: 1, slots: [{ slot: 'bedtime' as const }] }],
    }
    const med = firstMed(viewOf(payload))
    if (med.irregular) throw new Error('정상 약이어야 한다')
    expect(med.slots[3]).toEqual({
      slot: 'bedtime',
      label: PHRASES.languages.en.slots.bedtime,
      taken: true,
    })
  })

  it('복용 문장은 fillDoseWith(책자 언어 파일, 약) 결과와 같다', () => {
    const med: Medication = {
      productName: '',
      dose: 1,
      unitCode: 'TAB',
      frequency: 2,
      slots: REGULAR_MED.irregular ? [] : REGULAR_MED.slots,
      days: 7,
      irregular: false,
      confirmed: true,
      manualFields: [],
      source: 'text',
    }
    const expected = fillDoseWith(PHRASES.languages.vi, med)
    if (!expected.ok) throw new Error('기대 문장을 만들 수 없다')
    const view = firstMed(viewOf(basePayload('vi')))
    expect(view).toMatchObject({ irregular: false, doseText: expected.text })
  })

  it('irregular 약은 시간표 없이 이름 + text(+ai)', () => {
    const payload = {
      ...basePayload(),
      meds: [
        {
          id: { atc: 'C08CA01' },
          irregular: true as const,
          text: 'Take 1 when in pain',
          ai: true,
        },
      ],
    }
    expect(firstMed(viewOf(payload))).toEqual({
      irregular: true,
      name: 'amlodipine',
      text: 'Take 1 when in pain',
      ai: true,
    })
  })

  it('irregular 약의 ai: false도 그대로 남는다', () => {
    const payload = {
      ...basePayload(),
      meds: [{ id: { name: '약정' }, irregular: true as const, text: 'As needed', ai: false }],
    }
    expect(firstMed(viewOf(payload))).toEqual({
      irregular: true,
      name: '약정',
      text: 'As needed',
      ai: false,
    })
  })

  it('같은 항목이 두 번 오면 두 묶음의 문장을 순서대로 모두 그린다', () => {
    const payload = {
      ...basePayload(),
      sections: [
        { section: 'callIf' as const, items: [{ k: 'f' as const, text: 'First', ai: false }] },
        { section: 'callIf' as const, items: [{ k: 'f' as const, text: 'Second', ai: true }] },
      ],
    }
    expect(chapter(viewOf(payload), 'callIf').sentences.map((s) => s.text)).toEqual([
      'First',
      'Second',
    ])
  })

  it('text가 없는 irregular 약은 이름만', () => {
    const payload = {
      ...basePayload(),
      meds: [{ id: { name: '사전에없는약정' }, irregular: true as const }],
    }
    expect(firstMed(viewOf(payload))).toEqual({ irregular: true, name: '사전에없는약정' })
  })

  it('칸이 비어 복용 문장을 만들 수 없는 정상 약은 이름만 보인다', () => {
    const payload = { ...basePayload(), meds: [{ ...REGULAR_MED, slots: [] }] }
    expect(firstMed(viewOf(payload))).toEqual({ irregular: true, name: 'amlodipine' })
  })
})

describe('buildView: 사전에 없는 코드', () => {
  it('없는 교육 코드 → education.<code>', () => {
    const payload = {
      ...basePayload(),
      sections: [{ section: 'callIf' as const, items: [{ k: 'p' as const, code: 'NOPE' }] }],
    }
    expect(buildView(payload, PHRASES)).toEqual({ ok: false, missing: ['education.NOPE'] })
  })

  it('프로토타입 키(toString)도 없는 코드로 본다', () => {
    const payload = {
      ...basePayload(),
      sections: [{ section: 'todo' as const, items: [{ k: 'p' as const, code: 'toString' }] }],
    }
    expect(buildView(payload, PHRASES)).toEqual({ ok: false, missing: ['education.toString'] })
  })

  it('없는 ATC → ingredients.<atc>', () => {
    const payload = { ...basePayload(), meds: [{ ...REGULAR_MED, id: { atc: 'Z99ZZ99' } }] }
    expect(buildView(payload, PHRASES)).toEqual({ ok: false, missing: ['ingredients.Z99ZZ99'] })
  })

  it('없는 단위 코드 → units.<code>', () => {
    const payload = { ...basePayload(), meds: [{ ...REGULAR_MED, unitCode: 'DROP' }] }
    expect(buildView(payload, PHRASES)).toEqual({ ok: false, missing: ['units.DROP'] })
  })

  it('언어 파일에 시점 이름이 없으면 slots.<slot>', () => {
    const phrases = withFile('en', (file) => ({ ...file, slots: without(file.slots, 'noon') }))
    expect(buildView(basePayload(), phrases)).toEqual({ ok: false, missing: ['slots.noon'] })
  })

  it('약이 없어도 기록표 머리글의 시점 이름이 없으면 slots.<slot>', () => {
    const phrases = withFile('en', (file) => ({ ...file, slots: without(file.slots, 'noon') }))
    const payload = { ...basePayload(), meds: [] }
    expect(buildView(payload, phrases)).toEqual({ ok: false, missing: ['slots.noon'] })
  })

  it('없는 식사 코드 → meals.<code>', () => {
    const payload = {
      ...basePayload(),
      meds: [{ ...REGULAR_MED, frequency: 1, slots: [{ slot: 'noon' as const, mealCode: 'X' }] }],
    }
    expect(buildView(payload, PHRASES)).toEqual({ ok: false, missing: ['meals.X'] })
  })

  it('missing은 중복 없이 만난 순서(문장 → 약)로 모은다', () => {
    const payload = {
      ...basePayload(),
      sections: [
        {
          section: 'todo' as const,
          items: [
            { k: 'p' as const, code: 'B' },
            { k: 'p' as const, code: 'A' },
            { k: 'p' as const, code: 'B' },
          ],
        },
      ],
      meds: [
        { ...REGULAR_MED, id: { atc: 'Z99ZZ99' }, unitCode: 'DROP' },
        { ...REGULAR_MED, id: { atc: 'Z99ZZ99' }, unitCode: 'DROP' },
      ],
    }
    expect(buildView(payload, PHRASES)).toEqual({
      ok: false,
      missing: ['education.B', 'education.A', 'ingredients.Z99ZZ99', 'units.DROP'],
    })
  })

  it('장 제목·고정 문구가 없으면 fixed.<경로>', () => {
    const phrases = withFile('en', (file) => {
      const chapters = file.fixed.chapters
      if (typeof chapters !== 'object') throw new Error('chapters가 객체여야 한다')
      return {
        ...file,
        fixed: {
          ...without(file.fixed, 'aiNote'),
          chapters: without(chapters, 'help'),
        },
      }
    })
    expect(buildView(basePayload(), phrases)).toEqual({
      ok: false,
      missing: ['fixed.chapters.help', 'fixed.aiNote'],
    })
  })
})

describe('buildView: 예시와 불변성', () => {
  it.each(CLEAN_IDS)('%s 확인 상태의 페이로드는 뷰가 만들어진다', (id) => {
    const result = buildView(toPayload(confirmAll(loadClean(id))), PHRASES)
    expect(result).toMatchObject({ ok: true })
  })

  it('페이로드를 바꾸지 않는다', () => {
    const payload = basePayload()
    const before = structuredClone(payload)
    buildView(payload, PHRASES)
    expect(payload).toEqual(before)
  })
})

// 기록표·도움 전화·질문 쪽·응급 카드(Story 5)
const fixedOf = (lang: 'ko' | Lang, path: string): string => {
  const found = path
    .split('.')
    .reduce<unknown>(
      (node, key) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[key]
          : undefined,
      PHRASES.languages[lang].fixed,
    )
  if (typeof found !== 'string') throw new Error(`fixed 문구 없음: ${lang} ${path}`)
  return found
}

const regularWithDays = (days: number): PayloadMed => ({ ...REGULAR_MED, days })

describe('buildView: 기록표', () => {
  const rowsOf = (meds: PayloadMed[], dischargeDate = '2026-12-01') =>
    chapter(viewOf({ ...basePayload(), dischargeDate, meds }), 'record').dates

  it.each([
    [3, 7],
    [7, 7],
    [10, 10],
    [14, 14],
    [30, 14],
  ])('정상 약 최대 days %i → %i줄', (days, rows) => {
    expect(rowsOf([regularWithDays(2), regularWithDays(days)])).toHaveLength(rows)
  })

  it('약이 없으면 7줄', () => {
    expect(rowsOf([])).toHaveLength(7)
  })

  it('자유 용법 약만 있으면 7줄', () => {
    expect(rowsOf([{ id: { name: '약정' }, irregular: true }])).toHaveLength(7)
  })

  it('칸이 비어 뷰에서 이름만 보이는 정상 약도 페이로드의 days로 센다', () => {
    expect(rowsOf([{ ...REGULAR_MED, slots: [], days: 10 }])).toHaveLength(10)
  })

  it('날짜는 퇴원일부터 하루씩, 월·연도를 넘긴다', () => {
    expect(rowsOf([regularWithDays(7)], '2026-12-28')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ])
  })

  it('윤년 2월 말도 하루씩 넘긴다', () => {
    expect(rowsOf([], '2028-02-27').slice(0, 4)).toEqual([
      '2028-02-27',
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
    ])
  })

  it('열 머리글은 fixed.record.*, 복용 칸은 시점 순서의 slots 이름', () => {
    const file = PHRASES.languages.vi
    const record = chapter(viewOf(basePayload('vi')), 'record')
    expect(record.headers).toEqual({
      date: fixedOf('vi', 'record.date'),
      temperature: fixedOf('vi', 'record.temperature'),
      pain: fixedOf('vi', 'record.pain'),
      dose: fixedOf('vi', 'record.dose'),
    })
    expect(record.slots).toEqual([
      { slot: 'morning', label: file.slots.morning },
      { slot: 'noon', label: file.slots.noon },
      { slot: 'evening', label: file.slots.evening },
      { slot: 'bedtime', label: file.slots.bedtime },
    ])
  })
})

describe('buildView: 도움 전화', () => {
  it('JSON 순서로 3줄, 이름·운영 시간은 책자 언어 fixed.help.<id>.*, 번호는 JSON', () => {
    const help = chapter(viewOf(basePayload('th')), 'help')
    expect(help.lines).toEqual([
      {
        id: '1345',
        tel: '1345',
        name: fixedOf('th', 'help.1345.name'),
        hours: fixedOf('th', 'help.1345.hours'),
      },
      {
        id: 'danuri',
        tel: '1577-1366',
        name: fixedOf('th', 'help.danuri.name'),
        hours: fixedOf('th', 'help.danuri.hours'),
      },
      {
        id: '119',
        tel: '119',
        name: fixedOf('th', 'help.119.name'),
        hours: fixedOf('th', 'help.119.hours'),
      },
    ])
  })

  it('주입한 목록의 순서와 번호를 그대로 쓴다', () => {
    const lines: HelpLine[] = [
      { id: '119', tel: '119', hoursKey: 'help.119.hours' },
      { id: '1345', tel: '1345-0', hoursKey: 'help.1345.hours' },
    ]
    const result = buildView(basePayload(), PHRASES, lines)
    if (!result.ok) throw new Error('뷰가 만들어져야 한다')
    expect(chapter(result.view, 'help').lines.map(({ id, tel }) => ({ id, tel }))).toEqual([
      { id: '119', tel: '119' },
      { id: '1345', tel: '1345-0' },
    ])
  })
})

describe('buildView: 질문 쪽', () => {
  it('추천 질문 3개를 책자 언어와 한국어로, 빈 줄 6개', () => {
    const questions = chapter(viewOf(basePayload('zh')), 'questions')
    expect(questions.questions).toEqual(
      ['q1', 'q2', 'q3'].map((q) => ({
        text: fixedOf('zh', `questions.${q}`),
        ko: fixedOf('ko', `questions.${q}`),
      })),
    )
    expect(questions.blankLines).toBe(6)
  })
})

describe('buildView: 응급 카드', () => {
  const bilingual = (path: string) => ({ text: fixedOf('en', path), ko: fixedOf('ko', path) })

  it('항목 이름은 책자 언어 + 한국어', () => {
    expect(chapter(viewOf(basePayload()), 'emergency').labels).toEqual({
      procedures: bilingual('emergency.procedures'),
      meds: bilingual('emergency.meds'),
      allergies: bilingual('emergency.allergies'),
      wardPhone: bilingual('emergency.wardPhone'),
    })
  })

  it('값은 수술·시술·알레르기 한국어 원문, 약은 사전 names.ko(미등재는 제품명), 병동 전화', () => {
    const payload = {
      ...basePayload(),
      meds: [
        REGULAR_MED,
        { id: { name: '사전에없는약정' }, irregular: true as const },
        { ...REGULAR_MED, slots: [] },
      ],
    }
    expect(chapter(viewOf(payload), 'emergency')).toMatchObject({
      procedures: '담낭 절제술',
      allergies: '페니실린',
      meds: [PHRASES.ingredients.entries.C08CA01?.names.ko, '사전에없는약정', '암로디핀'],
      wardPhone: '02-1234-5678',
    })
  })

  it('수술·시술·알레르기가 없으면 키가 없다', () => {
    const emergency = chapter(viewOf({ ...basePayload(), emergency: {}, meds: [] }), 'emergency')
    expect(emergency).not.toHaveProperty('procedures')
    expect(emergency).not.toHaveProperty('allergies')
    expect(emergency.meds).toEqual([])
  })
})

describe('buildView: Story 5 고정 문구가 없을 때', () => {
  it.each([
    ['en', 'record.pain', 'fixed.record.pain'],
    ['en', 'help.danuri.hours', 'fixed.help.danuri.hours'],
    ['en', 'help.119.name', 'fixed.help.119.name'],
    ['en', 'questions.q2', 'fixed.questions.q2'],
    ['en', 'emergency.meds', 'fixed.emergency.meds'],
    ['ko', 'questions.q3', 'ko:fixed.questions.q3'],
    ['ko', 'emergency.wardPhone', 'ko:fixed.emergency.wardPhone'],
  ] as const)('%s fixed.%s → %s', (lang, path, expected) => {
    expect(buildView(basePayload(), withoutFixed(lang, path))).toEqual({
      ok: false,
      missing: [expected],
    })
  })
})
