// 단계 B 규칙(spec §3.3·§3.4): free 문장 하나를 번역문·역번역과 비교한다.
//   R2t(번역문 숫자 다중집합)·R2b(역번역 구절별 숫자 순서)·R3b(역번역 구절별 금지 표현)·
//   Y7(짝 모호·짝 없는 구절)·Y5(번역·역번역 실패)·EXC(검사 불가).
// 단계 B 사유는 field "translated" | "backTranslated"를 달아 단계 A 사유와 구분한다(G5).
// AI·네트워크·시간에 의존하지 않는 순수 함수이며 입력을 바꾸지 않는다.
import type { CheckResult, Lang, Reason, Sentence } from '../domain/index.ts'
import {
  type ClausePairing,
  comparePairProhibition,
  pairClauses,
  splitClauseUnits,
  type UncertainClauses,
  uncertainTexts,
} from './clauses.ts'
import { cachedJudge, isProhibition, type ProhibitionJudge } from './negation.ts'
import {
  extractForeignValues,
  extractKo,
  extractKoClauses,
  hasNumbers,
  type KoExtraction,
  type KoItem,
  sameByCategory,
} from './numbers.ts'
import {
  type CheckState,
  dedupeReasons as dedupe,
  guardRule,
  isBlank,
  memoize,
  statusOf,
  syncSentence,
  upsertResults,
} from './state.ts'

/** 검사에 쓰는 바깥 의존성(테스트에서 바꿔 끼울 수 있다) */
export interface StageBOptions {
  /** 구절 금지 여부 판정. 기본은 번들 금지 표지 목록 */
  readonly judge?: ProhibitionJudge
}

type StageBField = 'translated' | 'backTranslated'
const STAGE_B_FIELDS: ReadonlySet<string> = new Set<StageBField>(['translated', 'backTranslated'])

/** 단계 B가 더한 사유인가(field translated·backTranslated, G5) */
export function isStageBReason(reason: Reason): boolean {
  return reason.field !== undefined && STAGE_B_FIELDS.has(reason.field)
}

// 사용자에게 보이는 사유 문구
const Y5_BACK: Reason = {
  rule: 'Y5',
  message: '역번역 없음 — 금지 표현·숫자 순서 검사 못 함',
  field: 'backTranslated',
}
/** 번역문이 없을 때의 Y5 사유(recheck가 번역을 지울 때도 쓴다, G6) */
export const Y5_FORWARD: Reason = {
  rule: 'Y5',
  message: '번역 없음 — 다시 번역 필요',
  field: 'translated',
}
const Y7_AMBIGUOUS: Reason = {
  rule: 'Y7',
  message: '지시 대응 불명확 — 확인 필요',
  field: 'backTranslated',
}
const Y7_UNPAIRED: Reason = {
  rule: 'Y7',
  message: '지시 누락·추가 의심 — 확인 필요',
  field: 'backTranslated',
}
// 금지 여부 불명 구절(조사 없는 명사 나열)과 허용 구절의 짝
const Y7_UNCERTAIN: Reason = {
  rule: 'Y7',
  message: '나열의 금지 여부 불명 — 확인 필요',
  field: 'backTranslated',
}
const EXC_R2T: Reason = { rule: 'EXC', message: '숫자 비교 불가 (R2t)', field: 'translated' }
const EXC_R2B: Reason = { rule: 'EXC', message: '숫자 비교 불가 (R2b)', field: 'backTranslated' }
const EXC_R3B: Reason = {
  rule: 'EXC',
  message: '금지 표현 비교 불가 (R3b)',
  field: 'backTranslated',
}

/**
 * free 문장 하나를 `translateState`에 따라 단계 B로 판정한다(spec §3.4). 입력을 바꾸지 않는다.
 * - `ok`: R2t·R2b·R3b(+Y7). 번역문이 없으면 `forwardFailed`, 역번역이 없으면 `backFailed`처럼 다룬다
 * - `backFailed`: R2t만 + Y5
 * - `forwardFailed`: 검사 없음 + Y5
 * - `notNeeded`, free가 아닌 문장, 없는 `sentenceId`: 상태 그대로, `results: []`
 * 문장의 기존 사유 중 단계 B 사유(field translated·backTranslated)만 새 사유로 바꾸고 단계 A 사유는 남긴다(G5).
 */
export function checkStageB(
  state: CheckState,
  sentenceId: string,
  options: StageBOptions = {},
): { state: CheckState; results: CheckResult[] } {
  const sentence = state.sentences.find((s) => s.id === sentenceId)
  if (
    sentence === undefined ||
    sentence.kind !== 'free' ||
    sentence.translateState === 'notNeeded'
  ) {
    return { state, results: [] }
  }
  const kept = sentence.reasons.filter((reason) => !isStageBReason(reason))
  const reasons = [...kept, ...stageBReasons(sentence, state.input.lang, options)]
  const result: CheckResult = {
    target: { kind: 'sentence', id: sentence.id },
    status: statusOf(reasons, sentence.kind),
    reasons,
  }
  return {
    state: {
      ...state,
      sentences: state.sentences.map((s) => syncSentence(s, result)),
      results: upsertResults(state.results, [result]),
    },
    results: [result],
  }
}

// translateState와 있는 글에 따라 실행할 검사를 고른다
function stageBReasons(sentence: Sentence, lang: Lang, options: StageBOptions): Reason[] {
  const { ko, translated, backTranslated, translateState } = sentence
  // 빈 글·공백만 있는 글은 없는 글로 본다(검사 없이 통과시키지 않는다)
  if (translateState === 'forwardFailed' || isBlank(translated)) return [Y5_FORWARD]
  const r2t = guardRule('R2t', () => r2tReasons(ko, translated, lang), 'translated')
  if (translateState === 'backFailed' || isBlank(backTranslated)) return [...r2t, Y5_BACK]
  const judge = cachedJudge(options.judge ?? isProhibition)
  const prohibited = (clause: string): boolean => judge(clause).kind === 'prohibited'
  // 짝은 한 번만 만든다. 만들다 던지면 R2b·R3b 모두 EXC가 된다
  const split = memoize(() => {
    const koUnits = splitClauseUnits(ko, prohibited)
    const backUnits = splitClauseUnits(backTranslated, prohibited)
    const uncertain: UncertainClauses = {
      left: uncertainTexts(koUnits),
      right: uncertainTexts(backUnits),
    }
    const texts = (units: typeof koUnits): string[] => units.map((unit) => unit.text)
    return { pairing: pairClauses(texts(koUnits), texts(backUnits), prohibited), uncertain }
  })
  const pair = (): ClausePairing => split().pairing
  return dedupe([
    ...r2t,
    ...guardRule('R2b', () => r2bReasons(pair()), 'backTranslated'),
    ...guardRule(
      'R3b',
      () => r3bReasons(pair(), judge, prohibited, split().uncertain),
      'backTranslated',
    ),
  ])
}

// ── R2t ───────────────────────────────────────────────────

// R2t: 최종 한국어 값 다중집합 ↔ 번역문 값 다중집합(순서 무시).
// 정규화 불가 숫자는 나머지 숫자 비교를 막지 않고 EXC를 함께 더한다(단계 A R2m과 같은 방식)
function r2tReasons(ko: string, translated: string, lang: Lang): Reason[] {
  const koSide = extractKo(ko)
  const foreign = extractForeignValues(translated, lang)
  const koValues = koSide.items.flatMap(expandKoItem)
  const required = foreign.values.flatMap(expandValue)
  const optional = foreign.optional.flatMap(expandValue)
  const mismatch: Reason[] = sameWithOptional(koValues, required, optional)
    ? []
    : [
        {
          rule: 'R2t',
          message: `번역문 숫자 다름 — «${ko}» ↔ «${translated}»`,
          field: 'translated',
        },
      ]
  const unparsable = koSide.unparsable.length + foreign.unparsable.length > 0
  return [...mismatch, ...(unparsable ? [EXC_R2T] : [])]
}

const CLOCK_VALUE = /^(\d{2}):(\d{2})$/

// 시각 값 HH:MM은 시·분 숫자로 펼친다(분이 00이면 시만, G15)
function expandValue(value: string): string[] {
  const clock = CLOCK_VALUE.exec(value)
  if (clock === null) return [value]
  const [, hour = '', minute = ''] = clock
  return minute === '00' ? [String(Number(hour))] : [String(Number(hour)), String(Number(minute))]
}

// 한국어 날짜 값 "월-일"은 외국어 쪽처럼 월·일 숫자로 펼친다
function expandKoItem(item: KoItem): string[] {
  return item.category === 'date' ? item.value.split('-') : expandValue(item.value)
}

/**
 * 한국어 값과 번역문 필수 값이 다중집합으로 같은가. 번역문 선택 값(zh 한자 一, G18)은
 * 필수 값을 맞추고 남은 한국어 값에 같은 값이 있으면 짝지어 소비하고, 없으면 버린다.
 */
function sameWithOptional(
  koValues: readonly string[],
  required: readonly string[],
  optional: readonly string[],
): boolean {
  const rest = [...koValues]
  const take = (value: string): boolean => {
    const at = rest.indexOf(value)
    if (at === -1) return false
    rest.splice(at, 1)
    return true
  }
  if (!required.every(take)) return false
  for (const value of optional) take(value)
  return rest.length === 0
}

// ── R2b ───────────────────────────────────────────────────

// R2b: 구절 짝마다 항목별 값 목록이 순서까지 같아야 한다. 숫자가 있는 짝 없는 구절은 빨강.
// 짝을 정하지 못한 구절(ambiguous)은 판단 묶음마다 그 왼쪽 구절들과 짝 없이 소비된 역번역 구절들을
// 각각 순서대로 이어 대조한다(값이 뒤바뀌면 R2t 다중집합으로는 보이지 않으므로).
// 소비된 역번역 구절이 없는 묶음(오른쪽 동점 후보가 갈림)은 대조할 상대가 없으므로 Y7만 남긴다
function r2bReasons(pairing: ClausePairing): Reason[] {
  const fromPairs = pairing.pairs.flatMap(({ left, right }): Reason[] =>
    compareR2b([left], [right], `역번역 숫자 다름 — «${left}» ↔ 역번역 «${right}»`),
  )
  const fromAmbiguous = pairing.ambiguousGroups
    .filter((group) => group.right.length > 0)
    .flatMap(({ left, right }) =>
      compareR2b(
        left,
        right,
        `역번역 숫자 다름 — 짝을 정하지 못한 구절 «${left.join(' / ')}» ↔ 역번역 «${right.join(' / ')}»`,
      ),
    )
  const unpaired = (clauses: readonly string[], label: string): Reason[] =>
    clauses.flatMap((clause): Reason[] => {
      const extraction = extractKo(clause)
      if (!hasNumbers(extraction)) return []
      return [r2b(`${label} — «${clause}»`), ...unparsableR2b(extraction)]
    })
  return [
    ...fromPairs,
    ...fromAmbiguous,
    ...unpaired(pairing.unpairedLeft, '역번역에 없는 숫자'),
    ...unpaired(pairing.unpairedRight, '역번역에 생긴 숫자'),
  ]
}

// 최종 한국어 구절들과 역번역 구절들의 숫자를 각각 구절 순서대로 이어 항목별 값 순서까지 비교한다
function compareR2b(
  finalClauses: readonly string[],
  backClauses: readonly string[],
  message: string,
): Reason[] {
  const final = extractKoClauses(finalClauses)
  const back = extractKoClauses(backClauses)
  // 한쪽에만 단위가 빠진 값(«38도» ↔ «38»)은 값이 같으면 인정한다
  const same = sameByCategory(final.items, back.items) || sameByCategory(back.items, final.items)
  return [...(same ? [] : [r2b(message)]), ...unparsableR2b(final, back)]
}

function r2b(message: string): Reason {
  return { rule: 'R2b', message, field: 'backTranslated' }
}

function unparsableR2b(...extractions: readonly KoExtraction[]): Reason[] {
  return extractions.some((extraction) => extraction.unparsable.length > 0) ? [EXC_R2B] : []
}

// ── R3b·Y7 ────────────────────────────────────────────────

// R3b: 짝의 금지 여부가 다르면 빨강, 금지 구절이 한쪽에만 남으면 빨강.
// 한쪽이라도 금지 여부 불명 구절이면 상대와 관계없이 Y7(comparePairProhibition).
// Y7: 짝을 정하지 못한 구절, 금지 표지·숫자가 없는 짝 없는 구절(양쪽 모두).
// 판정할 수 없는 구절이 하나라도 있으면 조용히 통과시키지 않고 EXC로 바꾼다
function r3bReasons(
  pairing: ClausePairing,
  judge: ProhibitionJudge,
  prohibited: (clause: string) => boolean,
  uncertain: UncertainClauses,
): Reason[] {
  const unpaired = [...pairing.unpairedLeft, ...pairing.unpairedRight]
  const clauses = [...pairing.pairs.flatMap((pair) => [pair.left, pair.right]), ...unpaired]
  if (clauses.some((clause) => judge(clause).kind === 'undeterminable')) return [EXC_R3B]
  const verdicts = pairing.pairs.map((pair) => ({
    pair,
    verdict: comparePairProhibition(pair, prohibited, uncertain),
  }))
  const reversed = verdicts
    .filter(({ verdict }) => verdict === 'reversed')
    .map(({ pair: { left, right } }) => r3b(`금지 표현 반전 — «${left}» ↔ 역번역 «${right}»`))
  const unclear = verdicts.some(({ verdict }) => verdict === 'uncertain') ? [Y7_UNCERTAIN] : []
  const lost = pairing.unpairedLeft
    .filter(prohibited)
    .map((clause) => r3b(`역번역에서 사라진 금지 지시 — «${clause}»`))
  const added = pairing.unpairedRight
    .filter(prohibited)
    .map((clause) => r3b(`역번역에 생긴 금지 지시 — «${clause}»`))
  const plain = unpaired.some((clause) => !prohibited(clause) && !hasNumbers(extractKo(clause)))
  return [
    ...reversed,
    ...lost,
    ...added,
    ...(pairing.ambiguous.length > 0 ? [Y7_AMBIGUOUS] : []),
    ...(plain ? [Y7_UNPAIRED] : []),
    ...unclear,
  ]
}

function r3b(message: string): Reason {
  return { rule: 'R3b', message, field: 'backTranslated' }
}
