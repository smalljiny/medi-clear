import { describe, expect, it } from 'vitest'
import { type Slot, SlotSchema } from '../domain'
import { loadPhrases } from '../phrases'
import { defaultSlots, koreanUsageToSlots, type SlotsResult, whenToSlots } from './timing'

const M = (slot: Slot['slot'], mealCode?: string): Slot =>
  mealCode === undefined ? { slot } : { slot, mealCode }

describe('defaultSlots', () => {
  it.each([
    [1, ['morning']],
    [2, ['morning', 'evening']],
    [3, ['morning', 'noon', 'evening']],
    [4, ['morning', 'noon', 'evening', 'bedtime']],
  ] as const)('횟수 %i → %j', (frequency, names) => {
    expect(defaultSlots(frequency)).toEqual(names.map((n) => ({ slot: n })))
  })

  it.each([undefined, 0, 5, 1.5, -1, Number.NaN])('횟수 %s → 기본 칸 없음', (frequency) => {
    expect(defaultSlots(frequency)).toEqual([])
  })
})

// 원본 스펙 §3.4 복용 시점 표 6행
describe('whenToSlots — 특정 칸 값', () => {
  it.each([
    ['MORN', M('morning')],
    ['ACM', M('morning', 'BEFORE_MEAL')],
    ['CM', M('morning', 'WITH_MEAL')],
    ['PCM', M('morning', 'AFTER_MEAL')],
    ['NOON', M('noon')],
    ['ACD', M('noon', 'BEFORE_MEAL')],
    ['CD', M('noon', 'WITH_MEAL')],
    ['PCD', M('noon', 'AFTER_MEAL')],
    ['EVE', M('evening')],
    ['ACV', M('evening', 'BEFORE_MEAL')],
    ['CV', M('evening', 'WITH_MEAL')],
    ['PCV', M('evening', 'AFTER_MEAL')],
    ['HS', M('bedtime')],
  ] as const)('%s → %j', (when, slot) => {
    expect(whenToSlots([when], 1)).toEqual({ slots: [slot], slotsDefaulted: false })
  })

  it('ACM+PCV → 아침 식전·저녁 식후, false', () => {
    expect(whenToSlots(['ACM', 'PCV'], 2)).toEqual({
      slots: [M('morning', 'BEFORE_MEAL'), M('evening', 'AFTER_MEAL')],
      slotsDefaulted: false,
    })
  })

  it('MORN+MORN → 중복 칸을 그대로 둔다', () => {
    expect(whenToSlots(['MORN', 'MORN'], 2)).toEqual({
      slots: [M('morning'), M('morning')],
      slotsDefaulted: false,
    })
  })

  it('특정 칸 값만이면 횟수가 없어도 칸을 만든다', () => {
    expect(whenToSlots(['HS'], undefined)).toEqual({ slots: [M('bedtime')], slotsDefaulted: false })
  })
})

describe('whenToSlots — 끼니 미지정 AC·C·PC', () => {
  it.each([
    ['AC', 'BEFORE_MEAL'],
    ['C', 'WITH_MEAL'],
    ['PC', 'AFTER_MEAL'],
  ] as const)('%s → 기본 칸 모두에 %s', (when, meal) => {
    for (const frequency of [1, 2, 3, 4]) {
      const expected = defaultSlots(frequency).map((s) => M(s.slot, meal))
      expect(whenToSlots([when], frequency)).toEqual({ slots: expected, slotsDefaulted: true })
    }
  })

  it('PC 4회 → bedtime 칸에도 식후', () => {
    expect(whenToSlots(['PC'], 4).slots).toEqual([
      M('morning', 'AFTER_MEAL'),
      M('noon', 'AFTER_MEAL'),
      M('evening', 'AFTER_MEAL'),
      M('bedtime', 'AFTER_MEAL'),
    ])
  })

  it('PC+PC → 식사 조건 한 가지라 넣는다', () => {
    expect(whenToSlots(['PC', 'PC'], 2)).toEqual({
      slots: [M('morning', 'AFTER_MEAL'), M('evening', 'AFTER_MEAL')],
      slotsDefaulted: true,
    })
  })

  it('AC+PC → 식사 조건이 둘이라 넣지 않는다', () => {
    expect(whenToSlots(['AC', 'PC'], 2)).toEqual({
      slots: [M('morning'), M('evening')],
      slotsDefaulted: true,
    })
  })

  it('MORN+PC → 기본 칸, 섞였으므로 식사 조건 없음(G1)', () => {
    expect(whenToSlots(['MORN', 'PC'], 3)).toEqual({
      slots: [M('morning'), M('noon'), M('evening')],
      slotsDefaulted: true,
    })
  })

  it('PC + timeOfDay → 기본 칸, 끼니 미지정 값만이므로 식후 유지(G1)', () => {
    expect(whenToSlots(['PC'], 2, { hasTimeOfDay: true })).toEqual({
      slots: [M('morning', 'AFTER_MEAL'), M('evening', 'AFTER_MEAL')],
      slotsDefaulted: true,
    })
  })

  it('ACM + timeOfDay → 특정 칸을 쓰지 않고 기본 칸, 식사 조건 없음(G1)', () => {
    expect(whenToSlots(['ACM'], 2, { hasTimeOfDay: true })).toEqual({
      slots: [M('morning'), M('evening')],
      slotsDefaulted: true,
    })
  })
})

describe('whenToSlots — 그 밖', () => {
  it.each([['WAKE'], ['NIGHT'], ['PHS'], ['XYZ']])('%s → 기본 칸, 식사 조건 없음, true', (when) => {
    expect(whenToSlots([when], 3)).toEqual({
      slots: [M('morning'), M('noon'), M('evening')],
      slotsDefaulted: true,
    })
  })

  it('특정 칸 값 + 알 수 없는 값 → 기본 칸', () => {
    expect(whenToSlots(['ACM', 'WAKE'], 2)).toEqual({
      slots: [M('morning'), M('evening')],
      slotsDefaulted: true,
    })
  })

  it('timeOfDay 있음 → 특정 칸 값이어도 기본 칸', () => {
    expect(whenToSlots(['ACM'], 1, { hasTimeOfDay: true })).toEqual({
      slots: [M('morning')],
      slotsDefaulted: true,
    })
  })

  it.each([
    ['undefined', undefined],
    ['빈 배열', []],
  ] as const)('when %s → 기본 칸, true', (_label, when) => {
    expect(whenToSlots(when, 2)).toEqual({
      slots: [M('morning'), M('evening')],
      slotsDefaulted: true,
    })
  })

  it.each([undefined, 0, 5])('기본 칸이 필요한데 횟수 %s → 빈 칸, false (G2)', (frequency) => {
    expect(whenToSlots(['PC'], frequency)).toEqual({ slots: [], slotsDefaulted: false })
    expect(whenToSlots(undefined, frequency)).toEqual({ slots: [], slotsDefaulted: false })
  })
})

describe('koreanUsageToSlots', () => {
  it.each<readonly [string, number | undefined, SlotsResult]>([
    [
      '아침 저녁 식후',
      2,
      { slots: [M('morning', 'AFTER_MEAL'), M('evening', 'AFTER_MEAL')], slotsDefaulted: false },
    ],
    [
      '아침 식전, 저녁 식후',
      2,
      { slots: [M('morning', 'BEFORE_MEAL'), M('evening', 'AFTER_MEAL')], slotsDefaulted: false },
    ],
    ['취침 전', 1, { slots: [M('bedtime')], slotsDefaulted: false }],
    ['취침전', 1, { slots: [M('bedtime')], slotsDefaulted: false }],
    [
      '아침 점심 저녁 식후, 취침 전',
      4,
      {
        slots: [
          M('morning', 'AFTER_MEAL'),
          M('noon', 'AFTER_MEAL'),
          M('evening', 'AFTER_MEAL'),
          M('bedtime'),
        ],
        slotsDefaulted: false,
      },
    ],
    [
      '매 식후',
      3,
      {
        slots: [M('morning', 'AFTER_MEAL'), M('noon', 'AFTER_MEAL'), M('evening', 'AFTER_MEAL')],
        slotsDefaulted: true,
      },
    ],
    ['아침 식사와 함께', 1, { slots: [M('morning', 'WITH_MEAL')], slotsDefaulted: false }],
    [
      '식사와 함께',
      2,
      { slots: [M('morning', 'WITH_MEAL'), M('evening', 'WITH_MEAL')], slotsDefaulted: true },
    ],
    ['1일 2회', 2, { slots: [M('morning'), M('evening')], slotsDefaulted: true }],
    ['', 1, { slots: [M('morning')], slotsDefaulted: true }],
    ['식전 식후', 2, { slots: [M('morning'), M('evening')], slotsDefaulted: true }],
    ['아침 공복', 1, { slots: [M('morning')], slotsDefaulted: false }],
    ['자기 전', 1, { slots: [M('morning')], slotsDefaulted: true }],
    [
      '아침 식전, 저녁',
      2,
      { slots: [M('morning', 'BEFORE_MEAL'), M('evening', 'BEFORE_MEAL')], slotsDefaulted: false },
    ],
    [
      '아침 식전 저녁 식후 점심',
      3,
      {
        slots: [M('morning', 'BEFORE_MEAL'), M('evening', 'AFTER_MEAL'), M('noon')],
        slotsDefaulted: false,
      },
    ],
    ['아침', undefined, { slots: [M('morning')], slotsDefaulted: false }],
    ['매 식후', undefined, { slots: [], slotsDefaulted: false }],
    ['매 식후', 5, { slots: [], slotsDefaulted: false }],
  ])('«%s» 횟수 %s', (text, frequency, expected) => {
    expect(koreanUsageToSlots(text, frequency)).toEqual(expected)
  })
})

describe('출력 칸과 언어 파일·도메인 스키마', () => {
  const results: SlotsResult[] = [
    ...[
      'MORN',
      'ACM',
      'CM',
      'PCM',
      'NOON',
      'ACD',
      'CD',
      'PCD',
      'EVE',
      'ACV',
      'CV',
      'PCV',
      'HS',
    ].map((w) => whenToSlots([w], 1)),
    ...['AC', 'C', 'PC'].map((w) => whenToSlots([w], 4)),
    koreanUsageToSlots('아침 식전, 점심 식사와 함께, 저녁 식후, 취침 전', 4),
    koreanUsageToSlots('매 식후', 4),
  ]
  const slots = results.flatMap((r) => r.slots)

  it('모든 식사 코드가 ko 언어 파일 meals 키에 있다', () => {
    const loaded = loadPhrases()
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    const keys = Object.keys(loaded.data.languages.ko.meals)
    const meals = slots.flatMap((s) => (s.mealCode === undefined ? [] : [s.mealCode]))
    expect(new Set(meals)).toEqual(new Set(['BEFORE_MEAL', 'WITH_MEAL', 'AFTER_MEAL']))
    for (const meal of meals) expect(keys).toContain(meal)
  })

  it('모든 칸이 도메인 SlotSchema를 통과하고 식사 조건이 없으면 키가 없다', () => {
    for (const slot of slots) {
      expect(SlotSchema.safeParse(slot).success).toBe(true)
      if (slot.mealCode === undefined) expect(Object.hasOwn(slot, 'mealCode')).toBe(false)
    }
  })

  it('slotsDefaulted는 항상 boolean이다', () => {
    for (const r of results) expect(typeof r.slotsDefaulted).toBe('boolean')
  })
})

describe('불변성', () => {
  it('동결한 입력으로 불러도 예외가 없고 입력이 그대로다', () => {
    const when = Object.freeze(['ACM', 'PCV'])
    const options = Object.freeze({ hasTimeOfDay: false })
    expect(() => whenToSlots(when, 2, options)).not.toThrow()
    expect(when).toEqual(['ACM', 'PCV'])
    expect(options).toEqual({ hasTimeOfDay: false })

    const defaulted = Object.freeze(['PC'])
    expect(() => whenToSlots(defaulted, 3)).not.toThrow()
    expect(defaulted).toEqual(['PC'])

    expect(() => koreanUsageToSlots('아침 식후', 1)).not.toThrow()
    expect(() => defaultSlots(4)).not.toThrow()
  })

  it('반환된 기본 칸을 고쳐도 다음 호출 결과가 바뀌지 않는다', () => {
    const first = defaultSlots(2)
    first.push({ slot: 'noon' })
    expect(defaultSlots(2)).toEqual([M('morning'), M('evening')])
  })
})
