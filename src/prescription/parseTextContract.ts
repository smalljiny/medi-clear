// /api/parse-text 요청·응답 계약(spec §3.4, 계획 S3).
// 클라이언트(fromText.ts)와 서버(api/parse-text.ts)가 같이 쓰므로 zod 말고는 가져오지 않는다
import { z } from 'zod'

/** 요청 글자 상한(코드 포인트 기준, 원본 스펙 §3.2 입력 상한) */
export const PARSE_TEXT_MAX_LENGTH = 10_000

/** 코드 포인트 수. 이모지 같은 보조 평면 글자를 1자로 센다 */
function codePointLength(text: string): number {
  return Array.from(text).length
}

/** 요청 본문 `{ text }`: 앞뒤 공백을 지우면 비지 않고, 원문이 1~10,000자 */
export const ParseTextRequestSchema = z.object({
  text: z
    .string()
    .refine((text) => text.trim() !== '', { message: 'empty' })
    .refine((text) => codePointLength(text) <= PARSE_TEXT_MAX_LENGTH, { message: 'tooLong' }),
})
export type ParseTextRequest = z.infer<typeof ParseTextRequestSchema>

/**
 * 응답 행 하나. 값은 원문 글자를 그대로 옮긴 것이다(해석·계산 없음).
 * line은 원문 줄 번호(1부터)
 */
export const ParseTextRowSchema = z.object({
  line: z.number().int().min(1),
  productName: z.string(),
  doseText: z.string().optional(),
  unitText: z.string().optional(),
  frequencyText: z.string().optional(),
  daysText: z.string().optional(),
  usageText: z.string().optional(),
})
export type ParseTextRow = z.infer<typeof ParseTextRowSchema>

/** 응답 본문 `{ rows }` */
export const ParseTextResponseSchema = z.object({
  rows: z.array(ParseTextRowSchema),
})
export type ParseTextResponse = z.infer<typeof ParseTextResponseSchema>
