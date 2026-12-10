// 인쇄 하네스가 루트 data-booklet-expect에 적고 e2e가 읽는 기대값 형식(양쪽이 같은 스키마를 쓴다)
import { z } from 'zod'

export const BookletExpectSchema = z.object({
  lang: z.string(),
  chapterTitles: z.array(z.string()),
  chapterIds: z.array(z.string()),
  disclaimer: z.string(),
  aiBadge: z.string(),
  aiNote: z.string(),
  aiSentenceCount: z.number().int(),
  wardPhone: z.string(),
  patientName: z.string().nullable(),
  /** encodeQr 결과: 'ok' 또는 실패 이유 */
  qr: z.string(),
})

export type BookletExpect = z.infer<typeof BookletExpectSchema>
