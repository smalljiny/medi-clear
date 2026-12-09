import { z } from 'zod'
import {
  BookletInputSchema,
  type CheckResult,
  CheckResultSchema,
  type CheckTarget,
  IndexSchema,
  MedicationSchema,
  type Reason,
  type RuleId,
  type Sentence,
  type SentenceKind,
  SentenceSchema,
  type Status,
} from '../domain/index.ts'

// 검사 상태(spec §3.1). 함수는 이 객체를 바꾸지 않고 새 객체를 돌려준다
export const CheckStateSchema = z.object({
  input: BookletInputSchema,
  sentences: z.array(SentenceSchema),
  // 뺀 문장. 합친 검수 문장을 뺄 때 해제한 체크 코드를 uncheckedCode로 남긴다
  removed: z.array(z.object({ id: z.string(), uncheckedCode: z.string().optional() })),
  // 같은 대상의 이전 결과를 교체한 전체 목록(G4)
  results: z.array(CheckResultSchema),
})
export type CheckState = z.infer<typeof CheckStateSchema>

// 약 표 행에서 의료진이 고칠 수 있는 필드만 부분으로 받는다(recheck가 필드 목록을 여기서 얻는다)
export const MedFieldsSchema = MedicationSchema.pick({
  productName: true,
  dose: true,
  unitCode: true,
  frequency: true,
  slots: true,
  days: true,
  freeText: true,
}).partial()

// [고치기]·[빼기]·[되돌리기]로 생기는 변경(spec §3.1)
export const ChangeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sentence'),
    id: z.string(),
    ko: z.string().optional(),
    evidenceLines: z.array(IndexSchema).optional(),
    code: z.string().optional(),
  }),
  z.object({ kind: z.literal('memoLine'), line: IndexSchema, text: z.string() }),
  z.object({ kind: z.literal('med'), index: IndexSchema, fields: MedFieldsSchema }),
  z.object({ kind: z.literal('remove'), id: z.string() }),
  z.object({ kind: z.literal('restore'), id: z.string() }),
])
export type Change = z.infer<typeof ChangeSchema>

// 규칙별 등급. Record라서 RuleId에 규칙이 늘면 분류하지 않은 규칙이 타입 오류가 된다
// DATA도 빨강과 같은 표시다(G7)
const RULE_SEVERITY: Readonly<Record<RuleId, 'red' | 'yellow'>> = {
  R1: 'red',
  R2m: 'red',
  R2t: 'red',
  R2b: 'red',
  R3m: 'red',
  R3b: 'red',
  R4: 'red',
  DATA: 'red',
  Y1: 'yellow',
  Y2: 'yellow',
  Y3: 'yellow',
  Y4: 'yellow',
  Y5: 'yellow',
  Y6: 'yellow',
  Y7: 'yellow',
  EXC: 'yellow',
}

// 등급 계산 대상: 문장 종류 또는 약 표 행
export type StatusTarget = SentenceKind | 'med'

// 사유 목록에서 가장 높은 등급을 고른다(red > yellow > phrase > pass)
export function statusOf(reasons: readonly Reason[], target: StatusTarget): Status {
  if (reasons.some((reason) => RULE_SEVERITY[reason.rule] === 'red')) return 'red'
  if (reasons.length > 0) return 'yellow'
  // 위반 없는 검수 문장(phrase·dose)은 phrase, 그 밖은 pass(G1)
  return target === 'phrase' || target === 'dose' ? 'phrase' : 'pass'
}

// 대상을 구별하는 키. 문장 id와 약 행 index가 겹쳐도 서로 다른 키가 된다
function targetKey(target: CheckTarget): string {
  return target.kind === 'sentence' ? `sentence:${target.id}` : `med:${target.index}`
}

// 같은 대상의 결과는 제자리에서 교체하고, 없던 대상은 뒤에 붙인 새 배열을 돌려준다
export function upsertResults(
  results: readonly CheckResult[],
  newResults: readonly CheckResult[],
): CheckResult[] {
  // Map은 이미 있는 키에 값을 넣어도 처음 들어간 순서를 유지한다
  const byTarget = new Map<string, CheckResult>()
  for (const list of [results, newResults]) {
    for (const result of list) byTarget.set(targetKey(result.target), result)
  }
  return [...byTarget.values()]
}

// 문장의 status·reasons를 결과와 맞춘 새 문장을 돌려준다. 다른 대상의 결과면 그대로 돌려준다
export function syncSentence(sentence: Sentence, result: CheckResult): Sentence {
  if (result.target.kind !== 'sentence' || result.target.id !== sentence.id) return sentence
  return { ...sentence, status: result.status, reasons: [...result.reasons] }
}

// 결과가 있는 문장만 맞춘 새 배열을 돌려준다
export function syncSentences(
  sentences: readonly Sentence[],
  results: readonly CheckResult[],
): Sentence[] {
  // 같은 문장의 결과가 여럿이면 마지막 것을 쓴다
  const byId = new Map<string, CheckResult>()
  for (const result of results) {
    if (result.target.kind === 'sentence') byId.set(result.target.id, result)
  }
  return sentences.map((sentence) => {
    const result = byId.get(sentence.id)
    // byId가 이미 같은 문장 id로 골랐으므로 대상 확인 없이 맞춘다
    return result ? { ...sentence, status: result.status, reasons: [...result.reasons] } : sentence
  })
}

// 규칙 판정이 던지면 조용히 통과시키지 않고 EXC 노랑 사유 하나로 바꾼다(spec §3.3 EXC)
// field를 주면 EXC 사유에도 단다(단계 B가 다시 부를 때 자기 사유를 지울 수 있게, G5)
export function guardRule(rule: RuleId, fn: () => Reason[], field?: string): Reason[] {
  try {
    return fn()
  } catch {
    const reason: Reason = { rule: 'EXC', message: `검사 중 예외 (${rule})` }
    return [field === undefined ? reason : { ...reason, field }]
  }
}

/** 같은 규칙·문구·필드의 사유는 하나만 남긴다(등장 순서 유지) */
export function dedupeReasons(reasons: readonly Reason[]): Reason[] {
  const seen = new Set<string>()
  return reasons.filter((reason) => {
    const key = `${reason.rule}\u0000${reason.message}\u0000${reason.field ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** 없거나 공백만 있는 글인가 */
export function isBlank(text: string | undefined): text is undefined {
  return text === undefined || text.trim() === ''
}

type Outcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown }

/** 처음 부를 때 한 번만 계산하고 값 또는 던진 오류를 기억한다(이후 호출은 같은 값을 돌려주거나 같은 오류를 던진다) */
export function memoize<T>(fn: () => T): () => T {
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
