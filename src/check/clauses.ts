// 구절 나누기·조사 제거 토큰·구절 짝짓기 (금지 표현·숫자 비교의 구절 단위)
// 순수 함수만 둔다: AI·네트워크·시각을 쓰지 않고 입력을 바꾸지 않는다

/**
 * 구절의 금지 여부 판정 함수.
 * 판정 결과는 boolean 하나로 둔다(판정 불가 상태를 따로 두지 않는다).
 * 예외 패턴(«잊지 마» 등)도 판정 함수가 금지 아님(false)으로 돌려주면 된다.
 */
export type ProhibitionJudge = (clause: string) => boolean

export interface ClausePair {
  readonly left: string
  readonly right: string
}

export interface ClausePairing {
  /** 짝지은 구절. 왼쪽 구절 순서대로 */
  readonly pairs: readonly ClausePair[]
  /** 동점 후보의 금지 여부가 달라 짝을 정하지 못한 왼쪽 구절 */
  readonly ambiguous: readonly string[]
  /** 짝이 없는 왼쪽 구절 */
  readonly unpairedLeft: readonly string[]
  /** 짝이 없는 오른쪽 구절 */
  readonly unpairedRight: readonly string[]
}

// 구분자: «,»·«/»·«;». 숫자 사이의 «,»·«/»(«1,000»·«1/2»)는 숫자 표기라 나누지 않는다
const SEPARATOR = /;|(?<!\d)[,/]|[,/](?!\d)/
const CONNECTIVE = '그리고'

/**
 * 문장을 구절로 나눈다. 빈 구절은 버린다.
 * 알려진 한계: 어절 끝 «고»는 연결 어미인지 따지지 않고 나눈다(«최고 »·«참고 » 뒤에서도 나뉜다).
 */
export function splitClauses(sentence: string): string[] {
  return sentence.split(SEPARATOR).flatMap(splitByWords)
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

interface ScoreSelection {
  readonly matched: readonly MatchedPair[]
  readonly ambiguous: ReadonlySet<number>
  readonly restLeft: readonly Item[]
  readonly restRight: readonly Item[]
}

/**
 * 왼쪽·오른쪽 구절을 짝짓는다.
 * 1) 공유 토큰 수로 1:1 짝을 고른다(selectByScore).
 * 2) 남은 구절끼리 같은 순서로 짝짓는다(공유 토큰이 없는 구절 포함).
 * 3) 그래도 남은 구절은 unpairedLeft·unpairedRight로 돌려준다.
 */
export function pairClauses(
  left: readonly string[],
  right: readonly string[],
  isProhibited: ProhibitionJudge,
): ClausePairing {
  const toItem = (text: string, index: number): Item => ({
    index,
    text,
    tokens: tokens(text),
    prohibited: isProhibited(text),
  })
  const leftItems = left.map(toItem)
  const { matched, ambiguous, restLeft, restRight } = selectByScore(leftItems, right.map(toItem))
  const ordered = pairInOrder(restLeft, restRight)

  return {
    pairs: [...matched, ...ordered]
      .sort((a, b) => a.left.index - b.left.index)
      .map((pair) => ({ left: pair.left.text, right: pair.right.text })),
    ambiguous: leftItems.filter((x) => ambiguous.has(x.index)).map((x) => x.text),
    unpairedLeft: restLeft.slice(restRight.length).map((x) => x.text),
    unpairedRight: restRight.slice(restLeft.length).map((x) => x.text),
  }
}

/**
 * 공유 토큰 수가 0보다 큰 후보를 점수 내림차순(같으면 왼쪽·오른쪽 순서가 빠른 쪽)으로 1:1로 고른다.
 * 고를 때 남은 후보 중 같은 점수의 상대 후보가 둘 이상이고 그 금지 여부가 서로 다르면
 * 그 왼쪽 구절을 ambiguous로 둔다. 오른쪽 후보끼리 갈리면 왼쪽만 소비하고(오른쪽 후보는 다른 짝에 쓰일 수 있다),
 * 왼쪽 후보끼리 갈리면 그 오른쪽 구절도 소비한다(오른쪽 구절에는 대응 지시가 있으므로 짝 없음으로 두지 않는다).
 */
function selectByScore(leftItems: readonly Item[], rightItems: readonly Item[]): ScoreSelection {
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
  const ambiguous = new Set<number>()

  for (const { left: l, right: r, score } of candidates) {
    if (usedLeft.has(l.index) || usedRight.has(r.index)) continue
    const rightTies = rightItems.filter((x) => !usedRight.has(x.index) && scoreOf(l, x) === score)
    const leftTies = leftItems.filter((x) => !usedLeft.has(x.index) && scoreOf(x, r) === score)
    usedLeft.add(l.index)
    if (differs(rightTies)) {
      ambiguous.add(l.index)
      continue
    }
    usedRight.add(r.index)
    if (differs(leftTies)) ambiguous.add(l.index)
    else matched.push({ left: l, right: r })
  }

  return {
    matched,
    ambiguous,
    restLeft: leftItems.filter((x) => !usedLeft.has(x.index)),
    restRight: rightItems.filter((x) => !usedRight.has(x.index)),
  }
}

// 남은 구절끼리 같은 순서로 짝짓는다
function pairInOrder(restLeft: readonly Item[], restRight: readonly Item[]): MatchedPair[] {
  return restLeft.flatMap((l, k) => {
    const r = restRight[k]
    return r === undefined ? [] : [{ left: l, right: r }]
  })
}

// 두 구절이 공유하는 토큰 수
function shared(a: Item, b: Item): number {
  return a.tokens.filter((token) => b.tokens.includes(token)).length
}

// 후보들의 금지 여부가 서로 다른가
function differs(items: readonly Item[]): boolean {
  return new Set(items.map((x) => x.prohibited)).size > 1
}
