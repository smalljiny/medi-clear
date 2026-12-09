// 언어 파일 계약 상수와 그 계약으로 정의한 Zod 스키마.
// 판정 기준은 다른 언어 파일이 아니라 여기 선언된 계약이다(R15).
import { z } from 'zod'

export const LANG5 = ['ko', 'en', 'zh', 'vi', 'th'] as const
export const Lang5Schema = z.enum(LANG5)
export type Lang5 = z.infer<typeof Lang5Schema>

/** FR-02 교육 코드 15개(순서 고정) */
export const EDUCATION_CODES = [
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
] as const

/** `fixed` 아래 점 경로 키 목록(R1, Story 10 T10.2와 같음) */
export const FIXED_KEYS = [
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
  'menu.review',
  'menu.question',
  'menu.callIf',
  'menu.nextVisitMeds',
  'menu.emergency',
  'menu.help',
  'patient.errorReissue',
  'patient.offline',
  'patient.toKorean',
  'patient.addCalendar',
  'patient.calendarTitle',
] as const

export const UNIT_CODES = ['TAB', 'CAP', 'PACK', 'ML'] as const
export const MEAL_CODES = ['BEFORE_MEAL', 'WITH_MEAL', 'AFTER_MEAL', 'EMPTY_STOMACH'] as const
export const DEPARTMENT_CODES = ['IM', 'GS', 'OS', 'OG', 'PED', 'NS', 'URO', 'CS'] as const
export const SLOT_KEYS = ['morning', 'noon', 'evening', 'bedtime'] as const
/** 틀 이름(순서 고정). EXPECTED_PLACEHOLDERS와 TemplatesSchema의 키 기준 */
export const TEMPLATE_KEYS = ['dose', 'doseSlotMeals', 'doseNoMeal', 'slotMeal', 'listSep'] as const
export type TemplateKey = (typeof TEMPLATE_KEYS)[number]
/** 틀 이름 → 기대 자리 표시자 이름 목록 */
export type PlaceholderContract = Readonly<Record<TemplateKey, readonly string[]>>

/** 틀마다 들어 있어야 하는 자리 표시자 집합(R3). 틀 이름이 빠지거나 남으면 타입 오류 */
export const EXPECTED_PLACEHOLDERS = {
  dose: ['dose', 'unit', 'freq', 'slots', 'meal', 'days'],
  doseSlotMeals: ['dose', 'unit', 'freq', 'slotMeals', 'days'],
  doseNoMeal: ['dose', 'unit', 'freq', 'slots', 'days'],
  slotMeal: ['slot', 'meal'],
  listSep: [],
} as const satisfies PlaceholderContract

/** 점 경로의 한 단계로 쓸 수 있는 키(점 없음, 빈 문자열 아님) */
export const DOTLESS_KEY = /^[^.]+$/

// 선언된 키 목록의 정확한 레코드(빠진 키·추가 키 모두 거부)
const codeRecord = <const T extends readonly [string, ...string[]]>(codes: T) =>
  z.record(z.enum(codes), z.string())

// `fixed`는 문자열을 담은 중첩 레코드(최대 3단계, 예: help.1345.name).
// 키 집합 대조는 consistency.ts의 compareToContract가 FIXED_KEYS로 한다.
// 키에 점이 있거나 빈 문자열이면 점 경로가 모호해지므로 거부한다
const FixedKeySchema = z.string().regex(DOTLESS_KEY)
const FixedLeafSchema = z.string()
const FixedSchema = z.record(
  FixedKeySchema,
  z.union([
    FixedLeafSchema,
    z.record(FixedKeySchema, z.union([FixedLeafSchema, z.record(FixedKeySchema, FixedLeafSchema)])),
  ]),
)

const MetaSchema = z
  .object({
    lang: Lang5Schema,
    reviewed: z.boolean(),
    sources: z.array(z.string()),
  })
  .strict()

export const LanguageFileSchema = z
  .object({
    meta: MetaSchema,
    fixed: FixedSchema,
    education: codeRecord(EDUCATION_CODES),
    units: codeRecord(UNIT_CODES),
    slots: codeRecord(SLOT_KEYS),
    meals: codeRecord(MEAL_CODES),
    departments: codeRecord(DEPARTMENT_CODES),
    templates: codeRecord(TEMPLATE_KEYS),
  })
  .strict()

export type LanguageFile = z.infer<typeof LanguageFileSchema>

/** `meta` 키(순서 고정, 스키마에서 파생) */
export const META_KEYS = MetaSchema.keyof().options
/** 최상위 키(순서 고정, 스키마에서 파생) */
export const TOP_LEVEL_KEYS = LanguageFileSchema.keyof().options

/** 선언된 키 집합을 가진 영역 → 키 목록(fixed는 FIXED_KEYS 점 경로로 따로 대조) */
export const SECTION_KEYS: Readonly<Record<string, readonly string[]>> = {
  meta: META_KEYS,
  education: EDUCATION_CODES,
  units: UNIT_CODES,
  slots: SLOT_KEYS,
  meals: MEAL_CODES,
  departments: DEPARTMENT_CODES,
  templates: TEMPLATE_KEYS,
}
