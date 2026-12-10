import { describe, expect, it } from 'vitest'
import enJson from '../data/i18n/en.json'
import koJson from '../data/i18n/ko.json'
import thJson from '../data/i18n/th.json'
import viJson from '../data/i18n/vi.json'
import zhJson from '../data/i18n/zh.json'
import { type Medication, MedicationSchema } from '../domain/medication'
import { checkLanguageFiles } from './consistency'
import { fillDoseWith } from './fillDose'
import { LANG5, type Lang5, type LanguageFile } from './schema'
import { set } from './testFixtures'

// checkLanguageFiles를 통과한 파일만 fillDoseWith에 넣는다
function checked(raw: Record<Lang5, unknown>): Record<Lang5, LanguageFile> {
  const result = checkLanguageFiles(raw)
  expect(result.errors).toEqual([])
  const { ko, en, zh, vi, th } = result.valid
  if (!ko || !en || !zh || !vi || !th) throw new Error('검증 통과 파일 없음')
  return { ko, en, zh, vi, th }
}

const RAW: Record<Lang5, unknown> = { ko: koJson, en: enJson, zh: zhJson, vi: viJson, th: thJson }
const real = checked(RAW)
const en = real.en

function med(patch: Partial<Medication> = {}): Medication {
  return MedicationSchema.parse({
    productName: '테스트정',
    dose: 2,
    unitCode: 'TAB',
    frequency: 3,
    slots: [
      { slot: 'morning', mealCode: 'AFTER_MEAL' },
      { slot: 'noon', mealCode: 'AFTER_MEAL' },
      { slot: 'evening', mealCode: 'AFTER_MEAL' },
    ],
    days: 5,
    irregular: false,
    confirmed: false,
    manualFields: [],
    source: 'text',
    ...patch,
  })
}

// 스키마 검증 없이 필드를 지운 약(누락 테스트용)
function without(...keys: (keyof Medication)[]): Medication {
  const base: Record<string, unknown> = { ...med() }
  for (const key of keys) delete base[key]
  return base as Medication
}

const okText = (result: ReturnType<typeof fillDoseWith>): string => {
  expect(result.ok).toBe(true)
  return result.ok ? result.text : ''
}

describe('fillDoseWith — 틀 고르기', () => {
  it('모든 칸이 같은 mealCode → dose 틀(en 기대 문장)', () => {
    const { units, slots, meals } = en
    expect(okText(fillDoseWith(en, med()))).toBe(
      `Take 2 ${units.TAB} 3 times a day (${slots.morning}, ${slots.noon}, ${slots.evening}, ${meals.AFTER_MEAL}) for 5 days.`,
    )
  })

  it('모든 칸에 mealCode 없음 → doseNoMeal 틀', () => {
    const m = med({ frequency: 2, slots: [{ slot: 'morning' }, { slot: 'bedtime' }] })
    expect(okText(fillDoseWith(en, m))).toBe(
      `Take 2 ${en.units.TAB} 2 times a day (${en.slots.morning}, ${en.slots.bedtime}) for 5 days.`,
    )
  })

  it('칸마다 mealCode가 다름 → doseSlotMeals 틀', () => {
    const m = med({
      frequency: 2,
      slots: [
        { slot: 'morning', mealCode: 'BEFORE_MEAL' },
        { slot: 'evening', mealCode: 'AFTER_MEAL' },
      ],
    })
    expect(okText(fillDoseWith(en, m))).toBe(
      `Take 2 ${en.units.TAB} 2 times a day (${en.slots.morning} ${en.meals.BEFORE_MEAL}, ${en.slots.evening} ${en.meals.AFTER_MEAL}) for 5 days.`,
    )
  })

  it('서로 다른 mealCode의 번역이 같아도 코드 기준으로 doseSlotMeals 틀을 고른다', () => {
    const meals = { ...en.meals, BEFORE_MEAL: 'with food', AFTER_MEAL: 'with food' }
    const fileWithSame = checked({ ...RAW, en: { ...enJson, meals } }).en
    const m = med({
      frequency: 2,
      slots: [
        { slot: 'morning', mealCode: 'BEFORE_MEAL' },
        { slot: 'evening', mealCode: 'AFTER_MEAL' },
      ],
    })
    expect(okText(fillDoseWith(fileWithSame, m))).toBe(
      `Take 2 ${en.units.TAB} 2 times a day (${en.slots.morning} with food, ${en.slots.evening} with food) for 5 days.`,
    )
  })

  it('일부 칸만 mealCode → doseSlotMeals, 식사 조건 없는 칸은 칸 이름만', () => {
    const m = med({
      frequency: 2,
      slots: [{ slot: 'morning', mealCode: 'AFTER_MEAL' }, { slot: 'bedtime' }],
    })
    expect(okText(fillDoseWith(en, m))).toBe(
      `Take 2 ${en.units.TAB} 2 times a day (${en.slots.morning} ${en.meals.AFTER_MEAL}, ${en.slots.bedtime}) for 5 days.`,
    )
  })

  it('slotMeal·listSep은 언어 파일 값으로 잇는다(zh)', () => {
    const m = med({
      frequency: 2,
      slots: [{ slot: 'morning', mealCode: 'BEFORE_MEAL' }, { slot: 'evening' }],
    })
    const zh = real.zh
    const expectedSlotMeals = `${zh.slots.morning}${zh.meals.BEFORE_MEAL}${zh.templates.listSep}${zh.slots.evening}`
    expect(okText(fillDoseWith(zh, m))).toContain(expectedSlotMeals)
  })

  it('칸 순서는 배열 순서와 무관하게 morning → noon → evening → bedtime', () => {
    const m = med({
      frequency: 4,
      slots: [{ slot: 'bedtime' }, { slot: 'evening' }, { slot: 'morning' }, { slot: 'noon' }],
    })
    const s = en.slots
    expect(okText(fillDoseWith(en, m))).toContain(
      `(${s.morning}, ${s.noon}, ${s.evening}, ${s.bedtime})`,
    )
  })
})

// 숫자 자리만 표시해 둔 틀(계약의 자리 표시자 집합은 그대로)
const markedTemplates = {
  dose: '<{dose}> {unit} <{freq}> {slots} {meal} <{days}>',
  doseSlotMeals: '<{dose}> {unit} <{freq}> {slotMeals} <{days}>',
  doseNoMeal: '<{dose}> {unit} <{freq}> {slots} <{days}>',
}

// 숫자 자리를 <>로 감싼 틀로 바꾼 5개 언어 파일(한 번만 만들고 검증한다)
const marked = checked(
  Object.fromEntries(
    LANG5.map((l) => [
      l,
      Object.entries(markedTemplates).reduce<Record<string, unknown>>(
        (acc, [key, value]) => set(acc, `templates.${key}`, value),
        RAW[l] as Record<string, unknown>,
      ),
    ]),
  ) as Record<Lang5, unknown>,
)

const numberSlots = (text: string) => [...text.matchAll(/<([^<>]*)>/g)].map((m) => m[1])

describe('fillDoseWith — 숫자 자리(R17)', () => {
  it.each(LANG5)('%s: dose 1e-7 → 0.0000001, 지수 표기 없음', (lang) => {
    const text = okText(fillDoseWith(real[lang], med({ dose: 1e-7 })))
    expect(text).toContain('0.0000001')
    expect(text).not.toContain('1e-7')
    expect(text).not.toContain('e-')
  })

  it.each(LANG5)('%s: dose 1e21 → 1000000000000000000000', (lang) => {
    const text = okText(fillDoseWith(real[lang], med({ dose: 1e21 })))
    expect(text).toContain('1000000000000000000000')
    expect(text).not.toContain('e+')
  })

  it('dose 0.5 → 0.5', () => {
    expect(okText(fillDoseWith(en, med({ dose: 0.5 })))).toContain('Take 0.5 ')
  })

  it.each(LANG5)('%s: 숫자 자리 값은 모두 ASCII 십진 표기다', (lang) => {
    const file = marked[lang]
    for (const dose of [1e-7, 1e21, 0.5, 1234567, 2]) {
      const text = okText(fillDoseWith(file, med({ dose, frequency: 1234, days: 1000 })))
      const values = numberSlots(text)
      expect(values).toHaveLength(3)
      for (const value of values) {
        expect(value).toMatch(/^\d+(\.\d+)?$/)
        expect(value).not.toMatch(/[๐-๙一二三四五六七八九十,]/)
      }
      expect(values.slice(1)).toEqual(['1234', '1000'])
    }
  })
})

describe('fillDoseWith — missing', () => {
  it.each([
    ['dose', without('dose')],
    ['unitCode', without('unitCode')],
    ['frequency', without('frequency')],
    ['days', without('days')],
    ['slots', med({ slots: [] })],
  ] as const)('%s가 없으면 missing에 그 이름', (name, m) => {
    expect(fillDoseWith(en, m)).toEqual({ ok: false, reason: 'missing', missing: [name] })
  })

  it('여러 필드가 동시에 빠지면 모두 보고한다', () => {
    const m = { ...without('dose', 'unitCode', 'frequency', 'days'), slots: [] }
    expect(fillDoseWith(en, m)).toEqual({
      ok: false,
      reason: 'missing',
      missing: ['dose', 'unitCode', 'frequency', 'slots', 'days'],
    })
  })

  it('사전에 없는 unitCode → unitCode(R5)', () => {
    expect(fillDoseWith(en, med({ unitCode: 'BOTTLE' }))).toEqual({
      ok: false,
      reason: 'missing',
      missing: ['unitCode'],
    })
    expect(fillDoseWith(en, med({ unitCode: 'toString' }))).toEqual({
      ok: false,
      reason: 'missing',
      missing: ['unitCode'],
    })
  })

  it('사전에 없는 mealCode → slots(R5)', () => {
    const m = med({ slots: [{ slot: 'morning', mealCode: 'AT_NIGHT' }] })
    expect(fillDoseWith(en, m)).toEqual({ ok: false, reason: 'missing', missing: ['slots'] })
    const proto = med({ slots: [{ slot: 'morning', mealCode: '__proto__' }] })
    expect(fillDoseWith(en, proto)).toEqual({ ok: false, reason: 'missing', missing: ['slots'] })
  })

  it('사전에 없는 slot 이름(계약 위반 입력) → slots', () => {
    const m = { ...med(), slots: [{ slot: 'midnight' }] } as unknown as Medication
    expect(fillDoseWith(en, m)).toEqual({ ok: false, reason: 'missing', missing: ['slots'] })
  })
})

describe('fillDoseWith — irregular', () => {
  it('irregular: true → reason irregular', () => {
    expect(fillDoseWith(en, med({ irregular: true }))).toEqual({ ok: false, reason: 'irregular' })
  })

  it('다른 필드가 빠져 있어도 irregular가 먼저다', () => {
    const m = { ...without('dose', 'days'), slots: [], irregular: true }
    expect(fillDoseWith(en, m)).toEqual({ ok: false, reason: 'irregular' })
  })
})
