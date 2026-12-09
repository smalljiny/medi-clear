import { z } from 'zod'
import { IndexSchema, ReasonSchema, SectionSchema, StatusSchema } from './common.ts'

// 문장이 어디서 왔는지: 메모 줄, 체크한 교육 코드, 처방 약 행
export const EvidenceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('memo'), lines: z.array(IndexSchema) }),
  z.object({ type: z.literal('checked'), code: z.string() }),
  z.object({ type: z.literal('prescription'), medIndex: IndexSchema }),
])
export type Evidence = z.infer<typeof EvidenceSchema>

export const SentenceKindSchema = z.enum(['phrase', 'dose', 'free'])
export type SentenceKind = z.infer<typeof SentenceKindSchema>

export const TranslateStateSchema = z.enum(['notNeeded', 'ok', 'forwardFailed', 'backFailed'])
export type TranslateState = z.infer<typeof TranslateStateSchema>

export const SentenceSchema = z.object({
  id: z.string(),
  section: SectionSchema,
  ko: z.string(),
  evidence: EvidenceSchema,
  kind: SentenceKindSchema,
  code: z.string().optional(),
  translated: z.string().optional(),
  backTranslated: z.string().optional(),
  aiTranslated: z.boolean(),
  status: StatusSchema,
  reasons: z.array(ReasonSchema),
  translateState: TranslateStateSchema,
  confirmed: z.boolean(),
})
export type Sentence = z.infer<typeof SentenceSchema>
