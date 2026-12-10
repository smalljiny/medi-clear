// 입력 폼 값의 [책자 만들기] 잠금 이유·경고 계산과 BookletInput 변환
import { type BookletInput, BookletInputSchema, LangSchema } from '../../domain/index.ts'
import type { DraftForm, RxState } from '../state.ts'
import { strings } from '../strings.ko.ts'

// BookletInputSchema의 검사기를 그대로 꺼내 써서 폼 판정과 스키마 판정이 어긋나지 않게 한다
const DateSchema = BookletInputSchema.shape.dischargeDate
const TimeSchema = BookletInputSchema.shape.nextVisit.unwrap().shape.time.unwrap()
const WARD_PHONE_PATTERN = /^[0-9-]{9,13}$/

export interface DraftValidation {
  readonly blockers: readonly string[]
  readonly warnings: readonly string[]
}

export type BookletInputResult =
  | { readonly ok: true; readonly input: BookletInput }
  | { readonly ok: false; readonly blockers: readonly string[] }

/** 다음 진료 칸의 막는 이유(날짜 없이 시간·과만 있으면 잠근다) */
function nextVisitBlockers(draft: DraftForm): string[] {
  const date = draft.nextVisitDate.trim()
  const time = draft.nextVisitTime.trim()
  const dept = draft.nextVisitDept.trim()
  const timeReason =
    time !== '' && !TimeSchema.safeParse(time).success ? [strings.draft.nextVisitTimeInvalid] : []
  if (date === '') {
    const dateReason = time !== '' || dept !== '' ? [strings.draft.nextVisitDateRequired] : []
    return [...dateReason, ...timeReason]
  }
  const dateReason = DateSchema.safeParse(date).success ? [] : [strings.draft.nextVisitDateInvalid]
  return [...dateReason, ...timeReason]
}

/** 폼 값으로 [책자 만들기]를 막는 이유와 경고를 계산한다 */
export function validateDraft(draft: DraftForm): DraftValidation {
  const wardPhone = draft.wardPhone.trim()
  const blockers = [
    ...(draft.memo.trim() === '' ? [strings.draft.memoEmpty] : []),
    ...(LangSchema.safeParse(draft.lang).success ? [] : [strings.draft.langMissing]),
    ...(DateSchema.safeParse(draft.dischargeDate.trim()).success
      ? []
      : [strings.draft.dischargeDateInvalid]),
    ...nextVisitBlockers(draft),
    ...(wardPhone !== '' && !WARD_PHONE_PATTERN.test(wardPhone)
      ? [strings.draft.wardPhoneInvalid]
      : []),
  ]
  const warnings = wardPhone === '' ? [strings.draft.wardPhoneMissing] : []
  return { blockers, warnings }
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
  const { blockers } = validateDraft(draft)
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

/** 현지 시각 기준 오늘 날짜(YYYY-MM-DD). toISOString은 UTC라 쓰지 않는다 */
export function todayLocal(now: Date = new Date()): string {
  const yyyy = String(now.getFullYear()).padStart(4, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}
