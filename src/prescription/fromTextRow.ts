// /api/parse-text 응답 행 → Medication 변환(계획 G12, spec §3.2).
// 응답 행의 값은 원문 글자 그대로라 여기서 숫자·낱말을 읽는다. 숫자를 보정하지 않는다(R4가 sourceText로 대조)
import { type Medication, MedicationSchema, type MedSource, PositiveIntSchema } from '../domain'
import { buildFreeText, isIrregularUsageText, matchRange } from './irregular'
import type { ParseTextRow } from './parseTextContract'
import { koreanUsageToSlots } from './timing'
import { unitCodeFromText } from './units'

// 숫자(소수 허용) 글자. 아래 패턴이 같이 쓴다
const NUM = String.raw`\d+(?:\.\d+)?`
const NUMBER = new RegExp(NUM, 'g')

// 단일 용량: 숫자 하나와 뒤 글자. 숫자 앞에 숫자·«.»·«/»·«⁄»·«-»가 있으면 받지 않는다
// («.5»·«-1»·분수 «1/2»·NFKC 뒤 «½»=«1⁄2»가 엉뚱한 용량이 되지 않도록)
const SINGLE_DOSE_PATTERN = new RegExp(String.raw`(?<![\d./⁄-])(${NUM})\s*(.*)$`)

// 단위 글자에 숫자·분수 기호가 있으면 용량을 믿지 않는다(«1정/일»)
const UNSAFE_UNIT_TEXT = /[\d/⁄]/

// 일수 칸: 숫자 뒤가 비었거나 «일»뿐일 때만 일수다(«2주»·«1개월»·«5일분»은 비움)
const DAYS_SUFFIX_PATTERN = /\d\s*(?:일\s*)?$/

// «1일 n회»
const PER_DAY_PATTERN = /(?<![\d.])1\s*일\s*(\d+)\s*회/

// QD·BID·TID·QID(대소문자 무시) → 하루 횟수
const ABBREVIATIONS: ReadonlyMap<string, number> = new Map([
  ['QD', 1],
  ['BID', 2],
  ['TID', 3],
  ['QID', 4],
])
const ABBREVIATION_PATTERN = new RegExp(
  String.raw`\b(?:${[...ABBREVIATIONS.keys()].join('|')})\b`,
  'i',
)

/** 공백뿐이거나 없으면 undefined */
function present(text: string | undefined): string | undefined {
  return text === undefined || text.trim() === '' ? undefined : text
}

/** NFKC로 맞춘 글자. 공백뿐이거나 없으면 undefined */
function normalized(text: string | undefined): string | undefined {
  return present(text)?.normalize('NFKC')
}

/** MedicationSchema의 frequency·days와 같은 규칙(안전한 1 이상 정수). 너무 큰 수는 비운다(M4) */
function positiveInt(value: number): number | undefined {
  return PositiveIntSchema.safeParse(value).success ? value : undefined
}

/** 숫자가 정확히 하나면 그 숫자 */
function singleNumber(text: string): number | undefined {
  const numbers = text.match(NUMBER) ?? []
  return numbers.length === 1 ? Number(numbers[0]) : undefined
}

/** 숫자가 정확히 하나이고 1 이상 정수면 그 숫자 */
function singlePositiveInt(text: string): number | undefined {
  const single = singleNumber(text)
  return single === undefined ? undefined : positiveInt(single)
}

interface DoseResult {
  readonly dose?: number
  readonly unitText?: string
  /** 범위 용량의 양 끝(범위일 때만) */
  readonly range?: { readonly low: number; readonly high: number }
}

/**
 * 범위가 아닌 용량 글자는 숫자가 정확히 하나이고, 앞에 숫자·«.»·«/»·«⁄»·«-»가 없고,
 * 뒤 글자에 숫자·«/»·«⁄»가 없을 때만 용량(0 초과)과 단위 글자로 쓴다. 그 밖은 둘 다 비운다
 */
function readSingleDose(doseText: string): DoseResult {
  if (singleNumber(doseText) === undefined) return {}
  const match = SINGLE_DOSE_PATTERN.exec(doseText)
  if (match === null) return {}
  const unitText = present(match[2])
  if (unitText !== undefined && UNSAFE_UNIT_TEXT.test(unitText)) return {}
  const value = Number(match[1])
  // 너무 긴 숫자는 Infinity가 되므로 비운다(M4)
  return Number.isFinite(value) && value > 0 ? { dose: value, unitText } : {}
}

/**
 * 용량 글자가 없으면 빈 결과, 범위면 양 끝과 범위 뒤 글자(dose는 비운다), 아니면 단일 용량 읽기.
 * 범위 판정과 읽기는 같은 매처(matchRange)를 쓴다(M3)
 */
function readDose(doseText: string | undefined): DoseResult {
  if (doseText === undefined) return {}
  const range = matchRange(doseText)
  if (range === undefined) return readSingleDose(doseText)
  return { unitText: present(range.rest), range: { low: range.low, high: range.high } }
}

/** 일수: 숫자가 하나뿐이고 1 이상 정수이며 뒤가 비었거나 «일»일 때만(H2) */
function readDays(daysText: string): number | undefined {
  return DAYS_SUFFIX_PATTERN.test(daysText) ? singlePositiveInt(daysText) : undefined
}

/**
 * 용법 원문이 없는 범위 용량 행의 freeText(spec §3.2 «1회 {low}~{high}{단위}»).
 * irregular.ts buildFreeText가 KR Core 모양만 받으므로 doseRange로 감싸 넘긴다(S3 인계)
 */
function rangeFreeText(dose: DoseResult, unitText: string | undefined): string | undefined {
  if (dose.range === undefined) return undefined
  return buildFreeText({
    doseAndRate: [
      {
        doseRange: {
          low: { value: dose.range.low, unit: unitText },
          high: { value: dose.range.high },
        },
      },
    ],
  })
}

/** «1일 n회» → n, QD~QID → 1~4, 숫자가 하나뿐이면 그 숫자. 그 밖은 비움(정수 1 이상만) */
function readFrequency(text: string): number | undefined {
  const perDay = PER_DAY_PATTERN.exec(text)
  if (perDay !== null) return positiveInt(Number(perDay[1]))
  const abbreviation = ABBREVIATION_PATTERN.exec(text)
  if (abbreviation !== null) return ABBREVIATIONS.get(abbreviation[0].toUpperCase())
  return singlePositiveInt(text)
}

/**
 * 응답 행 하나를 Medication으로 바꾼다.
 * - row: /api/parse-text 응답 행(바꾸지 않는다)
 * - source: 행이 나온 경로("pdf" 또는 "text")
 * - sourceText: 지운 뒤 전체 텍스트(모든 행에 같은 값, spec §3.1)
 * 자유 용법 판정은 칸별로 한다: 용량 칸은 범위(matchRange), 용법·횟수 칸은 isIrregularUsageText.
 * 용량·단위·횟수·일수·용법 글자는 NFKC로 맞춰 읽는다.
 * irregular 행은 slots []·slotsDefaulted false(G6), freeText = 정규화 전 용법 원문(G12).
 * 횟수 칸이 자유 용법(«주 3회»·«격일»)이면 frequency를 비우고, 용법 원문이 없을 때 횟수 원문을 freeText로 쓴다.
 * 그 밖에 용법 원문이 없는 범위 용량 행은 «1회 {low}~{high}{단위}»를 만든다(spec §3.2, 못 만들면 비움)
 * ingredientCode는 넣지 않는다. 결과가 MedicationSchema를 통과하지 못하면 예외를 던진다
 */
export function rowToMedication(
  row: ParseTextRow,
  source: MedSource,
  sourceText: string,
): Medication {
  // 전각 숫자·글자(«１정»·«１일３회»)를 읽도록 NFKC로 맞춘다. freeText는 정규화 전 원문을 쓴다
  const doseText = normalized(row.doseText)
  const usageOriginal = present(row.usageText)
  const usageText = usageOriginal?.normalize('NFKC')
  const frequencyOriginal = present(row.frequencyText)
  const frequencyText = frequencyOriginal?.normalize('NFKC')
  // 횟수 칸의 «주 3회»·«격일»도 자유 용법이다(H1). 그 숫자는 하루 횟수가 아니라 비운다
  const frequencyIrregular = frequencyText !== undefined && isIrregularUsageText(frequencyText)
  const doseResult = readDose(doseText)
  const irregular =
    doseResult.range !== undefined ||
    frequencyIrregular ||
    (usageText !== undefined && isIrregularUsageText(usageText))

  const unitText = normalized(row.unitText)?.trim() ?? doseResult.unitText
  const unitCode = unitText === undefined ? undefined : unitCodeFromText(unitText)
  const frequency =
    frequencyText === undefined || frequencyIrregular ? undefined : readFrequency(frequencyText)
  const daysText = normalized(row.daysText)
  const days = daysText === undefined ? undefined : readDays(daysText)
  const { dose } = doseResult

  const { slots, slotsDefaulted } = irregular
    ? { slots: [], slotsDefaulted: false }
    : koreanUsageToSlots(usageText ?? '', frequency)
  const freeText = irregular
    ? (usageOriginal ??
      (frequencyIrregular ? frequencyOriginal : rangeFreeText(doseResult, unitText)))
    : undefined

  const candidate = {
    productName: row.productName.trim(),
    ...(dose === undefined ? {} : { dose }),
    ...(unitCode === undefined ? {} : { unitCode }),
    ...(frequency === undefined ? {} : { frequency }),
    slots,
    ...(days === undefined ? {} : { days }),
    ...(freeText === undefined ? {} : { freeText }),
    irregular,
    slotsDefaulted,
    confirmed: false,
    manualFields: [],
    source,
    sourceText,
  }
  const parsed = MedicationSchema.safeParse(candidate)
  if (!parsed.success) throw new Error('응답 행을 약 표 행으로 바꾸지 못했습니다')
  return parsed.data
}
