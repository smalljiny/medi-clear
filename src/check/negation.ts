// 구절의 금지 여부 판정(spec §3.3 금지 표현 비교, plan G11).
// 금지 표지·예외 패턴은 src/data/negation.ko.json에 두고 모듈 로드 때 Zod로 형식을 검증한다.
// 형식이 틀려도 예외를 던지지 않고, 판정 함수가 "판정 불가"를 돌려줘 호출 쪽이 EXC로 처리한다.
// AI·네트워크·시간에 의존하지 않는 순수 함수이며 입력을 바꾸지 않는다.
import { z } from 'zod'
import negationJson from '../data/negation.ko.json'

// 공백이 아닌 글자가 하나 이상 있는 문자열(공백을 지운 뒤 빈 표지가 모든 구절에 맞지 않도록)
const NonBlankString = z.string().regex(/\S/)

/** 금지 표지 데이터 형식: 표지와 예외 패턴 모두 공백만이 아닌 문자열 목록 */
// 낱말 표지·낱말 예외: 공백 없는 한글 낱말. 어절 앞에서만 맞춘다(«지금»이 «2주까지 금지»의 «지 금»을 지우지 않도록)
const HangulWord = z.string().regex(/^[가-힣]+$/)

/**
 * 금지 표지 데이터 형식.
 * - markers·exceptions: 공백을 무시하고 비교하는 표지·예외 패턴
 * - wordMarkers: 어절 앞에서만 맞추는 표지(«금주»·«금연»·«금식»)
 * - wordExceptions: 어절 앞에서만 맞추는 예외 낱말(«조금»·«소금»)
 */
const NegationDataSchema = z.object({
  markers: z.array(NonBlankString).min(1),
  exceptions: z.array(NonBlankString),
  wordMarkers: z.array(HangulWord).default([]),
  wordExceptions: z.array(HangulWord).default([]),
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

// 위치를 따져야 하는 표지: 공백을 지우면 어절 경계를 잃으므로 예외를 지운 원문에서 정규식으로 맞춘다.
// - «지 마»는 뒤에 금지 어미(«세요»·«십시오»·«십쇼»·«시고»·«라» 등)나 어절 끝이 올 때만 표지다(«가지마다»는 아님)
// - «안 되»는 «면 안 되»이거나, 뒤에 금지 활용 어미(«며»·«고»·«요»·«니»·«므로»·«겠»·«오»·«죠»·«지요»·«지만»·
//   «세요»·«십니다»·«십시오»·«잖아»·«네»·어절 끝 «지»)나 어절 끝이 올 때만 표지다.
//   어절 끝 «지» 뒤에 (공백을 건너) «않»이 오면 보조동사 구문(«안 되지 않는지»)이라 표지가 아니다.
//   증상 조건절(«안 되면»·«안 되거나»·«안 되는 경우»·«안 되어»·«안 되실»)은 아니다
// - «불가»는 원문에서 두 글자가 붙어 있을 때만 표지다(«이불 가볍게»는 아님)
const PATTERN_MARKERS: ReadonlyMap<string, RegExp> = new Map([
  ['지 마', /지\s*마(?=$|[^가-힣]|세요|십시오|십쇼|시오|시고|시지|시길|시기|셔|라|요)/],
  [
    '안 되',
    /면\s*안\s*되|안\s*되(?=$|[^가-힣]|며|고|요|니|므로|겠|오|죠|지요|지만|세요|십니다|십시오|잖아|네|지(?=(?:$|[^가-힣])(?!\s*않)))/,
  ],
  ['불가', /불가/],
])

// 이중 부정(허용): «안 되는/된다는 + 것은·것이·건·게 + 아니·아닙·아님»과 «안 되지 않습/않아/않는다».
// 조합이 많아 데이터 목록 대신 정규식 하나로 둔다. 예외처럼 표지 검사 전에 지운다
const DOUBLE_NEGATION =
  /안\s*(?:되는|된다는)\s*(?:것은|것이|건|게)\s*아\s*(?:니|닙|님)|안\s*되지\s*않\s*(?:습|아|는다)/g

// 낱말 예외 뒤에 바로 붙으면 예외로 보지 않는 글자(«조금하세요»·«지금지»는 표지 «금하»·«금지»일 수 있다)
const WORD_EXCEPTION_BLOCKERS = '지하합주연식'

/** 비교 준비를 마친 표지 하나. original은 결과에 돌려주는 데이터의 표지다 */
interface PreparedMarker {
  readonly original: string
  readonly test: (clause: string, cleaned: string, compact: string) => boolean
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function prepareMarker(original: string): PreparedMarker {
  const symbol = STANDALONE_SYMBOLS.get(original)
  if (symbol !== undefined) return { original, test: (clause) => symbol.test(clause) }
  const pattern = PATTERN_MARKERS.get(original)
  if (pattern !== undefined) return { original, test: (_c, cleaned) => pattern.test(cleaned) }
  const compact = stripWhitespace(original)
  return { original, test: (_c, _cleaned, compactText) => compactText.includes(compact) }
}

// 어절 앞(바로 앞이 한글이 아님)에서만 맞추는 낱말 정규식
function wordPattern(word: string, suffix = '', flags = ''): RegExp {
  return new RegExp(`(?<![가-힣])${escapeRegExp(word)}${suffix}`, flags)
}

function prepareWordMarker(word: string): PreparedMarker {
  const pattern = wordPattern(word)
  return { original: word, test: (_c, cleaned) => pattern.test(cleaned) }
}

// 공백을 무시하고 맞추는 예외 정규식(«잊지 마»는 «잊지마»·«잊지  마»에도 맞는다)
function exceptionPattern(exception: string): RegExp {
  const chars = [...stripWhitespace(exception)].map(escapeRegExp)
  return new RegExp(chars.join('\\s*'), 'g')
}

// 예외 구간을 구분자로 바꾼 새 문자열을 돌려준다(«잊지 마세요»의 «마세요»가 표지로 잡히지 않도록)
function removePatterns(text: string, patterns: readonly RegExp[]): string {
  return patterns.reduce((acc, pattern) => acc.replace(pattern, EXCEPTION_SEPARATOR), text)
}

function judgeWith(data: NegationData): ProhibitionJudge {
  const markers = [...data.markers.map(prepareMarker), ...data.wordMarkers.map(prepareWordMarker)]
  const exceptions = [
    ...data.wordExceptions.map((word) =>
      wordPattern(word, `(?![${WORD_EXCEPTION_BLOCKERS}])`, 'g'),
    ),
    ...data.exceptions.map(exceptionPattern),
    DOUBLE_NEGATION,
  ]
  return (clause) => {
    const cleaned = removePatterns(clause, exceptions)
    const compact = stripWhitespace(cleaned)
    const found = markers.find((marker) => marker.test(clause, cleaned, compact))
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
