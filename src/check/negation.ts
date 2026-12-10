// 구절의 금지 여부 판정(spec §3.3 금지 표현 비교, plan G11).
// 금지 표지·예외 패턴은 src/data/negation.ko.json에 두고 모듈 로드 때 Zod로 형식을 검증한다.
// 형식이 틀려도 예외를 던지지 않고, 판정 함수가 "판정 불가"를 돌려줘 호출 쪽이 EXC로 처리한다.
// AI·네트워크·시간에 의존하지 않는 순수 함수이며 입력을 바꾸지 않는다.
import { z } from 'zod'
import negationJson from '../data/negation.ko.json'

// 공백이 아닌 글자가 하나 이상 있는 문자열(공백을 지운 뒤 빈 표지가 모든 구절에 맞지 않도록)
const NonBlankString = z.string().regex(/\S/)

/** 금지 표지 데이터 형식: 표지와 예외 패턴 모두 공백만이 아닌 문자열 목록 */
const NegationDataSchema = z.object({
  markers: z.array(NonBlankString).min(1),
  exceptions: z.array(NonBlankString),
})

type NegationData = z.infer<typeof NegationDataSchema>

/**
 * 금지 여부 판정 결과.
 * - `prohibited`: 금지 구절. `marker`는 처음 찾은 표지(데이터 목록 순서)
 * - `allowed`: 금지 표지가 없는 구절(예외 패턴만 있는 경우 포함)
 * - `undeterminable`: 데이터 형식이 틀려 판정할 수 없음. 호출 쪽은 EXC 사유로 바꾼다
 */
export type ProhibitionResult =
  | { readonly kind: 'prohibited'; readonly marker: string }
  | { readonly kind: 'allowed' }
  | { readonly kind: 'undeterminable'; readonly reason: string }

export type ProhibitionJudge = (clause: string) => ProhibitionResult

// 공백 변형(«안됨»·«하지마세요»)을 같은 표지로 보도록 비교 전에 모든 공백을 지운다
function stripWhitespace(text: string): string {
  return text.replace(/\s+/g, '')
}

// 지운 예외 구간 자리에 넣는 구분자. 표지에 나올 수 없는 문자라 앞뒤 글자가 이어져 표지가 생기지 않는다
const EXCEPTION_SEPARATOR = '\u0000'

// 단독 기호 «X»·«x»·«×»: 공백을 지우면 «XL»·«1정 X 3회» 같은 문맥을 잃으므로 원문에서 따로 판정한다.
// - 앞뒤가 영문자(하이픈으로 이어진 경우 포함)면 영문 낱말의 일부(«XL»·«box»·«X-ray»)
// - 바로 뒤가 «선»이면 «X선»(엑스선)
// - 뒤에 (공백을 건너) 숫자가 오면 곱셈 기호(«1정 X 3회»·«2 × 3일»)
// - 소문자 «x»·«×»는 바로 앞이 숫자여도 곱셈 기호로 본다(«하루 3x»). 대문자 «X»는 기존 판정을 유지한다
// 한글과 붙은 경우(«술X»·«술x»)는 메모 약식 표기로 보고 표지로 센다
const STANDALONE_SYMBOLS: ReadonlyMap<string, RegExp> = new Map([
  ['X', /(?<![A-Za-z]-?)X(?!-?[A-Za-z])(?!선)(?!\s*\d)/],
  ['x', /(?<![A-Za-z]-?)(?<!\d)x(?!-?[A-Za-z])(?!선)(?!\s*\d)/],
  ['×', /(?<![A-Za-z]-?)(?<!\d)×(?!-?[A-Za-z])(?!선)(?!\s*\d)/],
])

/** 검증된 데이터를 비교용(공백 제거)으로 바꾼 형태. 원래 표지는 결과에 돌려주려고 함께 둔다 */
interface PreparedMarker {
  readonly original: string
  readonly compact: string
}

function prepareMarkers(markers: readonly string[]): readonly PreparedMarker[] {
  return markers.map((original) => ({ original, compact: stripWhitespace(original) }))
}

// 예외 구간을 구분자로 바꾼 새 문자열을 돌려준다(«잊지 마세요»의 «마세요»가 표지로 잡히지 않도록)
function removeExceptions(text: string, exceptions: readonly string[]): string {
  return exceptions.reduce((acc, exception) => acc.split(exception).join(EXCEPTION_SEPARATOR), text)
}

function matchesMarker(clause: string, compactText: string, marker: PreparedMarker): boolean {
  const symbol = STANDALONE_SYMBOLS.get(marker.original)
  if (symbol !== undefined) return symbol.test(clause)
  return compactText.includes(marker.compact)
}

function judgeWith(data: NegationData): ProhibitionJudge {
  const markers = prepareMarkers(data.markers)
  const exceptions = data.exceptions.map(stripWhitespace)
  return (clause) => {
    const compactText = removeExceptions(stripWhitespace(clause), exceptions)
    const found = markers.find((marker) => matchesMarker(clause, compactText, marker))
    return found === undefined
      ? { kind: 'allowed' }
      : { kind: 'prohibited', marker: found.original }
  }
}

/**
 * 검증 전 데이터를 받아 판정 함수를 만든다(테스트에서 깨진 데이터를 주입하는 통로).
 * 형식이 틀리면 모든 구절에 `undeterminable`을 돌려주는 함수를 만든다.
 */
export function createProhibitionJudge(data: unknown): ProhibitionJudge {
  const parsed = NegationDataSchema.safeParse(data)
  if (!parsed.success) {
    const reason = `negation.ko.json 형식 오류: ${parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'} ${issue.message}`)
      .join('; ')}`
    return () => ({ kind: 'undeterminable', reason })
  }
  return judgeWith(parsed.data)
}

// 번들 데이터는 모듈 로드 때 한 번 검증한다
const bundledJudge = createProhibitionJudge(negationJson)

/** 구절 하나의 금지 여부를 번들된 금지 표지 목록으로 판정한다 */
export function isProhibition(clause: string): ProhibitionResult {
  return bundledJudge(clause)
}

/** 구절별 판정 결과를 기억하는 판정 함수(던지면 기억하지 않고 그대로 던진다) */
export function cachedJudge(judge: ProhibitionJudge): ProhibitionJudge {
  const cache = new Map<string, ProhibitionResult>()
  return (clause) => {
    const hit = cache.get(clause)
    if (hit !== undefined) return hit
    const result = judge(clause)
    cache.set(clause, result)
    return result
  }
}
