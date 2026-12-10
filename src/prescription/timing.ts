// 복용 시점 변환: KR Core timing.repeat.when 값과 한국어 용법 글자 → 복용 칸.
// 규칙은 원본 스펙 §3.4 복용 시점 표와 계획 G1·G2·G3·G13을 따른다
import type { Slot, SlotName } from '../domain'

export interface SlotsResult {
  readonly slots: Slot[]
  /** 횟수별 기본 칸을 썼으면 true(검사 엔진 Y3). 항상 boolean이다(G3) */
  readonly slotsDefaulted: boolean
}

export interface WhenOptions {
  /** timing.repeat.timeOfDay 값이 하나라도 있는지 */
  readonly hasTimeOfDay?: boolean
}

const BEFORE_MEAL = 'BEFORE_MEAL'
const WITH_MEAL = 'WITH_MEAL'
const AFTER_MEAL = 'AFTER_MEAL'

const DEFAULT_SLOTS: ReadonlyMap<number, readonly SlotName[]> = new Map([
  [1, ['morning']],
  [2, ['morning', 'evening']],
  [3, ['morning', 'noon', 'evening']],
  [4, ['morning', 'noon', 'evening', 'bedtime']],
])

/** 특정 칸을 가리키는 when 값 */
const SPECIFIC_WHEN: ReadonlyMap<string, Slot> = new Map(
  Object.entries({
    MORN: { slot: 'morning' },
    ACM: { slot: 'morning', mealCode: BEFORE_MEAL },
    CM: { slot: 'morning', mealCode: WITH_MEAL },
    PCM: { slot: 'morning', mealCode: AFTER_MEAL },
    NOON: { slot: 'noon' },
    ACD: { slot: 'noon', mealCode: BEFORE_MEAL },
    CD: { slot: 'noon', mealCode: WITH_MEAL },
    PCD: { slot: 'noon', mealCode: AFTER_MEAL },
    EVE: { slot: 'evening' },
    ACV: { slot: 'evening', mealCode: BEFORE_MEAL },
    CV: { slot: 'evening', mealCode: WITH_MEAL },
    PCV: { slot: 'evening', mealCode: AFTER_MEAL },
    HS: { slot: 'bedtime' },
  } satisfies Record<string, Slot>),
)

/** 끼니를 정하지 않은 식사 조건 when 값 */
const GENERIC_MEAL_WHEN: ReadonlyMap<string, string> = new Map([
  ['AC', BEFORE_MEAL],
  ['C', WITH_MEAL],
  ['PC', AFTER_MEAL],
])

function makeSlot(slot: SlotName, mealCode: string | undefined): Slot {
  return mealCode === undefined ? { slot } : { slot, mealCode }
}

/** 하루 횟수별 기본 칸. 횟수가 1~4 정수가 아니면 빈 배열(G2) */
export function defaultSlots(frequency: number | undefined): Slot[] {
  return defaulted(frequency, undefined).slots
}

/** 기본 칸을 쓰는 결과. 기본 칸을 정할 수 없으면 빈 칸·false(G2) */
function defaulted(frequency: number | undefined, mealCode: string | undefined): SlotsResult {
  const names = frequency === undefined ? undefined : DEFAULT_SLOTS.get(frequency)
  const slots = (names ?? []).map((slot) => makeSlot(slot, mealCode))
  return { slots, slotsDefaulted: slots.length > 0 }
}

/** 식사 조건이 정확히 한 가지일 때만 그 값 */
function singleMeal(meals: readonly string[]): string | undefined {
  const distinct = [...new Set(meals)]
  return distinct.length === 1 ? distinct[0] : undefined
}

/** 모든 값이 표에 있으면 대응 값 목록, 하나라도 없으면 undefined */
function mapAll<T>(values: readonly string[], table: ReadonlyMap<string, T>): T[] | undefined {
  const mapped: T[] = []
  for (const v of values) {
    const hit = table.get(v)
    if (hit === undefined) return undefined
    mapped.push(hit)
  }
  return mapped
}

/**
 * KR Core timing.repeat.when 값 → 복용 칸(G1).
 * 값이 모두 특정 칸 값이면 값 순서대로 칸을 만들고(중복 유지), 그 밖은 횟수별 기본 칸을 쓴다.
 * timeOfDay가 있으면 특정 칸을 쓰지 않는다.
 * 기본 칸의 식사 조건은 when이 AC·C·PC만이고 한 가지일 때만 모든 칸에 넣는다(timeOfDay 유무와 무관)
 */
export function whenToSlots(
  when: readonly string[] | undefined,
  frequency: number | undefined,
  options: WhenOptions = {},
): SlotsResult {
  const values = when ?? []
  const hasTimeOfDay = options.hasTimeOfDay === true
  // 빈 when은 mapAll이 []를 돌려 "모두 특정 칸"으로 오인되므로 막는다
  const specific = !hasTimeOfDay && values.length > 0 ? mapAll(values, SPECIFIC_WHEN) : undefined
  if (specific !== undefined) {
    return { slots: specific.map((s) => ({ ...s })), slotsDefaulted: false }
  }
  // 빈 when이면 singleMeal([])이 undefined라 식사 조건이 없다
  return defaulted(frequency, singleMeal(mapAll(values, GENERIC_MEAL_WHEN) ?? []))
}

// 한국어 용법 낱말. 공백을 모두 지운 글자에서 찾는다(«취침 전»·«취침전» 모두 인식)
const TIME_WORDS: ReadonlyArray<readonly [string, SlotName]> = [
  ['아침', 'morning'],
  ['점심', 'noon'],
  ['저녁', 'evening'],
  ['취침전', 'bedtime'],
]

const MEAL_WORDS: ReadonlyArray<readonly [string, string]> = [
  ['식전', BEFORE_MEAL],
  ['식후', AFTER_MEAL],
  ['식사와함께', WITH_MEAL],
]

interface Found<T> {
  readonly index: number
  readonly value: T
}

function findAll<T>(text: string, words: ReadonlyArray<readonly [string, T]>): Found<T>[] {
  const found = words.flatMap(([word, value]) => {
    const hits: Found<T>[] = []
    for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length)) {
      hits.push({ index: i, value })
    }
    return hits
  })
  return found.sort((a, b) => a.index - b.index)
}

/**
 * 한국어 용법 글자 → 복용 칸(G13).
 * 시점 낱말을 나온 순서로 칸으로 만들고, 각 칸의 식사 조건은 그 시점 낱말부터 다음 시점 낱말 앞까지의
 * 첫 식사 낱말이다. 구간에 없으면 글 전체의 식사 조건이 한 가지일 때 그 값(bedtime 제외).
 * 시점 낱말이 없으면 횟수별 기본 칸(G1과 같은 식사 조건 규칙). «공복»·«자기 전»은 인식하지 않는다(S4)
 */
export function koreanUsageToSlots(text: string, frequency: number | undefined): SlotsResult {
  const compact = text.replace(/\s+/g, '')
  const times = findAll(compact, TIME_WORDS)
  const meals = findAll(compact, MEAL_WORDS)
  const overall = singleMeal(meals.map((m) => m.value))
  if (times.length === 0) return defaulted(frequency, overall)

  const slots = times.map((time, i) => {
    const end = times[i + 1]?.index ?? compact.length
    const own = meals.find((m) => m.index >= time.index && m.index < end)?.value
    const fallback = time.value === 'bedtime' ? undefined : overall
    return makeSlot(time.value, own ?? fallback)
  })
  return { slots, slotsDefaulted: false }
}
