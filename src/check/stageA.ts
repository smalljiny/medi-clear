// 단계 A 문장 규칙(spec §3.3): 메모 근거 문장 하나를 근거 메모 줄과 비교한다.
// R1(근거 줄 없음)·R2m(숫자, 양방향 구절 짝)·R3m(금지 표현 반전)·Y7(짝 모호·짝 없는 구절)·EXC(검사 불가).
// AI·네트워크·시간에 의존하지 않는 순수 함수이며 입력을 바꾸지 않는다.
import type { CheckResult, Reason, Sentence } from '../domain/index.ts'
import { phraseText } from '../phrases/index.ts'
import { type ClausePair, type ClausePairing, pairClauses, splitClauses } from './clauses.ts'
import { isProhibition, type ProhibitionJudge, type ProhibitionResult } from './negation.ts'
import { extractKo, type KoExtraction, sameByCategory } from './numbers.ts'
import { guardRule, statusOf } from './state.ts'

/** 검사에 쓰는 바깥 의존성(테스트에서 바꿔 끼울 수 있다) */
export interface StageAOptions {
  /** 구절 금지 여부 판정. 기본은 번들 금지 표지 목록 */
  readonly judge?: ProhibitionJudge
  /** 검수 문장 코드의 한국어 문장. 기본은 phraseText('ko', code) */
  readonly phraseKo?: (code: string) => string | undefined
}

// 사용자에게 보이는 사유 문구
const Y7_AMBIGUOUS = '지시 대응 불명확 — 확인 필요'
const Y7_UNPAIRED = '지시 누락·추가 의심 — 확인 필요'
const EXC_NUMBERS = '숫자 비교 불가 (R2m)'
const EXC_NEGATION = '금지 표현 비교 불가 (R3m)'
const Y7_AMBIGUOUS_REASON: Reason = { rule: 'Y7', message: Y7_AMBIGUOUS }
const Y7_UNPAIRED_REASON: Reason = { rule: 'Y7', message: Y7_UNPAIRED }
const EXC_NUMBERS_REASON: Reason = { rule: 'EXC', message: EXC_NUMBERS }

/** 메모 근거 문장의 비교 재료: 최종 한국어 구절·근거 메모 구절의 짝과 구절별 금지 판정 */
interface Comparison {
  readonly pairing: ClausePairing
  /** 구절별 판정(같은 구절은 한 번만 판정한다) */
  readonly judge: ProhibitionJudge
  readonly prohibited: (clause: string) => boolean
}

/**
 * 문장 하나의 단계 A 결과를 만든다.
 * `memo` 근거가 아닌(`checked`·`prescription`) 문장은 메모와 비교하지 않으므로 사유가 없다.
 * 메모 줄은 `memo.split('\n')`의 0부터 센 인덱스다(G2).
 */
export function checkSentenceA(
  sentence: Sentence,
  memo: string,
  options: StageAOptions = {},
): CheckResult {
  const reasons = memoReasons(sentence, memo, options)
  return {
    target: { kind: 'sentence', id: sentence.id },
    status: statusOf(reasons, sentence.kind),
    reasons,
  }
}

function memoReasons(sentence: Sentence, memo: string, options: StageAOptions): Reason[] {
  const { evidence } = sentence
  if (evidence.type !== 'memo') return []
  const memoLines = memo.split('\n')
  const r1 = guardRule('R1', () => r1Reasons(evidence.lines, memoLines))
  // 근거 줄이 없거나 틀리면 비교할 메모가 없으므로 R1만 남긴다
  if (r1.length > 0) return r1

  const judge = cachedJudge(options.judge ?? isProhibition)
  const prohibited = (clause: string): boolean => judge(clause).kind === 'prohibited'
  // 비교 재료는 한 번만 만들고, 규칙마다 guardRule 안에서 꺼낸다(만들다 던지면 규칙마다 EXC)
  const compare = memoize(
    (): Comparison => ({
      pairing: pairClauses(
        splitClauses(finalKo(sentence, options)),
        evidence.lines.flatMap((line) => splitClauses(memoLines[line] ?? '')),
        prohibited,
      ),
      judge,
      prohibited,
    }),
  )
  return dedupe([
    ...guardRule('R2m', () => r2mReasons(compare())),
    ...guardRule('R3m', () => r3mReasons(compare())),
    ...guardRule('Y7', () => y7Reasons(compare())),
  ])
}

// 구절별 판정 결과를 기억하는 판정 함수(던지면 기억하지 않고 그대로 던진다)
function cachedJudge(judge: ProhibitionJudge): ProhibitionJudge {
  const cache = new Map<string, ProhibitionResult>()
  return (clause) => {
    const hit = cache.get(clause)
    if (hit !== undefined) return hit
    const result = judge(clause)
    cache.set(clause, result)
    return result
  }
}

type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown }

// 처음 부를 때 한 번만 계산하고 값 또는 던진 오류를 기억한다(이후 호출은 같은 값을 돌려주거나 같은 오류를 던진다)
function memoize<T>(fn: () => T): () => T {
  let outcome: Outcome<T> | undefined
  return () => {
    if (outcome === undefined) {
      try {
        outcome = { ok: true, value: fn() }
      } catch (error) {
        outcome = { ok: false, error }
      }
    }
    if (!outcome.ok) throw outcome.error
    return outcome.value
  }
}

/** 검사할 최종 한국어(G3): 코드로 치환된 검수 문장은 코드의 한국어 문장, 없으면 sentence.ko */
function finalKo(sentence: Sentence, options: StageAOptions): string {
  if (sentence.kind !== 'phrase' || sentence.code === undefined) return sentence.ko
  const lookup = options.phraseKo ?? ((code: string) => phraseText('ko', code))
  return lookup(sentence.code) ?? sentence.ko
}

// R1: 근거 줄이 없음, 범위 밖 인덱스, 빈 줄·공백만 있는 줄(G2)
function r1Reasons(lines: readonly number[], memoLines: readonly string[]): Reason[] {
  if (lines.length === 0) return [{ rule: 'R1', message: '근거 메모 줄 없음 — 내용 추가 의심' }]
  return lines.flatMap((line): Reason[] => {
    const text = memoLines[line]
    if (text === undefined) return [{ rule: 'R1', message: `존재하지 않는 메모 줄 (${line})` }]
    if (text.trim() === '') return [{ rule: 'R1', message: `빈 메모 줄 (${line})` }]
    return []
  })
}

// R2m: 짝마다 항목별 다중집합 + 등장 순서로 양방향 비교(G17), 짝 없는 최종 구절의 숫자는 빨강.
// 정규화 불가 숫자는 정규화된 숫자 비교를 막지 않고 EXC를 함께 더한다
function r2mReasons({ pairing }: Comparison): Reason[] {
  const fromPairs = pairing.pairs.flatMap(comparePairNumbers)
  const fromUnpaired = pairing.unpairedLeft.flatMap((clause): Reason[] => {
    const extraction = extractKo(clause)
    if (!hasNumbers(extraction)) return []
    return [
      { rule: 'R2m', message: `메모에 없는 숫자 — «${clause}»` },
      ...unparsableReasons(extraction.unparsable),
    ]
  })
  return [...fromPairs, ...fromUnpaired]
}

// 숫자(정규화 불가 포함)가 하나라도 있는가
function hasNumbers({ items, unparsable }: KoExtraction): boolean {
  return items.length > 0 || unparsable.length > 0
}

function unparsableReasons(unparsable: readonly string[]): Reason[] {
  return unparsable.length > 0 ? [EXC_NUMBERS_REASON] : []
}

function comparePairNumbers({ left, right }: ClausePair): Reason[] {
  const final = extractKo(left)
  const memo = extractKo(right)
  const mismatch: Reason[] = sameByCategory(memo.items, final.items)
    ? []
    : [{ rule: 'R2m', message: `숫자 다름 — 메모 «${right}» ↔ «${left}»` }]
  return [...mismatch, ...unparsableReasons([...final.unparsable, ...memo.unparsable])]
}

// R3m: 짝의 금지 여부가 다르면 빨강, 짝 없는 최종 구절에 금지 표지가 있으면 빨강.
// 판정할 수 없는 구절(데이터 오류)이 하나라도 있으면 조용히 통과시키지 않고 EXC로 바꾼다
function r3mReasons({ pairing, judge, prohibited }: Comparison): Reason[] {
  const clauses = [
    ...pairing.pairs.flatMap((pair) => [pair.left, pair.right]),
    ...pairing.unpairedLeft,
  ]
  if (clauses.some((clause) => judge(clause).kind === 'undeterminable')) {
    return [{ rule: 'EXC', message: EXC_NEGATION }]
  }
  const reversed = pairing.pairs
    .filter((pair) => prohibited(pair.left) !== prohibited(pair.right))
    .map(
      (pair): Reason => ({
        rule: 'R3m',
        message: `금지 표현 반전 — 메모 «${pair.right}» ↔ «${pair.left}»`,
      }),
    )
  const added = pairing.unpairedLeft
    .filter(prohibited)
    .map((clause): Reason => ({ rule: 'R3m', message: `메모에 없는 금지 지시 — «${clause}»` }))
  return [...reversed, ...added]
}

// Y7: 짝을 정하지 못한 최종 구절, 금지 표지·숫자가 없는 짝 없는 최종 구절
function y7Reasons({ pairing, judge }: Comparison): Reason[] {
  return [
    ...(pairing.ambiguous.length > 0 ? [Y7_AMBIGUOUS_REASON] : []),
    ...(pairing.unpairedLeft.some((clause) => isPlainClause(clause, judge(clause)))
      ? [Y7_UNPAIRED_REASON]
      : []),
  ]
}

// 금지 표지도 숫자(정규화 불가 포함)도 없는 구절인가. 판정 불가 구절은 R3m의 EXC가 맡는다
function isPlainClause(clause: string, judged: ProhibitionResult): boolean {
  return judged.kind === 'allowed' && !hasNumbers(extractKo(clause))
}

// 같은 규칙·문구의 사유는 하나만 남긴다(등장 순서 유지)
function dedupe(reasons: readonly Reason[]): Reason[] {
  const seen = new Set<string>()
  return reasons.filter((reason) => {
    const key = `${reason.rule}\u0000${reason.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
