// 복용 문장 틀 채우기(FR-06, 스펙 §3.4).
// 스펙 유니온(ok·missing·irregular)만 돌려주고 예외를 던지지 않는다(R6).
// 데이터 오류의 단일 보고 경로는 loadPhrases이므로, 검증을 통과한 언어 파일만 채운다.
import type { Medication } from '../domain/medication'
import { formatDecimal } from './formatNumber'
import { loadedParts } from './load'
import { type Lang5, type LanguageFile, SLOT_KEYS } from './schema'

// 스펙 §3.4의 빠진 이름과 보고 순서
const MISSING_ORDER = ['dose', 'unitCode', 'frequency', 'slots', 'days'] as const

export type MissingField = (typeof MISSING_ORDER)[number]

export type FillDoseResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: 'missing'; readonly missing: readonly MissingField[] }
  | { readonly ok: false; readonly reason: 'irregular' }

interface SlotWords {
  readonly slot: string
  /** 틀 고르기 기준(번역 문자열이 같아도 코드로 구분한다) */
  readonly mealCode?: string
  readonly meal?: string
}

type Lookup = Readonly<Record<string, string>>

// 프로토타입 키(`toString` 등)를 값으로 잡지 않는 조회
const own = (table: Lookup, key: string): string | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined

// 칸을 시점 순서대로 정렬해 언어 파일 단어로 바꾼다. 사전에 없는 시점·식사 코드가 있으면 undefined(R5).
// 시점 이름 조회는 계약 위반 입력(스키마 밖 칸 이름)에 대한 방어다
function slotWords(file: LanguageFile, slots: Medication['slots']): SlotWords[] | undefined {
  const sorted = [...slots].sort((a, b) => SLOT_KEYS.indexOf(a.slot) - SLOT_KEYS.indexOf(b.slot))
  const words = sorted.map(({ slot, mealCode }): SlotWords | undefined => {
    const slotWord = own(file.slots, slot)
    if (slotWord === undefined) return undefined
    if (mealCode === undefined) return { slot: slotWord }
    const mealWord = own(file.meals, mealCode)
    return mealWord === undefined ? undefined : { slot: slotWord, mealCode, meal: mealWord }
  })
  return words.length > 0 && words.every((w): w is SlotWords => w !== undefined) ? words : undefined
}

// `{name}` 자리를 값으로 바꾼다. 값 안의 `{`는 다시 해석하지 않는다
// 이름 규칙은 검증기(consistency.ts VALID_PLACEHOLDER)와 같다
const PLACEHOLDER = /\{([a-z][A-Za-z0-9]*)\}/g

const fill = (template: string, values: Lookup): string =>
  template.replace(PLACEHOLDER, (whole, name: string) => own(values, name) ?? whole)

// 틀 고르기(mealCode 집합 기준): 식사 조건 없음 → doseNoMeal, 모두 같음 → dose, 그 밖 → doseSlotMeals
function chooseTemplate(file: LanguageFile, words: readonly SlotWords[], base: Lookup): string {
  const { templates } = file
  const mealCodes = new Set(words.map((w) => w.mealCode))
  if (mealCodes.size === 1) {
    const meal = words[0]?.meal
    const slots = words.map((w) => w.slot).join(templates.listSep)
    return meal === undefined
      ? fill(templates.doseNoMeal, { ...base, slots })
      : fill(templates.dose, { ...base, slots, meal })
  }
  const slotMeals = words
    .map((w) =>
      w.meal === undefined ? w.slot : fill(templates.slotMeal, { slot: w.slot, meal: w.meal }),
    )
    .join(templates.listSep)
  return fill(templates.doseSlotMeals, { ...base, slotMeals })
}

/** 검증을 통과한 언어 파일 하나로 복용 문장을 만든다(순수 함수) */
export function fillDoseWith(file: LanguageFile, med: Medication): FillDoseResult {
  if (med.irregular) return { ok: false, reason: 'irregular' }
  const { dose, unitCode, frequency, days } = med
  const unit = unitCode === undefined ? undefined : own(file.units, unitCode)
  const words = slotWords(file, med.slots)
  // 타입 좁히기는 필드별 조건으로 하고, 빠진 이름 목록은 MISSING_ORDER 한 곳에서 만든다
  if (
    dose === undefined ||
    unit === undefined ||
    frequency === undefined ||
    words === undefined ||
    days === undefined
  ) {
    const present = { dose, unitCode: unit, frequency, slots: words, days } satisfies Record<
      MissingField,
      unknown
    >
    const missing = MISSING_ORDER.filter((field) => present[field] === undefined)
    return { ok: false, reason: 'missing', missing }
  }
  const base = {
    dose: formatDecimal(dose),
    unit,
    freq: formatDecimal(frequency),
    days: formatDecimal(days),
  }
  return { ok: true, text: chooseTemplate(file, words, base) }
}

/**
 * 공개 채우기 함수. 순서: irregular → 그 언어가 검증에서 빠졌으면 missing: [] → fillDoseWith.
 * 언어가 빠진 경우는 loadPhrases()가 이미 오류를 보고한 상태의 방어 동작이다(R6).
 */
export function fillDose(lang: Lang5, med: Medication): FillDoseResult {
  if (med.irregular) return { ok: false, reason: 'irregular' }
  const { languages } = loadedParts()
  const file = Object.hasOwn(languages, lang) ? languages[lang] : undefined
  if (file === undefined) return { ok: false, reason: 'missing', missing: [] }
  return fillDoseWith(file, med)
}
