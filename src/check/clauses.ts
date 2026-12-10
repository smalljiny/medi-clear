// 구절 나누기·조사 제거 토큰·구절 짝짓기 (금지 표현·숫자 비교의 구절 단위)
// 순수 함수만 둔다: AI·네트워크·시각을 쓰지 않고 입력을 바꾸지 않는다
import { isProhibition } from './negation.ts'

/**
 * 구절의 금지 여부 판정 함수.
 * 판정 결과는 boolean 하나로 둔다(판정 불가 상태를 따로 두지 않는다).
 * 예외 패턴(«잊지 마» 등)도 판정 함수가 금지 아님(false)으로 돌려주면 된다.
 */
export type IsProhibited = (clause: string) => boolean

export interface ClausePair {
  readonly left: string
  readonly right: string
}

/** 짝을 정하지 못한 판단 하나: 그 판단의 왼쪽 구절과 짝 없이 소비된 오른쪽 구절(각각 원래 순서) */
export interface AmbiguousGroup {
  readonly left: readonly string[]
  /** 오른쪽 동점 후보가 갈려 오른쪽 구절을 소비하지 않았으면 빈 목록 */
  readonly right: readonly string[]
}

export interface ClausePairing {
  /** 짝지은 구절. 왼쪽 구절 순서대로 */
  readonly pairs: readonly ClausePair[]
  /** 동점 후보의 금지 여부가 달라 짝을 정하지 못한 왼쪽 구절 */
  readonly ambiguous: readonly string[]
  /**
   * 짝을 정하지 못한 판단별 묶음. 첫 왼쪽 구절 순서대로.
   * ambiguous 구절의 숫자를 판단 단위로 대조할 때 쓴다(right가 빈 묶음은 대조할 상대가 없다)
   */
  readonly ambiguousGroups: readonly AmbiguousGroup[]
  /** 짝이 없는 왼쪽 구절 */
  readonly unpairedLeft: readonly string[]
  /** 짝이 없는 오른쪽 구절 */
  readonly unpairedRight: readonly string[]
}

// 구분자: «,»·«/»·«;». 숫자 사이의 «,»·«/»(«1,000»·«1/2»)는 숫자 표기라 나누지 않는다
// 문장 끝(spec §3.3 개정, G19): «.»·«?»·«!»(연달아 쓴 것 포함)는 뒤에 공백이나 글 끝이 올 때만 나눈다
// («38.5»·«Dr.Kim»은 나누지 않는다). 중국어 «。»는 보통 뒤에 공백을 두지 않으므로 항상 나눈다.
// 문장 끝 부호는 구절에 남기지 않는다(토큰·금지 판정은 부호와 무관하다)
const SENTENCE_END = /[.?!]+(?=\s|$)|。/
const SEPARATOR = /;|(?<!\d)[,/]|[,/](?!\d)/
const CONNECTIVE = '그리고'

/** 번들 금지 표지 목록으로 판정한 금지 여부(splitClauses의 기본 판정) */
const bundledIsProhibited: IsProhibited = (clause) => isProhibition(clause).kind === 'prohibited'

/**
 * 구절 하나와 그 구절의 금지 여부 불명 표시.
 * `uncertain`: 서술어가 분명하지 않은 구절(isPredicateless: «짠 음식»·«샤워 오케이»·«마사지»·«3일간 샤워»)이
 * 같은 문장의 금지 구절 또는 불명 구절 바로 앞에 있는데 합치지 않은 경우.
 * 술어를 함께 쓰는 나열인지(금지) 허용 서술어를 쓴 구절인지(허용) 구조로 가릴 수 없으므로 금지 여부를 단정하지 않는다
 */
export interface ClauseUnit {
  readonly text: string
  readonly uncertain: boolean
}

/**
 * 문장을 구절로 나눈다. 빈 구절은 버린다.
 * 술어를 함께 쓰는 나열(«음주, 흡연 금지»)은 맨 명사구를 같은 문장의 뒤 구절에 «, »로 이어 붙여 한 구절로 둔다
 * (isBareNounPhrase). 뒤 구절의 금지 여부는 `isProhibited`로 판정한다(기본은 번들 금지 표지 목록).
 * 문장 끝을 넘어서는 붙이지 않는다.
 * 알려진 한계: 어절 끝 «고»는 연결 어미인지 따지지 않고 나눈다(«최고 »·«참고 » 뒤에서도 나뉜다).
 */
export function splitClauses(
  sentence: string,
  isProhibited: IsProhibited = bundledIsProhibited,
): string[] {
  return splitClauseUnits(sentence, isProhibited).map((unit) => unit.text)
}

/** splitClauses와 같이 나누고 구절마다 금지 여부 불명 표시(ClauseUnit.uncertain)를 단다 */
export function splitClauseUnits(
  sentence: string,
  isProhibited: IsProhibited = bundledIsProhibited,
): ClauseUnit[] {
  return sentence
    .split(SENTENCE_END)
    .flatMap((part) => mergeBareNouns(part.split(SEPARATOR).flatMap(splitByWords), isProhibited))
}

// 맨 명사구를 뒤 구절 앞에 붙인다. 뒤 구절(이미 붙인 것 포함)이 금지일 때만 붙인다:
// 허용을 함께 쓰는 나열(«샤워, 목욕 가능»)은 나눠도 맨 명사구가 허용으로 판정되므로 반전이 숨지 않는다.
// 합치지 않은 구절이 금지 구절이나 불명 구절 바로 앞에 있고 서술어가 분명하지 않으면(isPredicateless)
// 금지 여부 불명으로 표시한다. 불명은 앞으로 전파된다(«음주, 뜨거운 사우나, 흡연 금지»의 «음주»도 불명).
// 마지막 구절은 붙일 곳이 없으므로 그대로 둔다
function mergeBareNouns(clauses: readonly string[], isProhibited: IsProhibited): ClauseUnit[] {
  // 뒤에서부터 본다. reversed[last]가 지금 구절 바로 뒤의 구절(이미 붙인 것 포함)이다
  const reversed: ClauseUnit[] = []
  for (const clause of [...clauses].reverse()) {
    const next = reversed.at(-1)
    const nextProhibited = next !== undefined && isProhibited(next.text)
    if (next !== undefined && nextProhibited && isBareNounPhrase(clause)) {
      reversed[reversed.length - 1] = { text: `${clause}, ${next.text}`, uncertain: false }
    } else {
      const nextRisky = nextProhibited || next?.uncertain === true
      const uncertain = nextRisky && isPredicateless(clause) && !isProhibited(clause)
      reversed.push({ text: clause, uncertain })
    }
  }
  return reversed.reverse()
}

/** 짝 하나의 금지 여부 비교 결과: 같음·반전·불명(한쪽이라도 금지 여부 불명 구절) */
export type PairProhibitionVerdict = 'same' | 'reversed' | 'uncertain'

/** 금지 여부 불명 구절의 텍스트 집합(왼쪽·오른쪽 따로) */
export interface UncertainClauses {
  readonly left: ReadonlySet<string>
  readonly right: ReadonlySet<string>
}

/** 불명 표시가 붙은 구절 텍스트 집합 */
export function uncertainTexts(units: readonly ClauseUnit[]): ReadonlySet<string> {
  return new Set(units.filter((unit) => unit.uncertain).map((unit) => unit.text))
}

/**
 * 짝의 금지 여부를 비교한다. 한쪽이라도 금지 여부 불명 구절이면 상대의 금지 여부와 관계없이 불명이다
 * (불명 구절은 술어를 함께 쓰는 나열이면 금지, 허용 서술어 «오케이»·«자유»를 쓴 구절이면 허용이라 단정할 수 없다).
 * 그 밖에는 금지 여부가 다르면 반전이다
 */
export function comparePairProhibition(
  pair: ClausePair,
  prohibited: IsProhibited,
  uncertain: UncertainClauses,
): PairProhibitionVerdict {
  if (uncertain.left.has(pair.left) || uncertain.right.has(pair.right)) return 'uncertain'
  return prohibited(pair.left) === prohibited(pair.right) ? 'same' : 'reversed'
}

// 서술어가 분명한 어절 끝(종결·연결 어미). 일반 명사 끝음절과 겹치기 쉬운 한 글자 끝(«지»·«면»·«자»·«라»·«다»·«음»)은
// 넣지 않는다(«마사지»·«라면»·«과자»·«콜라»·«사이다»·«얼음»은 서술어가 아니다).
// «고»는 구절 나누기(splitByWords)가 연결 어미로 보고 나누는 끝이므로 같은 기준으로 서술어로 본다.
// 명사형 «하기»(«무리한 운동하기»)와 선택 나열 «거나»(«상처를 긁거나, 문지르지 마세요»)는
// 뒤 금지 술어를 함께 쓰는 나열일 수 있으므로 넣지 않는다.
// 조건·대조 어미와 «있음»·«없음»·«좋음»·«돼»는 두 글자 이상(또는 명사와 겹치지 않는 글자)만 넣는다(«라면»은 명사)
const VERBAL_ENDINGS = [
  '요',
  '니다',
  '시오',
  '한다',
  '된다',
  '는다',
  '고',
  '며',
  '면서',
  '어서',
  '아서',
  '해서',
  '해도',
  '어도',
  '아도',
  '셔도',
  '돼도',
  '되도',
  '함',
  '됨',
  '돼',
  '지만',
  '으나',
  '는데',
  '은데',
  '으면',
  '하면',
  '되면',
  '이면',
  '나면',
  '우면',
  '프면',
  '르면',
  '시면',
  '지면',
  '기면',
  '리면',
  '오면',
  '있음',
  '없음',
  '좋음',
]
// 서술어 구실을 하는 단독 어절(«산책할 것»의 «것»)
const VERBAL_WORDS = new Set(['것'])

/**
 * 서술어가 분명하지 않은 구절인가(금지 구절·불명 구절 바로 앞에서 불명으로 표시할 후보).
 * - 숫자로 시작하지 않는 어절이 하나 이상 있다(«1회 2정»처럼 숫자·단위만 있는 구절은 활동이 없으므로 제외)
 * - 어느 어절에도 허용·금지를 말하는 서술성 낱말(STANCE_NOUNS)이 없다. 행위 명사(«섭취»·«복용»·«사용» 등)는
 *   «카페인 섭취, 음주 금지»처럼 술어를 함께 쓰는 나열의 항목일 수 있으므로 서술어로 치지 않는다
 * - 마지막 어절이 서술어 어미(VERBAL_ENDINGS)로 끝나지 않고 «것»이 아니다
 * 예: «짠 음식»·«샤워 오케이»·«물 많이»·«마사지»·«콜라»·«3일간 샤워». 아님: «샤워하세요»·«물을 많이 드시고»·«샤워 가능»
 */
function isPredicateless(clause: string): boolean {
  const words = clause.split(/\s+/).filter((word) => word.length > 0)
  const last = words.at(-1)
  if (last === undefined || !words.some((word) => !/^\p{Nd}/u.test(word))) return false
  if (words.some((word) => STANCE_NOUNS.some((noun) => word.includes(noun)))) return false
  return !VERBAL_WORDS.has(last) && !VERBAL_ENDINGS.some((ending) => last.endsWith(ending))
}

// «기»·«나»로 끝나는 어절(«달리기»·«사우나»)은 명사로 보되, 금지 표지 «말기»와 연결 어미 «거나»·«으나»는 서술어로 본다
const PREDICATE_ENDINGS = new Set([...'다요음함됨임것고지면서라오게며니데까죠자야해돼줘'])
const PREDICATE_WORD_ENDINGS = ['말기', '거나', '으나']
// 허용·금지를 말하는 서술성 낱말(«샤워 가능»·«음주 금지»·«산책 권장»)
const STANCE_NOUNS = [
  '금지',
  '금물',
  '금함',
  '허용',
  '가능',
  '불가',
  '괜찮',
  '필요',
  '권장',
  '권고',
  '추천',
  '주의',
  '조심',
  '자제',
  '제한',
  '삼가',
  '피하',
  '피함',
]
// 허용·금지를 말하지 않는 행위 명사(«약 복용»·«카페인 섭취»)
const ACTION_NOUNS = [
  '중지',
  '중단',
  '유지',
  '지속',
  '계속',
  '시작',
  '복용',
  '투약',
  '투여',
  '사용',
  '섭취',
  '교체',
  '확인',
  '소독',
  '연락',
  '방문',
  '내원',
  '퇴원',
  '측정',
  '시행',
  '실시',
  '보관',
]
// 그 자체가 서술어 구실을 하는 낱말(메모 약식 표기 «샤워 가능»·«약 복용»). 어절에 들어 있으면 맨 명사구가 아니다
const PREDICATE_NOUNS = [...STANCE_NOUNS, ...ACTION_NOUNS]
// 부정 부사(«샤워 안»·«음주 못»)
const NEGATIVE_ADVERBS = new Set(['안', '못'])

// 나열 끝 어절에 붙는 조사. 받침 조건: true = 받침 뒤, false = 받침 없는 글자 뒤, undefined = 어느 쪽이든
// «하고»(연결 어미 «샤워하고»와 구별 불가)·«이»·«가»(부사 «많이»·명사 끝 «정도가»와 구별 불가)는 넣지 않는다
const LIST_PARTICLES: readonly (readonly [string, boolean | undefined])[] = [
  ['이랑', true],
  ['랑', false],
  ['은', true],
  ['는', false],
  ['과', true],
  ['와', false],
  ['도', undefined],
]

// 한글 음절에 받침이 있는가
function hasFinalConsonant(syllable: string): boolean {
  return ((syllable.codePointAt(0) ?? 0) - 0xac00) % 28 !== 0
}

// 어절 끝의 나열 조사를 뗀 줄기. 조사로 끝나지 않으면(받침 조건이 틀린 경우 포함, «오케이») undefined
function stripListParticle(word: string): string | undefined {
  for (const [particle, afterConsonant] of LIST_PARTICLES) {
    const stem = word.slice(0, -particle.length)
    if (!word.endsWith(particle) || stem.length === 0) continue
    if (afterConsonant === undefined || hasFinalConsonant(stem.slice(-1)) === afterConsonant) {
      return stem
    }
  }
  return undefined
}

/**
 * 술어 없이 명사만 나열한 구절(맨 명사구)인가. 구조로 좁힌다(허용 서술어 «오케이»·«자유»·«무방»을 삼키지 않도록):
 * (a) 어절 하나이고 그 어절이 맨 명사 어절이다(«음주»·«달리기»·«흡연은»), 또는
 * (b) 어절이 둘 이상이면 마지막 어절이 나열 조사(«은·는·과·와·도·랑·이랑», 받침 조건 포함)로 끝나고
 *     조사를 뗀 줄기와 나머지 어절이 모두 맨 명사 어절이다(«짠 음식과»·«뜨거운 사우나는»).
 * 맨 명사 어절(isBareNounWord): 한글 음절로만 이루어지고(숫자·영문·기호 없음), 서술어·어미 끝 글자(PREDICATE_ENDINGS)나
 * «말기»·«거나»·«으나»로 끝나지 않으며(«달리기»·«사우나»는 허용), 서술성 낱말(PREDICATE_NOUNS)이 없고 «안»·«못»이 아니다.
 * 아님: «샤워 오케이»·«짠 음식»(조사 없는 여러 어절)·«샤워 가능»·«1회 2정»·«샤워하지 말고»
 */
export function isBareNounPhrase(clause: string): boolean {
  const words = clause.split(/\s+/).filter((word) => word.length > 0)
  const last = words.at(-1)
  if (last === undefined) return false
  if (words.length === 1) return isBareNounWord(last)
  const stem = stripListParticle(last)
  return stem !== undefined && [...words.slice(0, -1), stem].every(isBareNounWord)
}

function isBareNounWord(word: string): boolean {
  if (!/^[가-힣]+$/.test(word) || NEGATIVE_ADVERBS.has(word)) return false
  if (PREDICATE_ENDINGS.has(word.slice(-1))) return false
  if (PREDICATE_WORD_ENDINGS.some((ending) => word.endsWith(ending))) return false
  return !PREDICATE_NOUNS.some((noun) => word.includes(noun))
}

// 어절 단위로 «그리고»와 어절 끝 연결 어미 «고»(뒤에 어절이 이어질 때)에서 나눈다
function splitByWords(part: string): string[] {
  const words = part
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  const clauses: string[][] = []
  let current: string[] = []
  words.forEach((word, index) => {
    if (word !== CONNECTIVE) current.push(word)
    const hasNext = index < words.length - 1
    if (word === CONNECTIVE || (hasNext && word.endsWith('고'))) {
      clauses.push(current)
      current = []
    }
  })
  clauses.push(current)
  return clauses.filter((clause) => clause.length > 0).map((clause) => clause.join(' '))
}

// 어절 끝에서 자르는 조사·어미. 가장 긴 것부터 맞춰 더 맞는 것이 없을 때까지 반복해서 자른다
// («샤워하지마세요» → 샤워하지 → 샤워). 금지형과 허용형(«마시지 마세요»·«마시세요»)이 같은 어간이 되어야
// 금지 여부가 짝짓기 점수에 섞이지 않는다
const SUFFIXES = [
  '하면서',
  '하세요',
  '드세요',
  '마세요',
  '으세요',
  '하지',
  '하고',
  '하면',
  '하기',
  '하는',
  '해도',
  '해야',
  '말고',
  '세요',
  '에서',
  '으로',
  '에게',
  '까지',
  '부터',
  '은',
  '는',
  '이',
  '가',
  '을',
  '를',
  '에',
  '와',
  '과',
  '도',
  '만',
  '로',
  '고',
  '면',
  '지',
  '으',
  '한',
  '할',
  '해',
].sort((a, b) => b.length - a.length)

// 구절 사이에 흔히 공유되어 짝짓기를 흐리는 낱말(기간·빈도·금지/허용 서술어 등)
const STOPWORDS = new Set([
  '동안',
  '하루',
  '매일',
  '금지',
  '말기',
  '허용',
  '이상',
  '이내',
  '이후',
  '정도',
  '됩니다',
  '안됩니다',
  '됨',
])

// 숫자·영문·한글 묶음. 숫자 바로 뒤의 영문·한글 묶음은 단위로 보고 버린다
const RUN = /(\d+)|([A-Za-z]+)|([가-힣]+)/g

/** 구절에서 비교용 토큰(조사 제거한 두 글자 이상 한글, 소문자 영문)을 등장 순서대로 중복 없이 뽑는다 */
export function tokens(clause: string): string[] {
  const found = clause.split(/[\s,/;.]+/).flatMap(wordTokens)
  return [...new Set(found)]
}

function wordTokens(word: string): string[] {
  const result: string[] = []
  let afterDigit = false
  for (const [, digits, latin, hangul] of word.matchAll(RUN)) {
    if (digits === undefined && !afterDigit) {
      const token = latin !== undefined ? latinToken(latin) : hangulToken(hangul ?? '')
      if (token !== null) result.push(token)
    }
    afterDigit = digits !== undefined
  }
  return result
}

function latinToken(latin: string): string | null {
  // 한 글자 영문(«X» 금지 기호 등)은 토큰으로 보지 않는다
  return latin.length >= 2 ? latin.toLowerCase() : null
}

function hangulToken(hangul: string): string | null {
  if (STOPWORDS.has(hangul)) return null
  const stem = stripSuffixes(hangul)
  return stem.length >= 2 && !STOPWORDS.has(stem) ? stem : null
}

// 맞는 조사·어미가 없을 때까지 어절 끝을 자른다
function stripSuffixes(word: string): string {
  const suffix = SUFFIXES.find((candidate) => word.endsWith(candidate))
  return suffix === undefined ? word : stripSuffixes(word.slice(0, -suffix.length))
}

// 짝짓기 계산용 구절 정보(원래 위치·토큰·금지 여부)
interface Item {
  readonly index: number
  readonly text: string
  readonly tokens: readonly string[]
  readonly prohibited: boolean
}

interface MatchedPair {
  readonly left: Item
  readonly right: Item
}

// 짝을 정하지 못한 판단 하나(왼쪽 구절과 짝 없이 소비한 오른쪽 구절)
interface ItemGroup {
  readonly left: readonly Item[]
  readonly right: readonly Item[]
}

// 짝짓기 단계의 결과: 고른 짝, 짝을 정하지 못한 판단 묶음, 다음 단계로 넘길 남은 구절
interface Selection {
  readonly matched: readonly MatchedPair[]
  readonly groups: readonly ItemGroup[]
  readonly restLeft: readonly Item[]
  readonly restRight: readonly Item[]
}

/**
 * 왼쪽·오른쪽 구절을 짝짓는다.
 * 1) 공유 토큰 수로 1:1 짝을 고른다(selectByScore).
 * 2) 남은 구절끼리 같은 순서로 짝짓는다(공유 토큰이 없는 구절 포함).
 *    순서로 짝지을 구절이 양쪽 모두 2개 이상이고 왼쪽 금지 여부가 섞여 있으며 양쪽 금지 구절 수가 같으면
 *    짝짓지 않고 ambiguous로 둔다(G16). 금지 구절 수가 다르면 어떻게 짝지어도 반전이 생기므로 순서로 짝짓는다.
 * 3) 그래도 남은 구절은 unpairedLeft·unpairedRight로 돌려준다.
 * 1)·2)에서 짝을 정하지 못한 판단마다 왼쪽·오른쪽 구절 묶음을 ambiguousGroups로 돌려준다.
 */
export function pairClauses(
  left: readonly string[],
  right: readonly string[],
  isProhibited: IsProhibited,
): ClausePairing {
  const toItem = (text: string, index: number): Item => ({
    index,
    text,
    tokens: tokens(text),
    prohibited: isProhibited(text),
  })
  const leftItems = left.map(toItem)
  const byScore = selectByScore(leftItems, right.map(toItem))
  const ordered = pairInOrder(byScore.restLeft, byScore.restRight)
  // 묶음은 첫 왼쪽 구절 위치 순서로 둔다(묶음의 왼쪽 구절은 1개 이상이고 원래 순서다)
  const firstIndex = (group: ItemGroup): number => group.left[0]?.index ?? 0
  const groups = [...byScore.groups, ...ordered.groups].sort(
    (a, b) => firstIndex(a) - firstIndex(b),
  )
  const ambiguousIndexes = new Set(groups.flatMap((group) => group.left.map((x) => x.index)))
  const texts = (items: readonly Item[]): string[] => items.map((x) => x.text)

  return {
    pairs: [...byScore.matched, ...ordered.matched]
      .sort((a, b) => a.left.index - b.left.index)
      .map((pair) => ({ left: pair.left.text, right: pair.right.text })),
    ambiguous: texts(leftItems.filter((x) => ambiguousIndexes.has(x.index))),
    ambiguousGroups: groups.map((group) => ({
      left: texts(group.left),
      right: texts(group.right),
    })),
    unpairedLeft: texts(ordered.restLeft),
    unpairedRight: texts(ordered.restRight),
  }
}

/**
 * 공유 토큰 수가 0보다 큰 후보를 점수 내림차순(같으면 왼쪽·오른쪽 순서가 빠른 쪽)으로 1:1로 고른다.
 * 고를 때 남은 후보 중 같은 점수의 상대 후보가 둘 이상이고 그 금지 여부가 서로 다르면
 * 그 왼쪽 구절을 ambiguous로 둔다. 오른쪽 후보끼리 갈리면 왼쪽만 소비하고(오른쪽 후보는 다른 짝에 쓰일 수 있다),
 * 왼쪽 후보끼리 갈리면 그 오른쪽 구절도 소비한다(오른쪽 구절에는 대응 지시가 있으므로 짝 없음으로 두지 않는다).
 */
function selectByScore(leftItems: readonly Item[], rightItems: readonly Item[]): Selection {
  // 점수 표를 한 번만 계산한다(index는 각 목록 안의 위치와 같다)
  const scores = leftItems.map((l) => rightItems.map((r) => shared(l, r)))
  const scoreOf = (l: Item, r: Item): number => scores[l.index]?.[r.index] ?? 0
  const candidates = leftItems
    .flatMap((l) => rightItems.map((r) => ({ left: l, right: r, score: scoreOf(l, r) })))
    .filter((candidate) => candidate.score > 0)
    .sort(
      (a, b) => b.score - a.score || a.left.index - b.left.index || a.right.index - b.right.index,
    )

  const usedLeft = new Set<number>()
  const usedRight = new Set<number>()
  const matched: MatchedPair[] = []
  const groups: ItemGroup[] = []

  for (const { left: l, right: r, score } of candidates) {
    if (usedLeft.has(l.index) || usedRight.has(r.index)) continue
    const rightTies = rightItems.filter((x) => !usedRight.has(x.index) && scoreOf(l, x) === score)
    const leftTies = leftItems.filter((x) => !usedLeft.has(x.index) && scoreOf(x, r) === score)
    usedLeft.add(l.index)
    if (differs(rightTies)) {
      groups.push({ left: [l], right: [] })
      continue
    }
    usedRight.add(r.index)
    if (differs(leftTies)) groups.push({ left: [l], right: [r] })
    else matched.push({ left: l, right: r })
  }

  return {
    matched,
    groups,
    restLeft: leftItems.filter((x) => !usedLeft.has(x.index)),
    restRight: rightItems.filter((x) => !usedRight.has(x.index)),
  }
}

/**
 * 남은 구절끼리 같은 순서로 짝짓는다.
 * 순서로 짝지을 구절이 왼쪽·오른쪽 모두 2개 이상이고, 왼쪽 구절의 금지 여부가 섞여 있고,
 * 왼쪽·오른쪽의 금지 구절 수가 같으면 순서가 지시 대응을 보장하지 못하므로
 * («라면 금지, 사과 허용» ↔ «사과 금지, 라면 허용») 짝짓지 않는다.
 * 그 왼쪽 구절은 ambiguous로 두고, 짝지을 오른쪽 구절은 소비한다(G16).
 * 금지 구절 수가 다르면 어떻게 짝지어도 반전이 생기므로 순서대로 짝지어 반전을 드러낸다(G16 수정).
 */
function pairInOrder(restLeft: readonly Item[], restRight: readonly Item[]): Selection {
  const count = Math.min(restLeft.length, restRight.length)
  const lefts = restLeft.slice(0, count)
  const rights = restRight.slice(0, count)
  const rest = { restLeft: restLeft.slice(count), restRight: restRight.slice(count) }
  if (count >= 2 && differs(lefts) && prohibitedCount(lefts) === prohibitedCount(rights)) {
    return { matched: [], groups: [{ left: lefts, right: rights }], ...rest }
  }
  // lefts·rights는 같은 길이(count)로 잘랐으므로 rights[k]는 항상 있다
  const matched = lefts.map((l, k) => ({ left: l, right: rights[k] as Item }))
  return { matched, groups: [], ...rest }
}

// 두 구절이 공유하는 토큰 수
function shared(a: Item, b: Item): number {
  return a.tokens.filter((token) => b.tokens.includes(token)).length
}

// 금지 구절 수
function prohibitedCount(items: readonly Item[]): number {
  return items.filter((x) => x.prohibited).length
}

// 후보들의 금지 여부가 서로 다른가
function differs(items: readonly Item[]): boolean {
  return new Set(items.map((x) => x.prohibited)).size > 1
}
