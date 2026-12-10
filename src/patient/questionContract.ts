// /api/question 요청·응답 계약(스펙 §3.6, 계획 S7).
// 환자 화면(질문 만들기)과 서버(api/question.ts)가 같이 쓰므로 zod와 src/domain/common.ts(LangSchema, zod만 가져옴)
// 말고는 가져오지 않는다
import { z } from 'zod'
import { LangSchema } from '../domain/common.ts'

/** 질문 글 길이 상한(코드 포인트 기준). 넘으면 400 */
export const QUESTION_TEXT_MAX_LENGTH = 500

/** 코드 포인트 수. 이모지 같은 보조 평면 글자를 1자로 센다(translateContract.ts와 같은 방식) */
function codePointLength(text: string): number {
  return Array.from(text).length
}

/**
 * 질문 글: 앞뒤 공백을 지운 뒤 1자 이상이고, 원문 그대로 500자 이하(코드 포인트).
 * 글을 바꾸지 않는다(앞뒤 공백도 그대로 서버에 간다). 공백뿐인 글은 옮길 것이 없어 400이다
 */
const QuestionTextSchema = z
  .string()
  .refine((value) => value.trim() !== '' && codePointLength(value) <= QUESTION_TEXT_MAX_LENGTH, {
    message: 'length',
  })

export const QuestionRequestSchema = z.object({
  lang: LangSchema,
  text: QuestionTextSchema,
})
export type QuestionRequest = z.infer<typeof QuestionRequestSchema>

/** 응답: 질문의 한국어 번역 */
export const QuestionResponseSchema = z.object({ ko: z.string() })
export type QuestionResponse = z.infer<typeof QuestionResponseSchema>
