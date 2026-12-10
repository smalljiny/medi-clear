// 확인 화면 B가 쓰는 순수 함수: 요약 수, 줄 확인, 메모 원문 표시, 잠금 조건 문구.
// 모든 함수는 입력을 바꾸지 않고 새 객체를 돌려준다
import { type CheckState, computeLock } from '../../check/index.ts'
import { dedupeReasons, statusOf } from '../../check/state.ts'
import type {
  BookletCheck,
  BookletInput,
  CheckResult,
  CheckTarget,
  Lang,
  LockReason,
  Medication,
  Reason,
  Sentence,
  Status,
} from '../../domain/index.ts'
import { SectionSchema } from '../../domain/index.ts'
import type { ApiErrorKind } from '../../pipeline/index.ts'
import { apiErrorMessage, strings } from '../strings.ko.ts'

const text = strings.confirm

/** 상단 요약 "확인 n/m · 빨강 k · 노랑 j"의 수 */
export interface ConfirmSummary {
  readonly confirmed: number
  readonly total: number
  readonly red: number
  readonly yellow: number
}

/** 줄 확인 결과: 새 state 또는 거절 이유 */
export type ConfirmOutcome = { readonly state: CheckState } | { readonly refused: string }

/** 확인 표의 문장 줄 하나: 문장과 상태 배지 상태·이유 목록 */
export interface SentenceRow {
  readonly sentence: Sentence
  readonly status: Status
  readonly reasons: readonly Reason[]
}

/** 메모 원문 칸 표시: 근거 문구와 "체크한 교육" 표시를 함께 달지 여부 */
export interface EvidenceLabel {
  readonly text: string
  readonly checked: boolean
}

/** 요약·잠금 문구가 세는 대상 하나(빼지 않은 문장 또는 약 표 행). 문장 행은 문장을 함께 담는다 */
type Row = {
  readonly target: CheckTarget
  readonly confirmed: boolean
  readonly status: Status
  readonly reasons: readonly Reason[]
} & ({ readonly kind: 'sentence'; readonly sentence: Sentence } | { readonly kind: 'med' })

const SEVERITY: Readonly<Record<Status, number>> = { pass: 0, phrase: 1, yellow: 2, red: 3 }

// 대상 하나의 키(src/check와 같은 모양)
function keyOf(target: CheckTarget): string {
  return target.kind === 'sentence' ? `sentence:${target.id}` : `med:${target.index}`
}

function worst(statuses: readonly Status[]): Status {
  return statuses.reduce<Status>(
    (acc, status) => (SEVERITY[status] > SEVERITY[acc] ? status : acc),
    'pass',
  )
}

// 빼지 않은 문장과 약 표 행. 상태는 자체 상태와 check.results 중 가장 높은 것(빨강을 숨기지 않는 쪽)
function rowsOf(state: CheckState, check: BookletCheck): Row[] {
  const removedIds = new Set(state.removed.map((entry) => entry.id))
  // 결과를 대상 키로 한 번만 묶어 행마다 전체 결과를 훑지 않는다
  const resultsByKey = check.results.reduce((map, result) => {
    const key = keyOf(result.target)
    return map.set(key, [...(map.get(key) ?? []), result])
  }, new Map<string, CheckResult[]>())
  const withResults = (target: CheckTarget, own: Status, ownReasons: readonly Reason[]) => {
    const matched = resultsByKey.get(keyOf(target)) ?? []
    return {
      status: worst([own, ...matched.map((result) => result.status)]),
      reasons: [...ownReasons, ...matched.flatMap((result) => result.reasons)],
    }
  }
  const sentences = state.sentences
    .filter((sentence) => !removedIds.has(sentence.id))
    .map((sentence): Row => {
      const target: CheckTarget = { kind: 'sentence', id: sentence.id }
      return {
        kind: 'sentence',
        sentence,
        target,
        confirmed: sentence.confirmed,
        ...withResults(target, sentence.status, sentence.reasons),
      }
    })
  const meds = state.input.meds.map((med, index): Row => {
    const target: CheckTarget = { kind: 'med', index }
    return { kind: 'med', target, confirmed: med.confirmed, ...withResults(target, 'pass', []) }
  })
  return [...sentences, ...meds]
}

/**
 * 확인 수·전체 수·빨강 수·노랑 수(m = 빼지 않은 문장 수 + 약 표 행 수).
 * 빨강 수(k)는 상태 배지 기준이라 DATA(문장 틀 없음) 빨강도 센다. 잠금 문구 "빨강 n개"(lockMessages)는
 * DATA를 빼고 세므로 두 수가 다를 수 있다(DATA는 "문장 틀 없음"으로 따로 보인다).
 * `check`는 화면이 그 렌더에서 계산한 `computeLock(state)` 결과를 넘긴다(생략하면 여기서 다시 계산한다).
 */
export function summarize(
  state: CheckState,
  check: BookletCheck = computeLock(state),
): ConfirmSummary {
  const rows = rowsOf(state, check)
  return {
    confirmed: rows.filter((row) => row.confirmed).length,
    total: rows.length,
    red: rows.filter((row) => row.status === 'red').length,
    yellow: rows.filter((row) => row.status === 'yellow').length,
  }
}

const SECTION_ORDER: readonly string[] = SectionSchema.options

/**
 * 확인 표에 보일 문장 줄: 빼지 않은 문장을 SectionSchema 순서로(같은 칸 안은 원래 순서).
 * 상태는 요약과 같은 기준(자체 상태와 결과 중 높은 것)이고, 같은 사유는 한 번만 담는다.
 * `check`는 화면이 그 렌더에서 계산한 `computeLock(state)` 결과를 넘긴다.
 */
export function sentenceRows(
  state: CheckState,
  check: BookletCheck = computeLock(state),
): SentenceRow[] {
  const rows = rowsOf(state, check).flatMap((row): SentenceRow[] =>
    row.kind === 'sentence'
      ? [{ sentence: row.sentence, status: row.status, reasons: dedupeReasons(row.reasons) }]
      : [],
  )
  const rank = (row: SentenceRow) => SECTION_ORDER.indexOf(row.sentence.section)
  // Array.prototype.sort는 안정 정렬이라 같은 칸의 원래 순서를 지킨다(lib이 ES2022라 toSorted 대신 복사 후 정렬)
  return [...rows].sort((a, b) => rank(a) - rank(b))
}

/** 약 표 행 하나: 행과 위치, 상태 배지 상태·이유 목록 */
export interface MedRow {
  readonly med: Medication
  readonly index: number
  readonly status: Status
  readonly reasons: readonly Reason[]
}

/**
 * 약 표에 보일 행(처방 순서). 상태는 요약과 같은 기준(check.results의 그 행 결과 중 높은 것)이고,
 * 같은 사유는 한 번만 담는다. `check`는 화면이 그 렌더에서 계산한 `computeLock(state)` 결과를 넘긴다.
 */
export function medRows(state: CheckState, check: BookletCheck = computeLock(state)): MedRow[] {
  return rowsOf(state, check).flatMap((row): MedRow[] => {
    if (row.kind !== 'med' || row.target.kind !== 'med') return []
    const { index } = row.target
    const med = state.input.meds[index]
    return med === undefined
      ? []
      : [{ med, index, status: row.status, reasons: dedupeReasons(row.reasons) }]
  })
}

/** 약 표 행 하나를 근거로 쓰는 문장(evidence가 그 행의 처방) */
export function medSentences(state: CheckState, index: number): Sentence[] {
  return state.sentences.filter(
    (sentence) => sentence.evidence.type === 'prescription' && sentence.evidence.medIndex === index,
  )
}

/**
 * 약 표 [고치기] 저장 뒤 다시 번역할 문장 id(P-6): 그 행을 근거로 쓰는 자유 용법(free) 문장 중
 * 번역이 지워진(forwardFailed) 것. `state`는 recheck(med)가 돌려준 state다
 */
export function medRetranslateIds(state: CheckState, index: number): string[] {
  return medSentences(state, index)
    .filter((sentence) => sentence.kind === 'free' && sentence.translateState === 'forwardFailed')
    .map((sentence) => sentence.id)
}

/** 약 표 행 아래에 보일 다시 번역 오류 문구: 그 행 근거 문장의 오류(같은 문구는 한 번) */
export function medErrorMessages(
  state: CheckState,
  index: number,
  errors: Readonly<Record<string, ApiErrorKind>>,
): string[] {
  const messages = medSentences(state, index).flatMap((sentence) => {
    const kind = errors[sentence.id]
    return kind === undefined ? [] : [apiErrorMessage(kind)]
  })
  return [...new Set(messages)]
}

// 두 확인 함수가 함께 쓰는 거절 판정: 없는(뺀) 대상, 잠금 빨강
function refusalOf(
  state: CheckState,
  check: BookletCheck,
  target: CheckTarget,
): string | undefined {
  const key = keyOf(target)
  const row = rowsOf(state, check).find((entry) => keyOf(entry.target) === key)
  if (row === undefined) return text.refusedNotFound
  if (row.reasons.some(isLockingRed)) return text.refusedRed
  return undefined
}

/**
 * 문장 하나를 확인한다. 잠금 빨강(DATA가 아닌 빨강 사유)·번역 실패(forwardFailed)·없는(뺀) 문장은 거절한다.
 * DATA 사유만 있는 빨강은 확인할 수 있다(출력은 missingTemplate 잠금이 계속 막는다).
 * `check`는 화면이 그 렌더에서 계산한 `computeLock(state)` 결과를 넘긴다.
 */
export function confirmSentence(
  state: CheckState,
  id: string,
  check: BookletCheck = computeLock(state),
): ConfirmOutcome {
  const refused = refusalOf(state, check, { kind: 'sentence', id })
  if (refused !== undefined) return { refused }
  const sentence = state.sentences.find((entry) => entry.id === id)
  if (sentence?.translateState === 'forwardFailed') return { refused: text.refusedForwardFailed }
  const sentences = state.sentences.map((entry) =>
    entry.id === id ? { ...entry, confirmed: true } : entry,
  )
  return { state: { ...state, sentences } }
}

/**
 * 약 표 행 하나를 확인한다. 잠금 빨강 행(P-7)·범위 밖 행은 거절한다.
 * 약 행은 뺄 수 없으므로 DATA 사유만 있는 행은 확인할 수 있어야 한다(출력은 missingTemplate 잠금이 막는다).
 * `check`는 화면이 그 렌더에서 계산한 `computeLock(state)` 결과를 넘긴다.
 */
export function confirmMed(
  state: CheckState,
  index: number,
  check: BookletCheck = computeLock(state),
): ConfirmOutcome {
  const refused = refusalOf(state, check, { kind: 'med', index })
  if (refused !== undefined) return { refused }
  const meds = state.input.meds.map((med, at) => (at === index ? { ...med, confirmed: true } : med))
  return { state: { ...state, input: { ...state.input, meds } } }
}

/** 메모 근거 줄(0부터)을 중복 없이 숫자 순서로. 메모 근거가 아니면 빈 목록 */
export function memoEvidenceLines(sentence: Sentence): number[] {
  if (sentence.evidence.type !== 'memo') return []
  return [...new Set(sentence.evidence.lines)].sort((a, b) => a - b)
}

/** 번역 또는 역번역에 실패한 문장인가([다시 시도] 대상) */
export function translateFailed(sentence: Sentence): boolean {
  return sentence.translateState === 'forwardFailed' || sentence.translateState === 'backFailed'
}

/**
 * 메모 원문 칸 문구. 줄 번호·행 번호는 화면과 같이 1부터 센다.
 * 메모 근거 줄은 정렬하고 중복을 없애며, 근거 줄이 없으면 "메모"만 보인다
 */
export function evidenceLabel(
  sentence: Sentence,
  input: Pick<BookletInput, 'memo' | 'checkedCodes'>,
): EvidenceLabel {
  const { evidence } = sentence
  if (evidence.type === 'checked') return { text: text.evidenceChecked, checked: false }
  if (evidence.type === 'prescription') {
    return { text: text.evidencePrescription(evidence.medIndex + 1), checked: false }
  }
  // 체크한 교육과 합쳐진 메모 문장은 "체크한 교육" 표시를 함께 단다
  const checked = sentence.code !== undefined && input.checkedCodes.includes(sentence.code)
  const lines = memoEvidenceLines(sentence)
  if (lines.length === 0) return { text: text.evidenceMemoNone, checked }
  const memoLines = input.memo.split('\n')
  const numbers = lines.map((line) => String(line + 1)).join('·')
  const body = lines.map((line) => memoLines[line] ?? '').join(' ')
  return { text: text.evidenceMemo(numbers, body), checked }
}

// 잠금(red)에 세는 사유: 빨강 등급이고 DATA가 아닌 것(computeLock과 같은 기준)
function isLockingRed(reason: Reason): boolean {
  return reason.rule !== 'DATA' && statusOf([reason], 'free') === 'red'
}

/**
 * 잠금 사유(lockReasons 순서)마다 남은 조건 문구. "빨강 n개"는 DATA가 아닌 빨강 사유가 있는 대상 수다.
 * `check`는 화면이 그 렌더에서 계산한 `computeLock(state)` 결과를 넘긴다.
 */
export function lockMessages(
  state: CheckState,
  check: BookletCheck = computeLock(state),
): string[] {
  const rows = rowsOf(state, check)
  const messages: Readonly<Record<LockReason, () => string>> = {
    unconfirmed: () => text.lockUnconfirmed(rows.filter((row) => !row.confirmed).length),
    red: () => text.lockRed(rows.filter((row) => row.reasons.some(isLockingRed)).length),
    noWardPhone: () => text.lockNoWardPhone,
    missingTemplate: () => text.lockMissingTemplate,
  }
  return check.lockReasons.map((reason) => messages[reason]())
}

// DATA 사유 문구 "문장 틀 없음 — <틀 ID>"(src/check/lock.ts)에서 틀 ID를 꺼낸다.
// 문구가 바뀌면 실제 computeLock 결과를 쓰는 통합 테스트가 깨진다
const DATA_ID = /—\s*(\S+)\s*$/

type PartName = keyof typeof text.partNames

function isPartName(value: string): value is PartName {
  return Object.hasOwn(text.partNames, value)
}

// 틀 ID 접두어(`<부분>:`)의 표시 이름. 알 수 없으면 선택 언어 이름
function partNameOf(id: string, lang: Lang): string {
  const prefix = id.split(':')[0] ?? ''
  return isPartName(prefix) ? text.partNames[prefix] : text.partNames[lang]
}

/** 데이터 오류 줄: 책자 단위 틀 누락(missingTemplates)과 DATA 사유의 틀 ID마다 한 줄(중복 없음) */
export function dataErrorLines(check: BookletCheck, lang: Lang): string[] {
  const fromResults = check.results.flatMap((result) =>
    result.reasons
      .filter((reason) => reason.rule === 'DATA')
      .map((reason) => DATA_ID.exec(reason.message)?.[1])
      .filter((id): id is string => id !== undefined),
  )
  const ids = [...new Set([...check.missingTemplates, ...fromResults])]
  return ids.map((id) => text.dataError(partNameOf(id, lang), id))
}
