// 입력 폼 값의 [책자 만들기] 잠금 이유·경고 계산과 BookletInput 변환
import { type BookletInput, BookletInputSchema, LangSchema } from '../../domain/index.ts'
import type { DraftForm, RxState } from '../state.ts'
import { strings } from '../strings.ko.ts'

// BookletInputSchema의 검사기를 그대로 꺼내 써서 폼 판정과 스키마 판정이 어긋나지 않게 한다
const DateSchema = BookletInputSchema.shape.dischargeDate
const TimeSchema = BookletInputSchema.shape.nextVisit.unwrap().shape.time.unwrap()
/** 병동 전화 형식(숫자와 - 9~13자). 확인 화면 병동 전화 칸도 같은 규칙을 쓴다 */
export const WARD_PHONE_PATTERN = /^[0-9-]{9,13}$/

export interface DraftValidation {
  readonly blockers: readonly string[]
  readonly warnings: readonly string[]
}

export type BookletInputResult =
  | { readonly ok: true; readonly input: BookletInput }
  | { readonly ok: false; readonly blockers: readonly string[] }

/** 막는 이유가 붙는 입력 칸 */
export type DraftField =
  | 'memo'
  | 'lang'
  | 'dischargeDate'
  | 'nextVisitDate'
  | 'nextVisitTime'
  | 'wardPhone'

interface DraftIssue {
  readonly field: DraftField
  readonly message: string
}

function issue(field: DraftField, message: string): DraftIssue[] {
  return [{ field, message }]
}

/** 다음 진료 칸의 막는 이유(날짜 없이 시간·과만 있으면 잠근다) */
function nextVisitIssues(draft: DraftForm): DraftIssue[] {
  const date = draft.nextVisitDate.trim()
  const time = draft.nextVisitTime.trim()
  const dept = draft.nextVisitDept.trim()
  const timeIssue =
    time !== '' && !TimeSchema.safeParse(time).success
      ? issue('nextVisitTime', strings.draft.nextVisitTimeInvalid)
      : []
  if (date === '') {
    const dateIssue =
      time !== '' || dept !== '' ? issue('nextVisitDate', strings.draft.nextVisitDateRequired) : []
    return [...dateIssue, ...timeIssue]
  }
  const dateIssue = DateSchema.safeParse(date).success
    ? []
    : issue('nextVisitDate', strings.draft.nextVisitDateInvalid)
  return [...dateIssue, ...timeIssue]
}

// 막는 이유의 단일 출처. validateDraft·fieldErrors가 모두 이 목록에서 나온다
function draftIssues(draft: DraftForm): DraftIssue[] {
  const wardPhone = draft.wardPhone.trim()
  return [
    ...(draft.memo.trim() === '' ? issue('memo', strings.draft.memoEmpty) : []),
    ...(LangSchema.safeParse(draft.lang).success ? [] : issue('lang', strings.draft.langMissing)),
    ...(DateSchema.safeParse(draft.dischargeDate.trim()).success
      ? []
      : issue('dischargeDate', strings.draft.dischargeDateInvalid)),
    ...nextVisitIssues(draft),
    ...(wardPhone !== '' && !WARD_PHONE_PATTERN.test(wardPhone)
      ? issue('wardPhone', strings.draft.wardPhoneInvalid)
      : []),
  ]
}

function messagesOf(issues: readonly DraftIssue[]): string[] {
  return issues.map((item) => item.message)
}

function warningsOf(draft: DraftForm): string[] {
  return draft.wardPhone.trim() === '' ? [strings.draft.wardPhoneMissing] : []
}

// 칸마다 첫 이유만 남긴다(이유 순서는 validateDraft와 같다)
function firstPerField(issues: readonly DraftIssue[]): Partial<Record<DraftField, string>> {
  const errors: Partial<Record<DraftField, string>> = {}
  for (const item of issues) {
    if (errors[item.field] === undefined) errors[item.field] = item.message
  }
  return errors
}

/** 폼 값으로 [책자 만들기]를 막는 이유와 경고를 계산한다 */
export function validateDraft(draft: DraftForm): DraftValidation {
  return { blockers: messagesOf(draftIssues(draft)), warnings: warningsOf(draft) }
}

/** 칸별 막는 이유(칸마다 첫 이유). 입력 칸의 aria-invalid·aria-describedby에 쓴다 */
export function fieldErrors(draft: DraftForm): Partial<Record<DraftField, string>> {
  return firstPerField(draftIssues(draft))
}

/** 앞뒤 공백을 지운 값이 비어 있지 않을 때만 { [key]: 값 }을 돌려준다(빈 선택 칸은 키를 넣지 않는다) */
function optional<K extends string>(key: K, value: string): Partial<Record<K, string>> {
  const trimmed = value.trim()
  return trimmed === '' ? {} : ({ [key]: trimmed } as Record<K, string>)
}

function buildNextVisit(draft: DraftForm): Pick<BookletInput, 'nextVisit'> {
  const date = draft.nextVisitDate.trim()
  // 검증을 통과했으므로 날짜가 비었으면 시간·과도 비어 있다
  if (date === '') return {}
  return {
    nextVisit: {
      date,
      ...optional('time', draft.nextVisitTime),
      ...optional('deptCode', draft.nextVisitDept),
    },
  }
}

/** 폼 값과 처방으로 스키마를 통과하는 BookletInput을 만든다 */
export function toBookletInput(draft: DraftForm, rx: RxState | null): BookletInputResult {
  return buildInput(draft, rx, messagesOf(draftIssues(draft)))
}

function buildInput(
  draft: DraftForm,
  rx: RxState | null,
  blockers: readonly string[],
): BookletInputResult {
  if (blockers.length > 0) return { ok: false, blockers }
  const candidate = {
    lang: draft.lang,
    memo: draft.memo,
    wardPhone: draft.wardPhone.trim(),
    dischargeDate: draft.dischargeDate.trim(),
    ...optional('patientName', draft.patientName),
    ...buildNextVisit(draft),
    ...optional('allergies', draft.allergies),
    ...optional('procedures', draft.procedures),
    checkedCodes: [...draft.checkedCodes],
    meds: [...(rx?.meds ?? [])],
  }
  const parsed = BookletInputSchema.safeParse(candidate)
  if (!parsed.success) return { ok: false, blockers: [strings.draft.invalidInput] }
  return { ok: true, input: parsed.data }
}

export interface DraftAnalysis {
  readonly result: BookletInputResult
  readonly warnings: readonly string[]
  readonly fieldErrors: Partial<Record<DraftField, string>>
}

/** 입력 화면 한 번 렌더에 필요한 판정을 막는 이유 계산 한 번으로 모두 만든다 */
export function analyzeDraft(draft: DraftForm, rx: RxState | null): DraftAnalysis {
  const issues = draftIssues(draft)
  return {
    result: buildInput(draft, rx, messagesOf(issues)),
    warnings: warningsOf(draft),
    fieldErrors: firstPerField(issues),
  }
}
