// 단계 A 규칙(spec §3.3).
// 문장: 메모 근거 문장 하나를 근거 메모 줄과 비교한다.
//   R1(근거 줄 없음)·R2m(숫자, 양방향 구절 짝)·R3m(금지 표현 반전)·Y7(짝 모호·짝 없는 구절)·EXC(검사 불가).
// 약 표 행: R4(원문 대조)·Y1(빈 칸)·Y2(범위 밖)·Y3(시간 칸)·Y4(사전에 없는 성분)·Y6(자유 용법)·EXC.
// AI·네트워크·시간에 의존하지 않는 순수 함수이며 입력을 바꾸지 않는다.
import type { CheckResult, Reason, Sentence } from '../domain/index.ts'
import type { Medication } from '../domain/medication.ts'
import { type IngredientLookupResult, lookupIngredient, phraseText } from '../phrases/index.ts'
import {
  type ClausePairing,
  comparePairProhibition,
  pairClauses,
  splitClauseUnits,
  type UncertainClauses,
  uncertainTexts,
} from './clauses.ts'
import {
  cachedJudge,
  isProhibition,
  type ProhibitionJudge,
  type ProhibitionResult,
} from './negation.ts'
import {
  extractKo,
  extractKoClauses,
  extractKoWithUnits,
  hasNumbers,
  type KoUnit,
  type KoUnitItem,
  type NumberCategory,
  normalizeDigits,
  sameByCategory,
} from './numbers.ts'
import { isStageBReason } from './stageB.ts'
import {
  type CheckState,
  dedupeReasons as dedupe,
  guardRule,
  isBlank,
  memoize,
  statusOf,
  syncSentences,
} from './state.ts'

/** 검사에 쓰는 바깥 의존성(테스트에서 바꿔 끼울 수 있다) */
export interface StageAOptions {
  /** 구절 금지 여부 판정. 기본은 번들 금지 표지 목록 */
  readonly judge?: ProhibitionJudge
  /** 검수 문장 코드의 한국어 문장. 기본은 phraseText('ko', code) */
  readonly phraseKo?: (code: string) => string | undefined
  /** 약 표 행의 성분 사전 조회. 기본은 번들 사전의 lookupIngredient */
  readonly lookupIngredient?: (med: Medication) => IngredientLookupResult
}

// 사용자에게 보이는 사유 문구
const Y7_AMBIGUOUS = '지시 대응 불명확 — 확인 필요'
const Y7_UNPAIRED = '지시 누락·추가 의심 — 확인 필요'
const Y7_UNCERTAIN = '나열의 금지 여부 불명 — 확인 필요'
const EXC_NUMBERS = '숫자 비교 불가 (R2m)'
const EXC_NEGATION = '금지 표현 비교 불가 (R3m)'
const Y7_AMBIGUOUS_REASON: Reason = { rule: 'Y7', message: Y7_AMBIGUOUS }
const Y7_UNPAIRED_REASON: Reason = { rule: 'Y7', message: Y7_UNPAIRED }
// 금지 여부 불명 구절(조사 없는 명사 나열)과 허용 구절의 짝
const Y7_UNCERTAIN_REASON: Reason = { rule: 'Y7', message: Y7_UNCERTAIN }
const EXC_NUMBERS_REASON: Reason = { rule: 'EXC', message: EXC_NUMBERS }
const EXC_NO_SOURCE_REASON: Reason = { rule: 'EXC', message: '원문 없음 — R4 검사 못 함' }
const EXC_R4_NUMBERS_REASON: Reason = { rule: 'EXC', message: '숫자 비교 불가 (R4)' }
const Y4_REASON: Reason = { rule: 'Y4', message: '사전에 없는 성분 — 확인 필요' }
const Y6_REASON: Reason = { rule: 'Y6', message: '자유 용법 문장' }

/** 메모 근거 문장의 비교 재료: 최종 한국어 구절·근거 메모 구절의 짝과 구절별 금지 판정 */
interface Comparison {
  readonly pairing: ClausePairing
  /** 구절별 판정(같은 구절은 한 번만 판정한다) */
  readonly judge: ProhibitionJudge
  readonly prohibited: (clause: string) => boolean
  /** 금지 여부 불명 구절(왼쪽 = 최종 한국어, 오른쪽 = 메모) */
  readonly uncertain: UncertainClauses
}

/**
 * 상태 전체를 단계 A로 판정한다(spec §3.1). 입력을 바꾸지 않는다.
 * 먼저 같은 검수 문장을 합치고(`removed` 문장은 합치기에서 뺀다), 남은 모든 문장과 모든 약 표 행을 판정한다.
 * 결과는 같은 대상끼리 교체한다(G4): `state.results`는 남은 모든 문장(`removed` 포함)과 모든 약 표 행의
 * 전체 목록이고, 합쳐져 빠진 문장처럼 사라진 대상의 이전 결과는 남지 않는다.
 * 반환 `results`는 `removed` 문장을 뺀 목록이다.
 * 문장의 단계 A 사유는 이번 판정으로 바꾸고, free 문장의 기존 단계 B 사유(field translated·backTranslated)는
 * 번역문이 그대로이므로 단계 A 사유 뒤에 남겨 등급을 다시 매긴다(G5, recheck와 같은 방식).
 */
export function checkStageA(
  state: CheckState,
  options: StageAOptions = {},
): { state: CheckState; results: CheckResult[] } {
  const removedIds = new Set(state.removed.map((entry) => entry.id))
  const sentences = mergeCheckedSentences(state.sentences, removedIds)
  const sentenceResults = sentences.map((sentence) =>
    sentenceResult(
      sentence,
      checkSentenceA(sentence, state.input.memo, options).reasons,
      keptStageBReasons(sentence),
    ),
  )
  const medResults = state.input.meds.map((med, index) => checkMedA(med, index, options))
  const visibleSentenceResults = sentenceResults.filter(
    (result) => result.target.kind === 'sentence' && !removedIds.has(result.target.id),
  )
  return {
    state: {
      ...state,
      sentences: syncSentences(sentences, sentenceResults),
      results: [...sentenceResults, ...medResults],
    },
    results: [...visibleSentenceResults, ...medResults],
  }
}

/** free 문장의 기존 단계 B 사유(검수 문장은 번역 검사를 하지 않으므로 없음) */
export function keptStageBReasons(sentence: Sentence): Reason[] {
  return sentence.kind === 'free' ? sentence.reasons.filter(isStageBReason) : []
}

/** 단계 A 사유 뒤에 단계 B 사유를 붙여 문장 결과를 만들고 등급을 매긴다(G5) */
export function sentenceResult(
  sentence: Sentence,
  stageA: readonly Reason[],
  stageB: readonly Reason[],
): CheckResult {
  const reasons = [...stageA, ...stageB]
  return {
    target: { kind: 'sentence', id: sentence.id },
    status: statusOf(reasons, sentence.kind),
    reasons,
  }
}

// 같은 검수 문장 합치기: 같은 code의 memo 근거 문장이 있는 checked 근거 문장을 뺀다.
// removed 문장은 합치기에서 뺀다(removed memo 문장은 짝으로 쓰지 않고, removed checked 문장은 지우지 않는다).
// 체크 표시는 input.checkedCodes로 정하므로 checkedCodes는 건드리지 않는다
function mergeCheckedSentences(
  sentences: readonly Sentence[],
  removedIds: ReadonlySet<string>,
): Sentence[] {
  const memoCodes = new Set(
    sentences.flatMap((sentence) =>
      sentence.evidence.type === 'memo' &&
      sentence.code !== undefined &&
      !removedIds.has(sentence.id)
        ? [sentence.code]
        : [],
    ),
  )
  return sentences.filter(
    (sentence) =>
      sentence.evidence.type !== 'checked' ||
      removedIds.has(sentence.id) ||
      !memoCodes.has(sentence.evidence.code),
  )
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
  const compare = memoize((): Comparison => {
    const finalUnits = splitClauseUnits(finalKo(sentence, options), prohibited)
    const memoUnits = evidence.lines.flatMap((line) =>
      splitClauseUnits(memoLines[line] ?? '', prohibited),
    )
    const texts = (units: typeof finalUnits): string[] => units.map((unit) => unit.text)
    return {
      pairing: pairClauses(texts(finalUnits), texts(memoUnits), prohibited),
      judge,
      prohibited,
      uncertain: { left: uncertainTexts(finalUnits), right: uncertainTexts(memoUnits) },
    }
  })
  return dedupe([
    ...guardRule('R2m', () => r2mReasons(compare())),
    ...guardRule('R3m', () => r3mReasons(compare())),
    ...guardRule('Y7', () => y7Reasons(compare())),
  ])
}

/** 검사할 최종 한국어(G3): 코드로 치환된 검수 문장은 코드의 한국어 문장, 없으면 sentence.ko */
function finalKo(sentence: Sentence, options: StageAOptions): string {
  if (sentence.kind !== 'phrase' || sentence.code === undefined) return sentence.ko
  return phraseKoLookup(options)(sentence.code) ?? sentence.ko
}

/** 검수 문장 코드의 한국어 문장 조회(G3). options.phraseKo가 없으면 번들 문장 틀을 쓴다 */
export function phraseKoLookup(options: StageAOptions): (code: string) => string | undefined {
  return options.phraseKo ?? ((code: string) => phraseText('ko', code))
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
// 짝을 정하지 못한 최종 구절(ambiguous)은 판단 묶음마다 그 구절들과 짝 없이 소비된 메모 구절들을 각각 순서대로 이어
// 짝과 같은 비교로 대조한다(숫자가 뒤바뀐 지시를 Y7만으로 넘기지 않는다).
// 소비된 메모 구절이 없는 묶음(메모 쪽 동점 후보가 갈림)은 대조할 상대가 없으므로 Y7만 남긴다.
// 정규화 불가 숫자는 정규화된 숫자 비교를 막지 않고 EXC를 함께 더한다
function r2mReasons({ pairing }: Comparison): Reason[] {
  const fromPairs = pairing.pairs.flatMap(({ left, right }) =>
    compareNumbers([left], [right], `숫자 다름 — 메모 «${right}» ↔ «${left}»`),
  )
  const fromAmbiguous = pairing.ambiguousGroups
    .filter((group) => group.right.length > 0)
    .flatMap(({ left, right }) =>
      compareNumbers(
        left,
        right,
        `숫자 다름 — 짝을 정하지 못한 구절 메모 «${right.join(' / ')}» ↔ «${left.join(' / ')}»`,
      ),
    )
  const fromUnpaired = pairing.unpairedLeft.flatMap((clause): Reason[] => {
    const extraction = extractKo(clause)
    if (!hasNumbers(extraction)) return []
    return [
      { rule: 'R2m', message: `메모에 없는 숫자 — «${clause}»` },
      ...unparsableReasons(extraction.unparsable),
    ]
  })
  return [...fromPairs, ...fromAmbiguous, ...fromUnpaired]
}

function unparsableReasons(unparsable: readonly string[]): Reason[] {
  return unparsable.length > 0 ? [EXC_NUMBERS_REASON] : []
}

// 최종 구절들과 메모 구절들의 숫자를 각각 구절 순서대로 이어 비교한다(메모 «기타»는 값만 같아도 인정)
function compareNumbers(
  finalClauses: readonly string[],
  memoClauses: readonly string[],
  message: string,
): Reason[] {
  const final = extractKoClauses(finalClauses)
  const memo = extractKoClauses(memoClauses)
  const mismatch: Reason[] = sameByCategory(memo.items, final.items)
    ? []
    : [{ rule: 'R2m', message }]
  return [...mismatch, ...unparsableReasons([...final.unparsable, ...memo.unparsable])]
}

// R3m: 짝의 금지 여부가 다르면 빨강, 짝 없는 최종 구절에 금지 표지가 있으면 빨강.
// 한쪽이라도 금지 여부 불명 구절이면 상대와 관계없이 Y7(comparePairProhibition).
// 판정할 수 없는 구절(데이터 오류)이 하나라도 있으면 조용히 통과시키지 않고 EXC로 바꾼다
function r3mReasons({ pairing, judge, prohibited, uncertain }: Comparison): Reason[] {
  const clauses = [
    ...pairing.pairs.flatMap((pair) => [pair.left, pair.right]),
    ...pairing.unpairedLeft,
  ]
  if (clauses.some((clause) => judge(clause).kind === 'undeterminable')) {
    return [{ rule: 'EXC', message: EXC_NEGATION }]
  }
  const verdict = (pair: (typeof pairing.pairs)[number]) =>
    comparePairProhibition(pair, prohibited, uncertain)
  const reversed = pairing.pairs
    .filter((pair) => verdict(pair) === 'reversed')
    .map(
      (pair): Reason => ({
        rule: 'R3m',
        message: `금지 표현 반전 — 메모 «${pair.right}» ↔ «${pair.left}»`,
      }),
    )
  const unclear = pairing.pairs.some((pair) => verdict(pair) === 'uncertain')
    ? [Y7_UNCERTAIN_REASON]
    : []
  const added = pairing.unpairedLeft
    .filter(prohibited)
    .map((clause): Reason => ({ rule: 'R3m', message: `메모에 없는 금지 지시 — «${clause}»` }))
  return [...reversed, ...added, ...unclear]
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

// ── 약 표 행 ───────────────────────────────────────────────

// R4로 원문과 대조하는 숫자 필드, 사용자에게 보이는 칸 이름, 근거로 인정하는 원문 항목.
// 일수는 단위 «일»(«일분» 포함)인 기간만 근거다. 기간은 환산하지 않는다(«2주»는 일수 14의 근거가 아니다, A-09).
// 1회량은 행의 단위 코드(unitCode)에 맞는 단위의 용량만 근거다(doseUnits)
type R4Field = 'dose' | 'frequency' | 'days'
const R4_FIELDS: readonly (readonly [R4Field, string, NumberCategory])[] = [
  ['dose', '1회량', 'dose'],
  ['frequency', '횟수', 'count'],
  ['days', '일수', 'duration'],
]

// 단위 코드(처방 모듈의 TAB·CAP·ML·PACK) → 원문에서 그 코드로 읽히는 한국어 단위(numbers.ts KoUnit, 소문자)
const UNIT_CODE_KO_UNITS: Readonly<Record<string, readonly KoUnit[]>> = {
  TAB: ['정', '알'],
  CAP: ['캡슐'],
  ML: ['ml'],
  PACK: ['포'],
}

// 필드별 근거 단위. undefined면 단위를 가리지 않는다(단위 코드가 비었거나 표에 없는 1회량, 횟수)
function evidenceUnits(field: R4Field, med: Medication): readonly KoUnit[] | undefined {
  if (field === 'days') return ['일']
  if (field !== 'dose' || med.unitCode === undefined) return undefined
  return Object.hasOwn(UNIT_CODE_KO_UNITS, med.unitCode)
    ? UNIT_CODE_KO_UNITS[med.unitCode]
    : undefined
}

/** 원문 항목이 그 필드의 근거인가. 단위 없는 «기타» 숫자는 어느 필드에든 인정한다 */
function isEvidence(
  item: KoUnitItem,
  category: NumberCategory,
  units: readonly KoUnit[] | undefined,
): boolean {
  if (item.category === 'other') return true
  if (item.category !== category) return false
  return units === undefined || (item.unit !== undefined && units.includes(item.unit))
}

// «1일 3회»·«1일 3번»·«1일 1~2회»의 «1일»(하루 기준 횟수 표기)은 일수의 근거가 아니므로 같은 길이의 공백으로 가린다
const PER_DAY_COUNT =
  /(?<![\d.])1\s*일(?=\s*\d+(?:\.\d+)?(?:\s*[~∼〜\-–]\s*\d+(?:\.\d+)?)?\s*(?:회|번))/gu
function maskPerDayCount(text: string): string {
  return normalizeDigits(text).replace(PER_DAY_COUNT, (match) => ' '.repeat(match.length))
}

// Y2 범위 표: [필드, 칸 이름, 최소, 최대, 자유 용법 약에도 적용하는가]
const Y2_RANGES = [
  ['frequency', '횟수', 1, 4, false],
  ['days', '일수', 1, 90, true],
] as const

/**
 * 약 표 행 하나의 단계 A 결과를 만든다. `index`는 `state.input.meds`의 위치다.
 * 규칙마다 guardRule로 감싸 한 규칙이 던져도 나머지 규칙은 판정한다.
 */
export function checkMedA(
  med: Medication,
  index: number,
  options: StageAOptions = {},
): CheckResult {
  const lookup = options.lookupIngredient ?? lookupIngredient
  const reasons = dedupe([
    ...guardRule('R4', () => r4Reasons(med)),
    ...guardRule('Y1', () => y1Reasons(med)),
    ...guardRule('Y2', () => y2Reasons(med)),
    ...guardRule('Y3', () => y3Reasons(med)),
    ...guardRule('Y4', () => y4Reasons(med, lookup)),
    ...guardRule('Y6', () => y6Reasons(med)),
  ])
  return { target: { kind: 'med', index }, status: statusOf(reasons, 'med'), reasons }
}

// R4: pdf·text 행의 1회량·횟수·일수 값이 원문 숫자에 있어야 한다.
// 의료진이 고친 필드(manualFields)는 빼고, 원문이 없으면 R4 대신 EXC(G13)
function r4Reasons(med: Medication): Reason[] {
  if (med.source === 'krcore') return []
  const targets = R4_FIELDS.filter(
    ([field]) => med[field] !== undefined && !med.manualFields.includes(field),
  )
  if (targets.length === 0) return []
  if (isBlank(med.sourceText)) return [EXC_NO_SOURCE_REASON]

  const { items, unparsable } = extractKoWithUnits(maskPerDayCount(med.sourceText ?? ''))
  // 시각·체온·날짜 항목은 어느 필드의 근거도 아니다
  const missing = targets.flatMap(([field, label, category]): Reason[] => {
    const value = med[field]
    const units = evidenceUnits(field, med)
    const found = items.some(
      (item) => isEvidence(item, category, units) && Number(item.value) === value,
    )
    if (found) return []
    return [{ rule: 'R4', message: `원문에 없는 숫자 — ${label} ${value}`, field }]
  })
  // 정규화 불가 숫자가 그 값일 수 있으므로 빨강을 유지하고 검사 불가도 함께 알린다
  const exc = missing.length > 0 && unparsable.length > 0 ? [EXC_R4_NUMBERS_REASON] : []
  return [...missing, ...exc]
}

// Y1: 정기 약은 제품명·1회량·단위·횟수·일수·시간 칸, 자유 용법 약은 제품명·용법 문장이 비면 노랑
function y1Reasons(med: Medication): Reason[] {
  const checks: readonly (readonly [string, boolean])[] = [
    ['제품명', isBlank(med.productName)],
    ...(med.irregular
      ? ([['용법 문장', isBlank(med.freeText)]] as const)
      : ([
          ['1회량', med.dose === undefined],
          ['단위', isBlank(med.unitCode)],
          ['횟수', med.frequency === undefined],
          ['일수', med.days === undefined],
          ['시간 칸', med.slots.length === 0],
        ] as const)),
  ]
  const missing = checks.filter(([, empty]) => empty).map(([name]) => name)
  return missing.length > 0 ? [{ rule: 'Y1', message: `빈 칸 — ${missing.join(', ')}` }] : []
}

// Y2: 횟수 1~4 밖, 일수 1~90 밖. 자유 용법 약은 틀 밖 용법이므로 일수만 본다
function y2Reasons(med: Medication): Reason[] {
  return Y2_RANGES.flatMap(([field, label, min, max, forIrregular]): Reason[] => {
    const value = med[field]
    if (value === undefined || (med.irregular && !forIrregular)) return []
    if (value >= min && value <= max) return []
    return [{ rule: 'Y2', message: `${label} 범위 밖(${min}~${max}) — ${value}`, field }]
  })
}

// Y3: 정기 약의 시간 칸 수 ≠ 횟수, 같은 칸 중복, 기본 칸 배치(slotsDefaulted)
function y3Reasons(med: Medication): Reason[] {
  if (med.irregular) return []
  const names = med.slots.map((slot) => slot.slot)
  const messages = [
    med.frequency !== undefined && names.length !== med.frequency
      ? `시간 칸 수(${names.length}) ≠ 횟수(${med.frequency})`
      : undefined,
    new Set(names).size !== names.length ? '같은 시간 칸 중복' : undefined,
    med.slotsDefaulted === true ? '시간 칸 기본 배치 — 확인 필요' : undefined,
  ]
  return messages
    .filter((message): message is string => message !== undefined)
    .map((message): Reason => ({ rule: 'Y3', message }))
}

// Y4: 성분 사전에 없는 약
function y4Reasons(med: Medication, lookup: (med: Medication) => IngredientLookupResult): Reason[] {
  return lookup(med).found ? [] : [Y4_REASON]
}

// Y6: 틀에 맞지 않는 용법이라 자유 용법 문장으로 안내하는 약
function y6Reasons(med: Medication): Reason[] {
  return med.irregular ? [Y6_REASON] : []
}
