import { describe, expect, it } from 'vitest'
import {
  QUESTION_TEXT_MAX_LENGTH,
  QuestionRequestSchema,
  QuestionResponseSchema,
} from './questionContract.ts'

function request(overrides: Record<string, unknown> = {}) {
  return { lang: 'en', text: 'When can I take a shower?', ...overrides }
}

describe('QuestionRequestSchema', () => {
  it('질문 길이 상한은 500자다', () => {
    expect(QUESTION_TEXT_MAX_LENGTH).toBe(500)
  })

  it.each([
    ['en', request()],
    ['zh', request({ lang: 'zh', text: '我什么时候可以洗澡？' })],
    ['vi', request({ lang: 'vi', text: 'Khi nào tôi có thể tắm?' })],
    ['th', request({ lang: 'th', text: 'ฉันอาบน้ำได้เมื่อไหร่' })],
    ['1자', request({ text: 'a' })],
    ['500자', request({ text: 'a'.repeat(500) })],
    ['이모지 500개(코드 포인트 500, UTF-16 1,000)', request({ text: '💊'.repeat(500) })],
    ['앞뒤 공백이 있는 글', request({ text: '  shower?\n' })],
  ])('%s는 통과하고 글을 바꾸지 않는다', (_label, value) => {
    const result = QuestionRequestSchema.safeParse(value)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data).toEqual(value)
  })

  it.each([
    ['501자', request({ text: 'a'.repeat(501) })],
    ['이모지 501개', request({ text: '💊'.repeat(501) })],
    ['앞뒤 공백을 더해 501자', request({ text: ` ${'a'.repeat(499)} ` })],
    ['빈 글', request({ text: '' })],
    ['공백뿐인 글', request({ text: ' \n\t ' })],
    ['text 없음', { lang: 'en' }],
    ['문자열이 아닌 text', request({ text: 42 })],
    ['ko lang', request({ lang: 'ko' })],
    ['알 수 없는 lang', request({ lang: 'fr' })],
    ['lang 없음', { text: 'shower?' }],
    ['null', null],
  ])('%s는 거절한다', (_label, value) => {
    expect(QuestionRequestSchema.safeParse(value).success).toBe(false)
  })
})

describe('QuestionResponseSchema', () => {
  it('{ ko }를 받는다', () => {
    expect(QuestionResponseSchema.safeParse({ ko: '언제 샤워할 수 있나요?' }).success).toBe(true)
  })

  it.each([
    ['ko 없음', {}],
    ['문자열이 아닌 ko', { ko: 1 }],
    ['null', null],
  ])('%s는 거절한다', (_label, value) => {
    expect(QuestionResponseSchema.safeParse(value).success).toBe(false)
  })
})
