import { describe, expect, expectTypeOf, it } from 'vitest'
import type { z } from 'zod'
import {
  DEPARTMENT_CODES,
  DOTLESS_KEY,
  EDUCATION_CODES,
  EXPECTED_PLACEHOLDERS,
  FIXED_KEYS,
  LANG5,
  Lang5Schema,
  type LanguageFile,
  LanguageFileSchema,
  MEAL_CODES,
  META_KEYS,
  SECTION_KEYS,
  SLOT_KEYS,
  TEMPLATE_KEYS,
  TOP_LEVEL_KEYS,
  UNIT_CODES,
} from './schema'
import { remove, set, validFile, withFixed, withSection } from './testFixtures'

describe('계약 상수', () => {
  it('EDUCATION_CODES는 FR-02의 15개 코드를 순서대로 가진다', () => {
    expect(EDUCATION_CODES).toHaveLength(15)
    expect(EDUCATION_CODES).toEqual([
      'SWALLOW_WHOLE',
      'WITH_WATER',
      'MISSED_DOSE',
      'NO_ALCOHOL',
      'NO_DRIVING',
      'NO_GRAPEFRUIT',
      'GAP_DAIRY',
      'NO_STOP',
      'FINISH_ANTIBIOTIC',
      'SEEK_CARE_NOW',
      'DIZZY_SIT',
      'CALL_IF_RASH',
      'STORE_ROOM',
      'STORE_FRIDGE',
      'AWAY_CHILDREN',
    ])
  })

  it('FIXED_KEYS에 chapters.* 10개와 menu.* 6개가 있다', () => {
    expect(FIXED_KEYS.filter((key) => key.startsWith('chapters.'))).toEqual([
      'chapters.cover',
      'chapters.myMeds',
      'chapters.myCondition',
      'chapters.todoDont',
      'chapters.callIf',
      'chapters.nextVisit',
      'chapters.record',
      'chapters.help',
      'chapters.questions',
      'chapters.emergency',
    ])
    expect(FIXED_KEYS.filter((key) => key.startsWith('menu.'))).toEqual([
      'menu.review',
      'menu.question',
      'menu.callIf',
      'menu.nextVisitMeds',
      'menu.emergency',
      'menu.help',
    ])
  })

  it('FIXED_KEYS는 Story 10 목록 43개이고 중복이 없다', () => {
    expect(FIXED_KEYS).toHaveLength(43)
    expect(new Set(FIXED_KEYS).size).toBe(FIXED_KEYS.length)
    expect(FIXED_KEYS).toEqual(
      expect.arrayContaining([
        'disclaimer',
        'aiBadge',
        'aiNote',
        'scanQr',
        'langName',
        'record.date',
        'record.temperature',
        'record.pain',
        'record.dose',
        'help.1345.name',
        'help.1345.hours',
        'help.danuri.name',
        'help.danuri.hours',
        'help.119.name',
        'help.119.hours',
        'questions.q1',
        'questions.q2',
        'questions.q3',
        'emergency.procedures',
        'emergency.meds',
        'emergency.allergies',
        'emergency.wardPhone',
        'patient.errorReissue',
        'patient.offline',
        'patient.toKorean',
        'patient.addCalendar',
        'patient.calendarTitle',
      ]),
    )
  })

  it('단위·식사·진료과·슬롯·언어 코드 목록이 계약과 같다', () => {
    expect(UNIT_CODES).toEqual(['TAB', 'CAP', 'PACK', 'ML'])
    expect(MEAL_CODES).toEqual(['BEFORE_MEAL', 'WITH_MEAL', 'AFTER_MEAL', 'EMPTY_STOMACH'])
    expect(DEPARTMENT_CODES).toEqual(['IM', 'GS', 'OS', 'OG', 'PED', 'NS', 'URO', 'CS'])
    expect(SLOT_KEYS).toEqual(['morning', 'noon', 'evening', 'bedtime'])
    expect(LANG5).toEqual(['ko', 'en', 'zh', 'vi', 'th'])
    expect(TOP_LEVEL_KEYS).toEqual([
      'meta',
      'fixed',
      'education',
      'units',
      'slots',
      'meals',
      'departments',
      'templates',
    ])
  })

  it('META_KEYS·TEMPLATE_KEYS·SECTION_KEYS의 순서가 고정되어 있다', () => {
    expect(META_KEYS).toEqual(['lang', 'reviewed', 'sources'])
    expect(TEMPLATE_KEYS).toEqual(['dose', 'doseSlotMeals', 'doseNoMeal', 'slotMeal', 'listSep'])
    expect(Object.keys(SECTION_KEYS)).toEqual([
      'meta',
      'education',
      'units',
      'slots',
      'meals',
      'departments',
      'templates',
    ])
    expect(SECTION_KEYS.meta).toEqual(META_KEYS)
    expect(SECTION_KEYS.templates).toEqual(TEMPLATE_KEYS)
  })

  it('DOTLESS_KEY는 점이 없고 비어 있지 않은 키만 맞는다', () => {
    expect(DOTLESS_KEY.test('help')).toBe(true)
    expect(DOTLESS_KEY.test('1345')).toBe(true)
    expect(DOTLESS_KEY.test('menu.help')).toBe(false)
    expect(DOTLESS_KEY.test('')).toBe(false)
  })

  it('EXPECTED_PLACEHOLDERS는 틀 5개의 기대 자리 표시자 집합이다', () => {
    expect(Object.keys(EXPECTED_PLACEHOLDERS)).toEqual([...TEMPLATE_KEYS])
    expect(EXPECTED_PLACEHOLDERS.dose).toEqual(['dose', 'unit', 'freq', 'slots', 'meal', 'days'])
    expect(EXPECTED_PLACEHOLDERS.doseSlotMeals).toEqual([
      'dose',
      'unit',
      'freq',
      'slotMeals',
      'days',
    ])
    expect(EXPECTED_PLACEHOLDERS.doseNoMeal).toEqual(['dose', 'unit', 'freq', 'slots', 'days'])
    expect(EXPECTED_PLACEHOLDERS.slotMeal).toEqual(['slot', 'meal'])
    expect(EXPECTED_PLACEHOLDERS.listSep).toEqual([])
  })
})

describe('Lang5Schema', () => {
  it('5개 언어 코드만 허용한다', () => {
    for (const lang of LANG5) expect(Lang5Schema.safeParse(lang).success).toBe(true)
    expect(Lang5Schema.safeParse('ja').success).toBe(false)
  })
})

describe('LanguageFileSchema', () => {
  it('계약 상수로 만든 정상 파일을 통과시킨다', () => {
    expect(LanguageFileSchema.safeParse(validFile('ko')).success).toBe(true)
  })

  it('th처럼 meta.sources가 빈 배열이어도 통과한다', () => {
    const file = withSection(validFile('th'), 'meta', { sources: [] })
    expect(LanguageFileSchema.safeParse(file).success).toBe(true)
  })

  it('객체가 아닌 입력을 예외 없이 거부한다', () => {
    expect(LanguageFileSchema.safeParse(null).success).toBe(false)
    expect(LanguageFileSchema.safeParse('ko').success).toBe(false)
  })

  it.each([
    'extraTop',
    'meta.extra',
    'slots.dawn',
    'templates.doseX',
    'education.NEW',
    'units.EXTRA',
    'meals.SNACK',
    'departments.ER',
  ])('추가 키 %s를 거부한다', (path) => {
    const result = LanguageFileSchema.safeParse(set(validFile('ko'), path, 'x'))
    expect(result.success).toBe(false)
    expect(result.error?.issues.some((issue) => issue.code === 'unrecognized_keys')).toBe(true)
  })

  it.each([
    'meta.reviewed',
    'slots.noon',
    'templates.listSep',
    'education.NO_STOP',
    'units.ML',
    'meals.WITH_MEAL',
    'departments.CS',
  ])('%s가 빠지면 거부한다', (path) => {
    const result = LanguageFileSchema.safeParse(remove(validFile('ko'), path))
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain(path)
  })

  it('값 타입이 틀리면 거부한다(slots.noon 숫자, meta.reviewed 문자열, meta.lang 미지원)', () => {
    const cases = [
      withSection(validFile('zh'), 'slots', { noon: 3 }),
      withSection(validFile('zh'), 'meta', { reviewed: 'no' }),
      withSection(validFile('zh'), 'meta', { lang: 'ja' }),
      withSection(validFile('zh'), 'meta', { sources: [1] }),
    ]
    for (const file of cases) expect(LanguageFileSchema.safeParse(file).success).toBe(false)
  })

  it('fixed는 문자열을 담은 중첩 객체만 허용한다', () => {
    const numberLeaf = withFixed(validFile('ko'), { disclaimer: 3 })
    expect(LanguageFileSchema.safeParse(numberLeaf).success).toBe(false)
    const arrayLeaf = withFixed(validFile('ko'), { menu: ['x'] })
    expect(LanguageFileSchema.safeParse(arrayLeaf).success).toBe(false)
  })

  it('fixed의 키에 점이 있거나 빈 문자열이면 거부한다(모든 단계)', () => {
    const cases = [
      withFixed(validFile('ko'), { 'menu.help': 'x' }),
      withFixed(validFile('ko'), { '': 'x' }),
      withFixed(validFile('ko'), { help: { 'a.b': 'x' } }),
      withFixed(validFile('ko'), { help: { a: { 'b.c': 'x' } } }),
    ]
    for (const file of cases) expect(LanguageFileSchema.safeParse(file).success).toBe(false)
  })

  it('타입은 z.infer로 만든다', () => {
    expectTypeOf<LanguageFile>().toEqualTypeOf<z.infer<typeof LanguageFileSchema>>()
  })
})
