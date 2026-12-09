import { z } from 'zod'

// 안내책자 대상 언어(한국어 원문은 언어 목록에 넣지 않는다)
export const LangSchema = z.enum(['en', 'zh', 'vi', 'th'])
export type Lang = z.infer<typeof LangSchema>

// 문장·약 행 검사 등급. 높은 순서는 red > yellow > phrase > pass
export const StatusSchema = z.enum(['pass', 'phrase', 'yellow', 'red'])
export type Status = z.infer<typeof StatusSchema>

// 검사 규칙 ID 16개(스펙 §3.2)
export const RuleIdSchema = z.enum([
  'R1',
  'R2m',
  'R2t',
  'R2b',
  'R3m',
  'R3b',
  'R4',
  'Y1',
  'Y2',
  'Y3',
  'Y4',
  'Y5',
  'Y6',
  'Y7',
  'DATA',
  'EXC',
])
export type RuleId = z.infer<typeof RuleIdSchema>

export const ReasonSchema = z.object({
  rule: RuleIdSchema,
  message: z.string(),
  field: z.string().optional(),
})
export type Reason = z.infer<typeof ReasonSchema>

// 안내책자 섹션
export const SectionSchema = z.enum([
  'myMeds',
  'myCondition',
  'todo',
  'dont',
  'callIf',
  'nextVisit',
])
export type Section = z.infer<typeof SectionSchema>

// 복용 시점 4종
export const SlotNameSchema = z.enum(['morning', 'noon', 'evening', 'bedtime'])
export type SlotName = z.infer<typeof SlotNameSchema>

// 복용 칸: 시점과 선택적 식사 기준 코드
export const SlotSchema = z.object({
  slot: SlotNameSchema,
  mealCode: z.string().optional(),
})
export type Slot = z.infer<typeof SlotSchema>

// 배열 위치·줄 번호로 쓰는 값: 0 이상 정수(1부터 셀지는 호출자가 정한다)
export const IndexSchema = z.int().nonnegative()

// 1 이상 정수. 상한은 Zod int의 안전 정수 범위(2^53-1)뿐이다
export const PositiveIntSchema = z.int().min(1)
