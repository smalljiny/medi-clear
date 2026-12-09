import { z } from 'zod'
import { LangSchema } from './common.ts'
import { MedicationSchema } from './medication.ts'

// 형식이 YYYY-MM-DD이고 달력에 실재하는 날짜만 허용한다(2026-02-30 거부)
const DateStringSchema = z.iso.date({ error: '실재하는 YYYY-MM-DD 날짜여야 합니다' })

export const BookletInputSchema = z.object({
  lang: LangSchema,
  memo: z.string(),
  wardPhone: z.string(),
  dischargeDate: DateStringSchema,
  patientName: z.string().optional(),
  nextVisit: z
    .object({
      date: DateStringSchema,
      time: z.iso.time({ precision: -1, error: 'HH:MM 형식이어야 합니다' }).optional(),
      deptCode: z.string().optional(),
    })
    .optional(),
  allergies: z.string().optional(),
  procedures: z.string().optional(),
  checkedCodes: z.array(z.string()),
  meds: z.array(MedicationSchema),
})
export type BookletInput = z.infer<typeof BookletInputSchema>
