// /api/parse-text 응답 행 → Medication 변환(계획 G12, spec §3.2).
// 응답 행의 값은 원문 글자 그대로라 여기서 숫자·낱말을 읽는다. 숫자를 보정하지 않는다(R4가 sourceText로 대조)
import { type Medication, MedicationSchema, type MedSource } from '../domain'
import { buildFreeText, isIrregularUsageText, isRangeDoseText } from './irregular'
import type { ParseTextRow } from './parseTextContract'
import { koreanUsageToSlots } from './timing'
import { unitCodeFromText } from './units'

// 숫자(소수 허용) 글자. 아래 패턴이 같이 쓴다
const NUM = String.raw`\d+(?:\.\d+)?`
const NUMBER = new RegExp(NUM, 'g')

// 단일 용량: 숫자 하나와 뒤 글자. 숫자 앞에 숫자·«.»·«/»·«⁄»·«-»가 있으면 받지 않는다
// («.5»·«-1»·분수 «1/2»·NFKC 뒤 «½»=«1⁄2»가 엉뚱한 용량이 되지 않도록)
const SINGLE_DOSE_PATTERN = new RegExp(String.raw`(?<![\d./⁄-])(${NUM})\s*(.*)$`)

// 범위 용량: 양 끝 숫자와 뒤 글자(범위 판정 자체는 isRangeDoseText가 한다)
const RANGE_DOSE_PATTERN = new RegExp(String.raw`(${NUM})\s*[~∼～〜–-]\s*(${NUM})\s*(.*)$`)

// 단위 글자에 숫자·분수 기호가 있으면 용량을 믿지 않는다(«1정/일»)
const UNSAFE_UNIT_TEXT = /[\d/⁄]/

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

function positiveInt(value: number): number | undefined {
  return Number.isInteger(value) && value >= 1 ? value : undefined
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
  return value > 0 ? { dose: value, unitText } : {}
}

/** 범위 용량 글자의 양 끝과 범위 뒤 글자. dose는 비운다 */
function readRangeDose(doseText: string): DoseResult {
  const match = RANGE_DOSE_PATTERN.exec(doseText)
  if (match === null) return {}
  return {
    unitText: present(match[3]),
    range: { low: Number(match[1]), high: Number(match[2]) },
  }
}

/** 용량 글자가 없으면 빈 결과, 범위면 범위 읽기, 아니면 단일 용량 읽기 */
function readDose(doseText: string | undefined, range: boolean): DoseResult {
  if (doseText === undefined) return {}
  return range ? readRangeDose(doseText) : readSingleDose(doseText)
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
 * 자유 용법 판정은 칸별로 한다: 용량 칸은 isRangeDoseText, 용법 칸은 isIrregularUsageText.
 * 용량·단위·횟수·일수·용법 글자는 NFKC로 맞춰 읽는다.
 * irregular 행은 slots []·slotsDefaulted false(G6), freeText = 정규화 전 용법 원문(G12).
 * 용법 원문이 없는 범위 용량 행은 «1회 {low}~{high}{단위}»를 만든다(spec §3.2, 못 만들면 비움)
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
  const range = doseText !== undefined && isRangeDoseText(doseText)
  const irregular = range || (usageText !== undefined && isIrregularUsageText(usageText))

  const doseResult = readDose(doseText, range)
  const unitText = normalized(row.unitText)?.trim() ?? doseResult.unitText
  const unitCode = unitText === undefined ? undefined : unitCodeFromText(unitText)
  const frequencyText = normalized(row.frequencyText)
  const frequency = frequencyText === undefined ? undefined : readFrequency(frequencyText)
  const daysText = normalized(row.daysText)
  // 일수: 숫자가 하나뿐이고 1 이상 정수일 때만
  const days = daysText === undefined ? undefined : singlePositiveInt(daysText)
  const { dose } = doseResult

  const { slots, slotsDefaulted } = irregular
    ? { slots: [], slotsDefaulted: false }
    : koreanUsageToSlots(usageText ?? '', frequency)
  const freeText = irregular ? (usageOriginal ?? rangeFreeText(doseResult, unitText)) : undefined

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
