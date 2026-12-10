// /api/organize 요청·응답 계약(spec §3.1, 계획 D7).
// 클라이언트(처리 흐름)와 서버(api/organize.ts)가 같이 쓰므로 zod와 phrases/schema.ts 말고는 가져오지 않는다
import { z } from 'zod'
import { EDUCATION_CODES } from '../phrases/schema.ts'

/** 메모 글자 상한(코드 포인트 기준) */
export const ORGANIZE_MEMO_MAX_LENGTH = 4_000

/** 안내책자 항목 6개. 도메인 SectionSchema와 같은 값이다(이 파일은 도메인을 가져오지 않는다) */
export const ORGANIZE_SECTIONS = [
  'myMeds',
  'myCondition',
  'todo',
  'dont',
  'callIf',
  'nextVisit',
] as const

/** 코드 포인트 수. 이모지 같은 보조 평면 글자를 1자로 센다 */
function codePointLength(text: string): number {
  return Array.from(text).length
}

/** 요청 본문 `{ memo }`: 앞뒤 공백을 지우면 비지 않고, 원문이 1~4,000자 */
export const OrganizeRequestSchema = z.object({
  memo: z
    .string()
    .refine((memo) => memo.trim() !== '', { message: 'empty' })
    .refine((memo) => codePointLength(memo) <= ORGANIZE_MEMO_MAX_LENGTH, { message: 'tooLong' }),
})
export type OrganizeRequest = z.infer<typeof OrganizeRequestSchema>

/**
 * 정리 문장 하나. lines는 메모 줄 번호(0부터, `memo.split('\n')` 인덱스, D1)이며
 * 메모 줄 범위 밖이어도 그대로 둔다(검사 엔진 R1이 판정). code는 교육 코드 15개 중 하나이거나 null
 */
export const OrganizeSentenceSchema = z.object({
  section: z.enum(ORGANIZE_SECTIONS),
  ko: z.string(),
  lines: z.array(z.number().int().min(0)),
  code: z.enum(EDUCATION_CODES).nullable(),
})
export type OrganizeSentence = z.infer<typeof OrganizeSentenceSchema>

/** 응답 본문 `{ sentences }`(순서가 책자 문장 순서다) */
export const OrganizeResponseSchema = z.object({
  sentences: z.array(OrganizeSentenceSchema),
})
export type OrganizeResponse = z.infer<typeof OrganizeResponseSchema>
