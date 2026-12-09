import { z } from 'zod'
import { IndexSchema, ReasonSchema, StatusSchema } from './common.ts'

// 검사 대상: 문장(id) 또는 약 표 행(index)
export const CheckTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('sentence'), id: z.string() }),
  z.object({ kind: z.literal('med'), index: IndexSchema }),
])
export type CheckTarget = z.infer<typeof CheckTargetSchema>

export const CheckResultSchema = z.object({
  target: CheckTargetSchema,
  status: StatusSchema,
  reasons: z.array(ReasonSchema),
})
export type CheckResult = z.infer<typeof CheckResultSchema>

export const LockReasonSchema = z.enum(['unconfirmed', 'red', 'noWardPhone', 'missingTemplate'])
export type LockReason = z.infer<typeof LockReasonSchema>

// 출력 잠금(FR-10·19) 계산 결과
export const BookletCheckSchema = z.object({
  results: z.array(CheckResultSchema),
  outputLocked: z.boolean(),
  lockReasons: z.array(LockReasonSchema),
  missingTemplates: z.array(z.string()),
})
export type BookletCheck = z.infer<typeof BookletCheckSchema>
