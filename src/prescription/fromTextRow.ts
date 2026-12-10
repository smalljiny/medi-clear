// /api/parse-text 응답 행 → Medication 변환(계획 G12, spec §3.2).
// 응답 행의 값은 원문 글자 그대로라 여기서 숫자·낱말을 읽는다. 숫자를 보정하지 않는다(R4가 sourceText로 대조)
import { type Medication, MedicationSchema, type MedSource, PositiveIntSchema } from '../domain'
import { buildFreeText, isIrregularUsageText, isRangeDoseText, matchRange } from './irregular'
import type { ParseTextRow } from './parseTextContract'
import { DASH_VARIANTS } from './redact'
import { koreanUsageToSlots } from './timing'
import { unitCodeFromText } from './units'

// 숫자(소수 허용) 글자. 아래 패턴이 같이 쓴다
const NUM = String.raw`\d+(?:\.\d+)?`
const NUMBER = new RegExp(NUM, 'g')

// 단일 용량: 글자가 숫자로 시작할 때만(앞 공백 허용) 그 숫자와 뒤 글자.
// «.5»·«-1»·«최대 2정»처럼 숫자 앞에 다른 글자가 있으면 받지 않는다(M4)
const SINGLE_DOSE_PATTERN = new RegExp(String.raw`^\s*(${NUM})\s*(.*)$`)

// 단위 글자에 숫자·분수 기호가 있으면 용량을 믿지 않는다(«1정/일»)
const UNSAFE_UNIT_TEXT = /[\d/⁄]/

// 일수 칸: 글자 전체가 «(총) n(일·일간)»일 때만 일수다(«2주»·«5일분»·«-5일»·«매월 1일»은 비움, M4)
const DAYS_PATTERN = /^\s*(?:총\s*)?(\d+)\s*(?:일\s*(?:간\s*)?)?$/

// 범위 문장 앞머리(spec §3.2 «1회 …»)
const PER_DOSE_PREFIX = '1회 '

// 하루 횟수가 분명한 횟수 칸 글자 전체: «n»·«n회»·«n번»·«1일(에) n회/번»·«하루 n회/번»(C1·H2)
const DAILY_COUNT_PATTERN =
  /^\s*(?:(?:1\s*일\s*(?:에\s*)?|하루\s*)(\d+)\s*(?:회|번)|(\d+)\s*(?:회|번)?)\s*$/

// 하루 1회가 분명한 횟수 칸 글자 전체: «1일에 한 번»·«Q1D»(R2-H1)
const ONCE_DAILY_PATTERN = /^\s*(?:1\s*일\s*에\s*한\s*(?:번|회)|q1d)\s*$/i

// 횟수 칸의 빈칸 표시(«-»·«—»·«/»·«·»·«x»). 자유 용법이 아니라 횟수가 없는 것이다(R2-M1)
const PLACEHOLDER_PATTERN = /^\s*[-‐‑‒–—―−/·xX]\s*$/

// 용법 원문에 이미 하루 횟수 표현이 있는지. 있으면 «1일 n회» 조각을 붙이지 않는다(H1·R2-M2).
// «1일/하루(에) n회·번»(n은 숫자·한~다섯), 뒤에 용량 숫자가 오지 않는 2 이상 «n회·번», QD~QID만 본다.
// «1회»(1회 투약량)·«하루» 낱말만으로는 횟수 표현이 아니다
const FREQUENCY_EXPRESSION_PATTERN =
  /(?:1\s*일|하루)\s*(?:에\s*)?(?:\d+|한|두|세|네|다섯)\s*(?:회|번)|(?<![\d.])(?:[2-9]|\d{2,})\s*(?:회|번)(?!\s*\d)|\b(?:QD|BID|TID|QID)\b/i

// QD·BID·TID·QID(대소문자 무시) → 하루 횟수
const ABBREVIATIONS: ReadonlyMap<string, number> = new Map([
  ['QD', 1],
  ['BID', 2],
  ['TID', 3],
  ['QID', 4],
])
const ABBREVIATION_PATTERN = new RegExp(
  String.raw`^\s*(${[...ABBREVIATIONS.keys()].join('|')})\s*$`,
  'i',
)

/** 공백뿐이거나 없으면 undefined */
function present(text: string | undefined): string | undefined {
  return text === undefined || text.trim() === '' ? undefined : text
}

/**
 * 숫자를 읽을 글자: NFKC로 맞추고 대시 변형(«−»·«—» 등)을 «-»로 바꾼다(M4).
 * 공백뿐이거나 없으면 undefined
 */
function normalized(text: string | undefined): string | undefined {
  return present(text)?.normalize('NFKC').replace(DASH_VARIANTS, '-')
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

interface DoseResult {
  readonly dose?: number
  readonly unitText?: string
  /** 범위 용량의 양 끝(범위일 때만) */
  readonly range?: { readonly low: number; readonly high: number }
  /** 범위 표시는 있지만 양 끝을 숫자로 읽지 못함(«½~1정»). 용량은 비우고 원문으로 범위 문장을 만든다 */
  readonly unreadableRange?: true
}

/**
 * 범위가 아닌 용량 글자는 숫자가 정확히 하나이고, 글자가 그 숫자로 시작하며(앞 공백 허용),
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
 * 용량 글자가 없으면 빈 결과, 범위면 양 끝과 범위 뒤 글자(dose는 비운다),
 * 양 끝을 읽지 못하는 범위면 unreadableRange(dose·단위 글자 모두 비운다), 아니면 단일 용량 읽기.
 * 양 끝 읽기는 matchRange만 쓴다(M3)
 */
function readDose(doseText: string | undefined): DoseResult {
  if (doseText === undefined) return {}
  const range = matchRange(doseText)
  if (range !== undefined) {
    return { unitText: present(range.rest), range: { low: range.low, high: range.high } }
  }
  return isRangeDoseText(doseText) ? { unreadableRange: true } : readSingleDose(doseText)
}

/** 일수: 글자 전체가 «(총) n(일·일간)»이고 n이 1 이상 정수일 때만(H2·M4) */
function readDays(daysText: string): number | undefined {
  const match = DAYS_PATTERN.exec(daysText)
  return match === null ? undefined : positiveInt(Number(match[1]))
}

/**
 * 범위 용량 행의 범위 문장(spec §3.2 «1회 {low}~{high}{단위}»).
 * irregular.ts buildFreeText가 KR Core 모양만 받으므로 doseRange로 감싸 넘긴다(S3 인계)
 */
function readableRangeSentence(dose: DoseResult, unitText: string | undefined): string | undefined {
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

/**
 * 양 끝을 읽지 못하는 범위의 범위 문장: «1회 » + 용량 원문(이미 «1회»로 시작하면 그대로).
 * 단위 칸 원문이 있고 용량 원문에 없으면 뒤에 붙인다(«1⁄2~1» + «정» → «1회 1⁄2~1정»)
 */
function rawRangeSentence(doseOriginal: string, unitOriginal: string | undefined): string {
  const dose = doseOriginal.trim()
  const unit = unitOriginal?.trim()
  const withUnit = unit === undefined || dose.includes(unit) ? dose : `${dose}${unit}`
  return withUnit.startsWith(PER_DOSE_PREFIX.trim()) ? withUnit : `${PER_DOSE_PREFIX}${withUnit}`
}

/**
 * freeText 조각을 «, »로 잇는다. 빈 조각과 앞 조각에 이미 그대로 들어 있는 조각은 뺀다.
 * 남는 조각이 없으면 undefined
 */
function joinFreeText(pieces: ReadonlyArray<string | undefined>): string | undefined {
  const filled = pieces.filter(
    (piece): piece is string => piece !== undefined && piece.trim() !== '',
  )
  // 앞 조각이 빠졌다면 그보다 앞 조각에 들어 있으므로, 빠진 조각까지 포함해 봐도 결과가 같다
  const kept = filled.filter(
    (piece, index) => !filled.slice(0, index).some((earlier) => earlier.includes(piece)),
  )
  return kept.length > 0 ? kept.join(', ') : undefined
}

/** 횟수 칸 읽기 결과: 하루 횟수, 횟수 없음(빈칸 표시·무효 숫자), 자유 용법 */
type FrequencyReading =
  | { readonly kind: 'daily'; readonly value: number }
  | { readonly kind: 'blank' }
  | { readonly kind: 'free' }

const BLANK_FREQUENCY: FrequencyReading = { kind: 'blank' }
const FREE_FREQUENCY: FrequencyReading = { kind: 'free' }

/**
 * 글자 전체가 하루 횟수로 분명할 때만 읽는다: «n»·«n회/번»·«1일(에) n회/번»·«하루 n회/번» → n,
 * «1일에 한 번»·«Q1D» → 1, QD~QID → 1~4.
 * 빈칸 표시(«-» 등)와 같은 형태의 0·너무 큰 수는 횟수 없음(R2-M1).
 * 그 밖(«월 1회»·«Q8H»·«1일 1회~2회»·«하루 세 번»·자유 용법 낱말)은 자유 용법(C1·H2)
 */
function readFrequency(text: string): FrequencyReading {
  if (PLACEHOLDER_PATTERN.test(text)) return BLANK_FREQUENCY
  if (isIrregularUsageText(text)) return FREE_FREQUENCY
  const daily = DAILY_COUNT_PATTERN.exec(text)
  if (daily !== null) {
    const value = positiveInt(Number(daily[1] ?? daily[2]))
    return value === undefined ? BLANK_FREQUENCY : { kind: 'daily', value }
  }
  if (ONCE_DAILY_PATTERN.test(text)) return { kind: 'daily', value: 1 }
  const name = ABBREVIATION_PATTERN.exec(text)?.[1]
  const value = name === undefined ? undefined : ABBREVIATIONS.get(name.toUpperCase())
  return value === undefined ? FREE_FREQUENCY : { kind: 'daily', value }
}

/** 범위 용량 행에 붙이는 하루 횟수 조각(KR Core buildFreeText의 «1일 n회» 문장과 같은 글자, H1) */
function dailyFrequencySentence(frequency: number): string | undefined {
  return buildFreeText({ timing: { repeat: { frequency, period: 1, periodUnit: 'd' } } })
}

/**
 * 응답 행 하나를 Medication으로 바꾼다.
 * - row: /api/parse-text 응답 행(바꾸지 않는다)
 * - source: 행이 나온 경로("pdf" 또는 "text")
 * - sourceText: 지운 뒤 전체 텍스트(모든 행에 같은 값, spec §3.1)
 * 자유 용법 판정은 칸별로 한다: 용량 칸은 범위(matchRange), 용법·횟수 칸은 isIrregularUsageText.
 * 용량·단위·횟수·일수·용법 글자는 NFKC로 맞춰 읽는다.
 * irregular 행은 slots []·slotsDefaulted false(G6). freeText는 아래 조각을 이 순서로 «, »로 잇는다
 * (빈 조각·앞 조각에 그대로 들어 있는 조각은 뺀다. 원문이 가진 용법 정보를 잃지 않게 한다):
 * 정규화 전 용법 원문(G12), 횟수 칸이 하루 횟수로 분명하지 않을 때(«주 3회»·«월 1회»·«1일 1회~2회»)
 * 정규화 전 횟수 원문(frequency는 비운다. 빈칸 표시·0·너무 큰 수는 횟수만 비우고 넣지 않는다), 범위 용량일 때 범위 문장(«1회 {low}~{high}{단위}», 못 만들면 뺀다.
 * 양 끝을 읽지 못하면 «1회 {용량 원문}»), 범위 용량 때문에만 자유 용법이고 하루 횟수를 읽었으며
 * 용법 원문에 횟수 표현이 없을 때 «1일 {frequency}회»(KR Core 문장 순서와 같다, H1).
 * 정규 행은 freeText가 없다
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
  // 횟수 칸은 하루 횟수가 분명할 때만 읽는다(C1·H2). «주 3회»·«월 1회»·«Q8H»·«1일 1회~2회»처럼
  // 자유 용법 낱말이 있거나 읽지 못한 글자는 자유 용법이다. 그 숫자는 하루 횟수가 아니라 비운다.
  // 빈칸 표시·0·너무 큰 수는 횟수만 비운다(R2-M1)
  const frequencyReading =
    frequencyText === undefined ? BLANK_FREQUENCY : readFrequency(frequencyText)
  const dailyFrequency = frequencyReading.kind === 'daily' ? frequencyReading.value : undefined
  const frequencyIrregular = frequencyReading.kind === 'free'
  const doseResult = readDose(doseText)
  const rangeDose = doseResult.range !== undefined || doseResult.unreadableRange === true
  const usageIrregular = usageText !== undefined && isIrregularUsageText(usageText)
  const irregular = rangeDose || frequencyIrregular || usageIrregular

  const unitOriginal = present(row.unitText)
  const unitText = unitOriginal?.normalize('NFKC').trim() ?? doseResult.unitText
  const unitCode = unitText === undefined ? undefined : unitCodeFromText(unitText)
  const frequency = dailyFrequency
  const daysText = normalized(row.daysText)
  const days = daysText === undefined ? undefined : readDays(daysText)
  const { dose } = doseResult

  const { slots, slotsDefaulted } = irregular
    ? { slots: [], slotsDefaulted: false }
    : koreanUsageToSlots(usageText ?? '', frequency)
  const doseOriginal = present(row.doseText)
  const rangeSentence =
    doseResult.unreadableRange === true && doseOriginal !== undefined
      ? rawRangeSentence(doseOriginal, unitOriginal)
      : readableRangeSentence(doseResult, unitText)
  // 범위 용량 때문에만 자유 용법이 된 행은 하루 횟수가 칸에서 사라지므로 «1일 n회»를 잇는다(H1).
  // 용법 원문에 이미 횟수 표현이 있으면 넣지 않는다
  const frequencyPiece =
    rangeDose &&
    !usageIrregular &&
    frequency !== undefined &&
    !(usageText !== undefined && FREQUENCY_EXPRESSION_PATTERN.test(usageText))
      ? dailyFrequencySentence(frequency)
      : undefined
  const freeText = irregular
    ? joinFreeText([
        usageOriginal,
        frequencyIrregular ? frequencyOriginal : undefined,
        rangeSentence,
        frequencyPiece,
      ])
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
