import { z } from 'zod'
import { PositiveIntSchema, SlotSchema } from './common.ts'

// Zod는 형식만 막는다. 임상 범위(횟수 1~4, 일수 1~90)는 검사 엔진의 Y2가 판정한다

export const MedSourceSchema = z.enum(['krcore', 'pdf', 'text'])
export type MedSource = z.infer<typeof MedSourceSchema>

export const MedicationSchema = z.object({
  productName: z.string(),
  ingredientCode: z.string().optional(),
  // z.number()는 Infinity·NaN을 거부하므로 유한한 양수만 남는다
  dose: z.number().positive().optional(),
  unitCode: z.string().optional(),
  frequency: PositiveIntSchema.optional(),
  slots: z.array(SlotSchema),
  days: PositiveIntSchema.optional(),
  freeText: z.string().optional(),
  irregular: z.boolean(),
  slotsDefaulted: z.boolean().optional(),
  confirmed: z.boolean(),
  manualFields: z.array(z.string()),
  source: MedSourceSchema,
  sourceText: z.string().optional(),
})
export type Medication = z.infer<typeof MedicationSchema>
