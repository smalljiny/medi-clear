// 숫자 정규화와 (항목, 값) 추출 — 검사 엔진의 숫자 비교(spec §3.3)에 쓰는 순수 함수 모음
// 언어별 숫자 읽기(G18)는 번역문 언어가 vi·zh일 때만 적용한다
import type { Lang } from '../domain/common.ts'

/** 한국어 숫자의 항목 7종. 숫자 바로 뒤 단위로 정한다 */
export const NUMBER_CATEGORIES = [
  'dose',
  'count',
  'duration',
  'temperature',
  'time',
  'date',
  'other',
] as const

export type NumberCategory = (typeof NUMBER_CATEGORIES)[number]

export interface KoItem {
  readonly category: NumberCategory
  readonly value: string
}

export interface KoExtraction<T extends KoItem = KoItem> {
  readonly items: readonly T[]
  readonly unparsable: readonly string[]
}

/** 숫자 바로 뒤에서 맞춘 단위 문자열(소문자)을 함께 둔 항목. 단위 없는 숫자·날짜·시각에는 없다 */
export interface KoUnitItem extends KoItem {
  readonly unit?: KoUnit
}

export type KoUnitExtraction = KoExtraction<KoUnitItem>

export interface ValueExtraction {
  readonly values: readonly string[]
  readonly unparsable: readonly string[]
}

const ND = /\p{Nd}/u
// ASCII가 아닌 Nd 숫자만 바꾼다(ASCII 숫자는 콜백을 거치지 않는다)
const NON_ASCII_ND = /[^\P{Nd}0-9]/gu

/** 숫자 글자의 값(0~9). Nd 글자는 0~9가 연속 코드 포인트 묶음이므로 연속 구간 시작에서의 거리로 센다 */
function digitValue(char: string): number {
  const cp = char.codePointAt(0) ?? 0
  let start = cp
  while (start > 0 && ND.test(String.fromCodePoint(start - 1))) start -= 1
  return (cp - start) % 10
}

/** 모든 `\p{Nd}` 숫자를 ASCII 숫자로 바꾼다(태국·전각 등). 소수점 등 다른 글자는 그대로 둔다 */
export function normalizeDigits(text: string): string {
  return text.replace(NON_ASCII_ND, (char) => String(digitValue(char)))
}

// 줄 시작·공백·여는 괄호·범위 기호·구분자(«/»·«,») 뒤의 «.5»처럼 정수부 없는 소수(«(.5정)»·«0.25~.5정»).
// «3회.5일분»·«tab.5»처럼 한글·영문 뒤의 «.»는 구두점으로 보고 그대로 둔다
const LEADING_DOT = /(^|[\s([{~∼〜\-–/,])\.(?=\d)/gmu

/** 숫자를 ASCII로 바꾸고 정수부 없는 소수에 0을 붙인다(«.5» → «0.5»). 한국어·외국어 추출이 함께 쓴다 */
function normalizeNumberText(text: string): string {
  return normalizeDigits(text).replace(LEADING_DOT, (_match, before: string) => `${before}0.`)
}

const HAN_DIGITS: Readonly<Record<string, number>> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

/** 1~99 한자 숫자를 읽는다. 百·千·万·零, 로마 숫자, 틀에 맞지 않는 연속은 null(정규화 불가) */
export function parseHanNumeral(s: string): number | null {
  const chars = [...s]
  const tenAt = chars.indexOf('十')
  if (tenAt === -1) return chars.length === 1 ? (HAN_DIGITS[chars[0] ?? ''] ?? null) : null
  if (chars.lastIndexOf('十') !== tenAt || tenAt > 1 || chars.length - tenAt > 2) return null
  const tens = tenAt === 0 ? 1 : (HAN_DIGITS[chars[0] ?? ''] ?? null)
  const ones = tenAt === chars.length - 1 ? 0 : (HAN_DIGITS[chars[tenAt + 1] ?? ''] ?? null)
  if (tens === null || ones === null) return null
  return tens * 10 + ones
}

// 아라비아 숫자: 천 단위 쉼표(1,000)·소수(38.5) 허용. 천 단위 묶음은 1~9로 시작한다(«0,125»는 천 단위가 아니다)
const ARABIC = String.raw`[1-9]\d{0,2}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?`
const CLOCK = String.raw`(?<hour>\d{1,2}):(?<minute>\d{2})(?!\d)`
const HAN_RUN = '[零〇一二两三四五六七八九十百千万]+'
const ROMAN_RUN = String.raw`\p{Nl}+`

/** 숫자 문자열을 비교용으로 맞춘다: 쉼표·앞 0·소수 끝 0 제거 */
function canonicalNumber(raw: string): string {
  const plain = raw.replaceAll(',', '')
  const [intPart = '', fracPart = ''] = plain.split('.')
  const int = intPart.replace(/^0+(?=\d)/, '')
  const frac = fracPart.replace(/0+$/, '')
  return frac === '' ? int : `${int}.${frac}`
}

/** 시각을 HH:MM으로 맞춘다(분이 없으면 00) */
function canonicalClock(hour = '', minute = '0'): string {
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`
}

// 한국어 단위 → 항목. 긴 단위부터 맞춘다(시간 > 시, 개월 > 월, mL > m)
const KO_UNIT_LIST = [
  ['mg', 'dose'],
  ['ml', 'dose'],
  ['g', 'dose'],
  ['정', 'dose'],
  ['알', 'dose'],
  ['캡슐', 'dose'],
  ['포', 'dose'],
  ['방울', 'dose'],
  ['회', 'count'],
  ['번', 'count'],
  ['일', 'duration'],
  ['주', 'duration'],
  ['개월', 'duration'],
  ['시간', 'duration'],
  ['도', 'temperature'],
  ['°c', 'temperature'],
  ['℃', 'temperature'],
  ['시', 'time'],
  ['분', 'time'],
  // 단위 글자로 시작하지만 단위가 아닌 낱말(«38 정도» → 용량 아님). 긴 단위 우선 규칙으로 '정'보다 먼저 맞는다
  ['정도', 'other'],
] as const satisfies readonly (readonly [string, NumberCategory])[]
/** 숫자 뒤에서 맞출 수 있는 한국어 단위(소문자) */
export type KoUnit = (typeof KO_UNIT_LIST)[number][0]
const KO_UNITS = [...KO_UNIT_LIST].sort((a, b) => b[0].length - a[0].length)
// 단위 판정에 보는 숫자 뒤 글자 수(공백 몇 칸 + 가장 긴 단위)
const UNIT_WINDOW = 12

// 한 글자 한국어 단위를 숫자와 띄어 쓴 경우, 단위 뒤에 바로 붙어도 단위로 보는 글자(접미사·조사의 첫 글자).
// «3 주간»·«3 일분»·«38 도씨»·«3 정씩»·«3 번째»·«3 시에»·«3 회부터»·«3 일이». «의»는 넣지 않는다(«3 주의하세요»)
const SPACED_UNIT_SUFFIXES = new Set([...'간분씨씩째차에부까후전마을를은는이가과와도만'])

/**
 * 맞춘 단위가 그 자리에서 단위인가.
 * - 영문 단위(mg·ml·g·°c)는 뒤에 영문자가 이어지지 않을 때만(«3 group»·«3 mgs»는 아님)
 * - 한 글자 한국어 단위는 숫자에 붙었거나, 뒤에 한글 음절이 없거나, 뒤 글자가 SPACED_UNIT_SUFFIXES일 때만
 */
function isUnitAt(unit: string, head: string, attached: boolean): boolean {
  const after = head.slice(unit.length)
  if (/[a-z]/.test(unit)) return !/^[a-z]/.test(after)
  if (unit.length > 1 || attached) return true
  const next = after.charAt(0)
  return !/[가-힣]/.test(next) || SPACED_UNIT_SUFFIXES.has(next)
}

/** 숫자 바로 뒤 글자(공백 허용)로 단위와 항목을 정한다. 단위가 아니면 «기타»이고 단위가 없다 */
function unitAfter(rest: string): { readonly category: NumberCategory; readonly unit?: KoUnit } {
  const head = rest.trimStart().toLowerCase()
  const attached = head.length === rest.length
  const hit = KO_UNITS.find(([unit]) => head.startsWith(unit))
  if (hit === undefined || hit[1] === 'other') return { category: 'other' }
  if (!isUnitAt(hit[0], head, attached)) return { category: 'other' }
  return { category: hit[1], unit: hit[0] }
}

// 한국어·외국어 토큰 정규식이 함께 쓰는 값 갈래
const VALUE_ALTS = `(?<clock>${CLOCK})|(?<num>${ARABIC})|(?<han>${HAN_RUN})|(?<roman>${ROMAN_RUN})`
const KO_DATE = String.raw`(?<month>\d{1,2})\s*월\s*(?<day>\d{1,2})\s*일`
// 한국어 시각(G15): «N시 M분»·«N시»(«시간»은 제외)를 HH:MM 값 하나로 센다. «M분» 단독은 숫자 갈래가 맡는다
const KO_CLOCK = String.raw`(?<koHour>\d{1,2})\s*시(?!간)(?:\s*(?<koMinute>\d{1,2})\s*분)?`
const KO_TOKEN = new RegExp(`(?<date>${KO_DATE})|(?<koClock>${KO_CLOCK})|${VALUE_ALTS}`, 'gu')
const RANGE_GAP = /^\s*[~∼〜\-–]\s*$/u

interface KoToken {
  readonly item: KoItem
  readonly unit?: KoUnit
  readonly start: number
  readonly end: number
}

/** 한국어 문장의 정규식 매치 하나를 항목 토큰 또는 정규화 불가 글자로 바꾼다 */
function koTokenOf(match: RegExpMatchArray, text: string): KoToken | string {
  const start = match.index ?? 0
  const end = start + match[0].length
  const g = match.groups ?? {}
  const at = (item: KoItem): KoToken => ({ item, start, end })
  if (g.date) return at({ category: 'date', value: `${Number(g.month)}-${Number(g.day)}` })
  if (g.koClock)
    return at({
      category: 'time',
      value: canonicalClock(g.koHour, g.koMinute),
    })
  if (g.clock) return at({ category: 'time', value: canonicalClock(g.hour, g.minute) })
  if (g.num) {
    const { category, unit } = unitAfter(text.slice(end, end + UNIT_WINDOW))
    const token = at({ category, value: canonicalNumber(g.num) })
    return unit === undefined ? token : { ...token, unit }
  }
  // 한국어 문장의 한자·로마 숫자는 항목을 정할 수 없으므로 정규화 불가로 둔다
  return match[0]
}

/** 범위(«1~2정»)의 앞 숫자가 단위 없이 끝나면 뒤 숫자의 항목(과 단위)을 따른다 */
function applyRanges(tokens: readonly KoToken[], text: string): KoToken[] {
  return tokens.map((token, i) => {
    const next = tokens[i + 1]
    const isRangeHead =
      token.item.category === 'other' && next && RANGE_GAP.test(text.slice(token.end, next.start))
    if (!isRangeHead) return token
    const item = { ...token.item, category: next.item.category }
    return next.unit === undefined ? { ...token, item } : { ...token, item, unit: next.unit }
  })
}

/** 한국어 문장의 항목 토큰(범위 적용 후)과 정규화 불가 글자 */
function koTokens(text: string): { tokens: KoToken[]; unparsable: string[] } {
  const normalized = normalizeNumberText(text)
  const tokens: KoToken[] = []
  const unparsable: string[] = []
  for (const match of normalized.matchAll(KO_TOKEN)) {
    const token = koTokenOf(match, normalized)
    if (typeof token === 'string') unparsable.push(token)
    else tokens.push(token)
  }
  return { tokens: applyRanges(tokens, normalized), unparsable }
}

/** 한국어 문장에서 (항목, 값)을 등장 순서대로 뽑는다 */
export function extractKo(text: string): KoExtraction {
  const { tokens, unparsable } = koTokens(text)
  return { items: tokens.map((token) => token.item), unparsable }
}

/**
 * 구절마다 extractKo로 뽑아 항목·정규화 불가 숫자를 구절 순서대로 잇는다.
 * 구절을 이어 붙여 한 번에 뽑으면 구절 경계에서 숫자와 단위가 섞일 수 있어 따로 뽑는다
 */
export function extractKoClauses(clauses: readonly string[]): KoExtraction {
  const extractions = clauses.map(extractKo)
  return {
    items: extractions.flatMap((extraction) => extraction.items),
    unparsable: extractions.flatMap((extraction) => extraction.unparsable),
  }
}

/** extractKo와 같은 항목에 숫자 뒤 단위 문자열을 더해 뽑는다(약 표 원문 대조용) */
export function extractKoWithUnits(text: string): KoUnitExtraction {
  const { tokens, unparsable } = koTokens(text)
  return {
    items: tokens.map(({ item, unit }) => (unit === undefined ? item : { ...item, unit })),
    unparsable,
  }
}

// 한자 숫자를 값으로 세는 수량 단위(G10). 두 글자 단위는 첫 글자로 시작 여부만 본다
const HAN_UNITS = ['小时', '毫克', '毫升', ...'次片粒天日周个克度点分岁包滴月号']
// 한자 숫자+단위 글자이지만 수량이 아닌 낱말(一点 '조금', 十分 '매우')
const HAN_NON_NUMBER_WORDS = ['一点', '十分']

const VALUE_TOKEN = new RegExp(VALUE_ALTS, 'gu')

type ValueOrBad = { readonly value: string; readonly optional?: true } | { readonly bad: string }

const ZH_OPTIONAL_ONE: ValueOrBad = { value: '1', optional: true }

// zh 一을 선택 값으로 두는 기간 단위(G18 ②, S11에서 좁힘). «하루»·«한 달»처럼 한국어에 숫자가 없을 수 있다.
// 一次·一片 같은 다른 단위의 一은 필수 값 1이다(«2주» ↔ «两周一次»를 놓치지 않도록)
const ZH_OPTIONAL_ONE_UNITS = ['天', '日', '周', '个月']

/** 외국어 문장의 매치 하나를 값·정규화 불가·무시(null) 중 하나로 분류한다 */
function classifyMatch(
  match: RegExpMatchArray,
  text: string,
  lang: Lang | undefined,
): ValueOrBad | null {
  const g = match.groups ?? {}
  if (g.clock) return { value: canonicalClock(g.hour, g.minute) }
  if (g.num) return { value: canonicalNumber(g.num) }
  if (g.roman) return { bad: g.roman }
  const start = match.index ?? 0
  const end = start + match[0].length
  const han = g.han ?? ''
  // zh 한자 一은 서수 第一과 기간 단위(一天·一日·一周·一个月)가 붙을 때만 선택 값이다(G18 ②)
  const zhOne = lang === 'zh' && han === '一'
  if (zhOne && text.startsWith('第', start - 1)) return ZH_OPTIONAL_ONE
  // 수량 단위가 뒤따르지 않는 한자(一起·一下)는 숫자가 아니다
  if (!HAN_UNITS.some((unit) => text.startsWith(unit, end))) return null
  if (HAN_NON_NUMBER_WORDS.some((word) => text.startsWith(word, start))) return null
  const n = parseHanNumeral(han)
  if (n === null) return { bad: match[0] }
  const optionalOne = zhOne && ZH_OPTIONAL_ONE_UNITS.some((unit) => text.startsWith(unit, end))
  return optionalOne ? ZH_OPTIONAL_ONE : { value: String(n) }
}

// vi 숫자 표기(G18): 점 뒤 정확히 세 자리는 천 단위, 쉼표 뒤 한두 자리는 소수점.
// 홀로 선 0 뒤의 쉼표는 자릿수와 관계없이 소수점이다(«0,125» → 0.125)
// 천 단위 묶음은 0이 아닌 1~3자리로 시작해야 한다(«0.125»·«1234.567»은 소수로 둔다)
const VI_THOUSANDS_GROUP = /(?<![\d.,])[1-9]\d{0,2}(?:\.\d{3})+(?![\d.])/gu
const VI_DECIMAL_COMMA = /(?<=\d),(?=\d{1,2}(?!\d))/gu
const VI_ZERO_DECIMAL_COMMA = /(?<![\d.,])0,(?=\d)/gu
function localizeNumbers(text: string, lang: Lang | undefined): string {
  if (lang !== 'vi') return text
  return text
    .replace(VI_THOUSANDS_GROUP, (group) => group.replaceAll('.', ''))
    .replace(VI_ZERO_DECIMAL_COMMA, '0.')
    .replace(VI_DECIMAL_COMMA, '.')
}

/** 외국어 숫자 값과 선택 값(zh 한자 一) */
export interface ForeignValueExtraction extends ValueExtraction {
  /** 비교 상대에 남은 같은 값이 있으면 짝짓고, 없으면 버리는 값(G18) */
  readonly optional: readonly string[]
}

/** 외국어 문장의 숫자 값을 언어별 표기 규칙(G18)으로 등장 순서대로 뽑는다 */
export function extractForeignValues(text: string, lang: Lang | undefined): ForeignValueExtraction {
  const normalized = localizeNumbers(normalizeNumberText(text), lang)
  const values: string[] = []
  const optional: string[] = []
  const unparsable: string[] = []
  for (const match of normalized.matchAll(VALUE_TOKEN)) {
    const result = classifyMatch(match, normalized, lang)
    if (result === null) continue
    if ('bad' in result) unparsable.push(result.bad)
    else if (result.optional) optional.push(result.value)
    else values.push(result.value)
  }
  return { values, optional, unparsable }
}

/** 외국어 문장의 숫자 값을 단위 없이 등장 순서대로 뽑는다(언어별 규칙 없음) */
export function extractValues(text: string): ValueExtraction {
  const { values, unparsable } = extractForeignValues(text, undefined)
  return { values, unparsable }
}

/** 두 값 목록이 순서와 무관하게 같은 다중집합인지 본다 */
export function sameMultiset(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const counts = new Map<string, number>()
  for (const v of a) counts.set(v, (counts.get(v) ?? 0) + 1)
  for (const v of b) {
    const left = counts.get(v) ?? 0
    if (left === 0) return false
    counts.set(v, left - 1)
  }
  return true
}

/** 항목별 값 목록(등장 순서). 7개 항목 키를 모두 둔다 */
export function byCategory(items: readonly KoItem[]): Record<NumberCategory, string[]> {
  return Object.fromEntries(
    NUMBER_CATEGORIES.map((category) => [
      category,
      items.filter((it) => it.category === category).map((it) => it.value),
    ]),
  ) as Record<NumberCategory, string[]>
}

/**
 * 두 (항목, 값) 목록이 항목별 값 목록(다중집합 + 등장 순서)까지 같은가(G17).
 * 비교 전에 `base` 쪽 «기타»(단위 없음) 값을 아직 맞추지 않은 `target` 항목 중
 * 같은 값인 첫 항목의 항목으로 바꾼다(기준 쪽 «기타»는 값만 같아도 인정, spec).
 * `base`의 확정 항목(«기타» 아님)과 항목·값이 같은 `target` 항목은 먼저 예약해 «기타»가 가져가지 않게 한다.
 * 바꾼 «기타» 값도 제자리에서 항목별 순서를 따진다(«1정, 2» ↔ «2정 1정»은 다름)
 */
export function sameByCategory(base: readonly KoItem[], target: readonly KoItem[]): boolean {
  if (base.length !== target.length) return false
  const claimed = reserveDefinite(base, target)
  const relabeled = base.map((item): KoItem => {
    if (item.category !== 'other') return item
    const at = target.findIndex((t, i) => !claimed.has(i) && t.value === item.value)
    const match = target[at]
    if (match === undefined) return item
    claimed.add(at)
    return { ...item, category: match.category }
  })
  const baseBy = byCategory(relabeled)
  const targetBy = byCategory(target)
  return NUMBER_CATEGORIES.every((category) => sameOrder(baseBy[category], targetBy[category]))
}

// base의 확정 항목마다 항목·값이 같은 target 항목을 앞에서부터 하나씩 예약한다
function reserveDefinite(base: readonly KoItem[], target: readonly KoItem[]): Set<number> {
  const claimed = new Set<number>()
  for (const item of base) {
    if (item.category === 'other') continue
    const at = target.findIndex(
      (t, i) => !claimed.has(i) && t.category === item.category && t.value === item.value,
    )
    if (at !== -1) claimed.add(at)
  }
  return claimed
}

// 두 값 목록이 길이·값·순서까지 같은가
function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

/** 숫자(정규화 불가 포함)가 하나라도 있는가 */
export function hasNumbers({ items, unparsable }: KoExtraction): boolean {
  return items.length > 0 || unparsable.length > 0
}
