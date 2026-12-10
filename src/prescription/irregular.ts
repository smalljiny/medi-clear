// 자유 용법(Y6) 판정과 freeText 만들기.
// 규칙은 spec §3.2 "자유 용법"·freeText 출처와 계획 G4·G5·G7·G12를 따른다
import { loadPhrases } from '../phrases'
import { unitCodeFromQuantity } from './units'

export interface QuantityInput {
  readonly value?: number
  readonly unit?: string
  readonly code?: string
}

/** 자유 용법 판정에 필요한 KR Core dosageInstruction 필드(느슨한 모양) */
export interface DosageInput {
  readonly text?: string
  readonly timing?: {
    readonly repeat?: {
      readonly frequency?: number
      readonly period?: number
      readonly periodUnit?: string
    }
  }
  readonly doseAndRate?: ReadonlyArray<{
    readonly doseQuantity?: QuantityInput
    readonly doseRange?: { readonly low?: QuantityInput; readonly high?: QuantityInput }
  }>
  readonly asNeededBoolean?: boolean
  readonly asNeededCodeableConcept?: unknown
}

/** 1회량은 doseAndRate[0]만 본다(G5) */
function firstDoseRange(dosage: DosageInput) {
  return dosage.doseAndRate?.[0]?.doseRange
}

/**
 * KR Core 용법이 자유 용법인지(G4).
 * doseRange, periodUnit이 있고 d가 아니거나 period > 1, asNeeded* 중 하나,
 * 또는 원문(text)에 자유 용법 낱말(isIrregularUsageText)이 있으면 true.
 * periodUnit 자체가 없으면 주기로는 자유 용법이 아니다
 */
export function isIrregularDosage(dosage: DosageInput): boolean {
  if (firstDoseRange(dosage) !== undefined) return true
  // JSON null은 값이 없는 것으로 본다
  if (dosage.asNeededBoolean === true || dosage.asNeededCodeableConcept != null) return true
  // asNeeded가 없어도 원문이 «필요시»·«격일» 등이면 자유 용법이다(구조 필드만 믿으면 정규 칸이 잘못 채워진다)
  if (dosage.text !== undefined && isIrregularUsageText(dosage.text.normalize('NFKC'))) return true
  const repeat = dosage.timing?.repeat
  if (repeat?.periodUnit === undefined) return false
  return repeat.periodUnit !== 'd' || isMultiDay(repeat.period)
}

/** 하루 단위 주기가 2일 이상인지(G4). 매일(1일)은 정규 용법이다 */
function isMultiDay(days: number | undefined): boolean {
  return days !== undefined && days > 1
}

// 용량 범위(«1~2»·«1-2»). 물결·전각 물결·en dash도 받는다.
// 양 끝을 숫자·점·하이픈으로 막아 날짜(«2026-12-09»)를 범위로 보지 않고,
// 분수 기호(«/»·«⁄», NFKC 뒤 «½»=«1⁄2»)로도 막아 «1/2~1»의 양 끝을 «2»·«1»로 잘못 읽지 않는다
const RANGE_PATTERN = /(?<![\d./⁄-])(\d+(?:\.\d+)?)\s*[~∼～〜–-]\s*(\d+(?:\.\d+)?)(?![\d./⁄-])\s*/

export interface RangeMatch {
  readonly low: number
  readonly high: number
  /** 범위 뒤 글자(앞 공백 제외) */
  readonly rest: string
}

/** 용량 글자의 범위 양 끝과 뒤 글자. 범위가 아니면 undefined(판정·읽기 공용, M3) */
export function matchRange(text: string): RangeMatch | undefined {
  const match = RANGE_PATTERN.exec(text)
  if (match === null) return undefined
  return {
    low: Number(match[1]),
    high: Number(match[2]),
    rest: text.slice(match.index + match[0].length),
  }
}

// n일 주기 표현: «n일마다»·«n일에 한 번/1회»·«Qnd». n은 isMultiDay로 판정한다
// («1일마다»·«1일에 1회»·«Q1D»는 매일이라 정규 용법, G4와 같음, R2-H1)
const EVERY_N_DAYS_PATTERNS: readonly RegExp[] = [
  /(\d+)\s*일\s*마다/g,
  /(\d+)\s*일\s*에\s*(?:한|1)\s*(?:번|회)/g,
  /\bq(\d+)d\b/gi,
]

// 한국어 자유 용법 낱말(G12): 주기·필요시
const USAGE_PATTERNS: readonly RegExp[] = [
  /격일/,
  /주\s*\d+\s*회/,
  /필요\s*시(?!간)/,
  /\bprn\b/i,
  /통증\s*시/,
  /열\s*날\s*때/,
  // 매일이 아닌 주기(C1): 월 n회·n주/개월/달/시간마다·Qnh/Qnw·QOD
  // (n일 주기는 EVERY_N_DAYS_PATTERNS가 n > 1일 때만 자유 용법으로 본다)
  /월\s*\d+\s*회/,
  /\d+\s*(?:주|개월|달|시간)\s*마다/,
  /\bq\d+[hw]\b/i,
  /\bqod\b/i,
]

// 범위 표시(양 끝을 숫자로 읽지 못해도). 양 끝은 숫자·분수(«1/2»·«1⁄2»·«½») 글자 덩어리다.
// 앞뒤를 숫자·분수·범위 기호로 막고, 뒤에 범위 기호가 또 이어지면(«2026-12-09»·«1-2-3») 범위로 보지 않는다
const FRACTION_CHARS = '½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞'
const RANGE_END = String.raw`[\d${FRACTION_CHARS}][\d./⁄${FRACTION_CHARS}]*`
const RANGE_SEPARATOR = '[~∼～〜–-]'
const RANGE_MARKER_PATTERN = new RegExp(
  String.raw`(?<![\d./⁄${FRACTION_CHARS}~∼～〜–-])${RANGE_END}\s*${RANGE_SEPARATOR}\s*${RANGE_END}(?![\d./⁄${FRACTION_CHARS}]|\s*${RANGE_SEPARATOR}\s*\d)`,
)

/**
 * 용량 글자에 범위 표시가 있는지. matchRange와 달리 양 끝을 숫자로 읽지 못하는 범위(«½~1정»)도 받는다.
 * 이런 행은 용량을 비우고 자유 용법으로 다뤄야 용량이 바뀐다는 정보를 숨기지 않는다
 */
export function hasRangeMarker(text: string): boolean {
  return RANGE_MARKER_PATTERN.test(text)
}

/** 용량 글자가 범위인지(G12 doseText). 양 끝을 읽지 못하는 범위도 범위다 */
export function isRangeDoseText(doseText: string): boolean {
  return matchRange(doseText) !== undefined || hasRangeMarker(doseText)
}

/** 용법 글자에 자유 용법 낱말(주기·필요시)이 있는지(G12 usageText) */
export function isIrregularUsageText(usageText: string): boolean {
  if (USAGE_PATTERNS.some((pattern) => pattern.test(usageText))) return true
  return EVERY_N_DAYS_PATTERNS.some((pattern) =>
    Array.from(usageText.matchAll(pattern)).some((m) => isMultiDay(Number(m[1]))),
  )
}

/**
 * 한국어 글자가 자유 용법인지(범위 또는 낱말).
 * 용량·용법 칸이 나뉜 행은 isRangeDoseText·isIrregularUsageText를 각 칸에 따로 쓴다
 * («식후 30-60분» 같은 용법 글자를 범위로 오판하지 않도록)
 */
export function isIrregularText(text: string): boolean {
  return isRangeDoseText(text) || isIrregularUsageText(text)
}

function isPositiveNumber(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/** 단위 코드가 있으면 ko 언어 파일의 단위 이름, 없으면 입력 단위 글자(G7) */
function unitName(quantity: QuantityInput): string | undefined {
  const code = unitCodeFromQuantity(quantity)
  if (code !== undefined) {
    const loaded = loadPhrases()
    if (loaded.ok) {
      const units: Readonly<Record<string, string>> = loaded.data.languages.ko.units
      if (Object.hasOwn(units, code)) return units[code]
    }
  }
  const text = quantity.unit?.trim()
  return text === undefined || text === '' ? undefined : text
}

/** 단위 비교 열쇠: 단위 코드, 없으면 앞뒤 공백을 지운 code, 그다음 unit(FHIR code 우선). 단위가 없으면 undefined */
function unitKey(quantity: QuantityInput | undefined): string | undefined {
  if (quantity === undefined) return undefined
  const code = unitCodeFromQuantity(quantity)
  if (code !== undefined) return code
  const text = quantity.code?.trim() || quantity.unit?.trim()
  return text === '' ? undefined : text
}

/**
 * «1회 {low}~{high}{단위}». low·high·단위 글자 중 하나라도 없거나 low > high면 undefined.
 * 단위는 low 것을 쓰고 low에 없으면 high 것을 쓴다. 양 끝 단위가 모두 있고 서로 다르면 undefined(H3)
 */
function doseSentence(dosage: DosageInput): string | undefined {
  const range = firstDoseRange(dosage)
  const low = range?.low
  const lowValue = low?.value
  const highQuantity = range?.high
  const high = highQuantity?.value
  if (low === undefined || !isPositiveNumber(lowValue) || !isPositiveNumber(high)) return undefined
  if (lowValue > high) return undefined
  const lowKey = unitKey(low)
  const highKey = unitKey(highQuantity)
  if (lowKey !== undefined && highKey !== undefined && lowKey !== highKey) return undefined
  const unit = unitName(low) ?? (highQuantity === undefined ? undefined : unitName(highQuantity))
  return unit === undefined ? undefined : `1회 ${lowValue}~${high}${unit}`
}

const PERIOD_UNIT_NAMES: ReadonlyMap<string, string> = new Map([
  ['d', '일'],
  ['wk', '주'],
  ['mo', '개월'],
])

/**
 * «{period}{일·주·개월}마다 {frequency}회». periodUnit이 d·wk·mo이고 period·frequency가 있을 때만.
 * 매일(period 1 + d)은 «1일 {frequency}회»로 쓴다(G7 사용자 결정)
 */
function periodSentence(dosage: DosageInput): string | undefined {
  const repeat = dosage.timing?.repeat
  const unit = PERIOD_UNIT_NAMES.get(repeat?.periodUnit ?? '')
  if (
    unit === undefined ||
    !isPositiveNumber(repeat?.period) ||
    !isPositiveNumber(repeat?.frequency)
  ) {
    return undefined
  }
  if (repeat.period === 1 && repeat.periodUnit === 'd') return `1일 ${repeat.frequency}회`
  return `${repeat.period}${unit}마다 ${repeat.frequency}회`
}

/**
 * freeText 출처(spec §3.2, G7).
 * 용법 원문이 있으면(공백뿐이 아니면) 그대로 돌려준다.
 * 없으면 용량 범위 문장과 주기 문장을 만들 수 있는 것만 «, »로 잇고, 하나도 없으면 undefined(필요시만 있는 경우 포함).
 * 자유 용법 판정은 하지 않는다. 호출하는 쪽이 irregular 행에만 불러야
 * 정규 처방(period 1 + d)에 «1일 n회»가 붙지 않는다
 */
export function buildFreeText(dosage: DosageInput): string | undefined {
  if (dosage.text !== undefined && dosage.text.trim() !== '') return dosage.text
  const sentences = [doseSentence(dosage), periodSentence(dosage)].filter((s) => s !== undefined)
  return sentences.length > 0 ? sentences.join(', ') : undefined
}
