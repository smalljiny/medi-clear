import { describe, expect, it } from 'vitest'
import {
  TRANSLATE_BACK_TEXT_MAX_LENGTH,
  TRANSLATE_ID_MAX_LENGTH,
  TRANSLATE_MAX_ITEMS,
  TRANSLATE_TEXT_MAX_LENGTH,
  TranslateRequestSchema,
  TranslateResponseSchema,
} from './translateContract.ts'

/** n개의 서로 다른 id를 가진 항목 목록 */
function items(count: number, text = '혈압약을 드세요.') {
  return Array.from({ length: count }, (_, index) => ({ id: `m:${index}`, text }))
}

function request(overrides: Record<string, unknown> = {}) {
  return { direction: 'forward', lang: 'en', items: items(1), ...overrides }
}

describe('TranslateRequestSchema', () => {
  it('상한은 항목 60개, 문장 300자, id 64자다', () => {
    expect(TRANSLATE_MAX_ITEMS).toBe(60)
    expect(TRANSLATE_TEXT_MAX_LENGTH).toBe(300)
    expect(TRANSLATE_BACK_TEXT_MAX_LENGTH).toBe(1_200)
    expect(TRANSLATE_ID_MAX_LENGTH).toBe(64)
  })

  it.each([
    ['forward·en 1개', request()],
    ['back·th', request({ direction: 'back', lang: 'th' })],
    ['zh', request({ lang: 'zh' })],
    ['vi', request({ lang: 'vi' })],
    ['60개', request({ items: items(60) })],
    ['300자 문장', request({ items: [{ id: 'm:0', text: '가'.repeat(300) }] })],
    [
      '이모지 300개(코드 포인트 300, UTF-16 600)',
      request({ items: [{ id: 'm:0', text: '💊'.repeat(300) }] }),
    ],
    ['1자 문장', request({ items: [{ id: 'm:0', text: 'a' }] })],
    [
      'back 1,200자 문장',
      request({ direction: 'back', items: [{ id: 'm:0', text: 'a'.repeat(1_200) }] }),
    ],
    [
      'back 이모지 1,200개',
      request({ direction: 'back', items: [{ id: 'm:0', text: '💊'.repeat(1_200) }] }),
    ],
    ['64자 id', request({ items: [{ id: 'x'.repeat(64), text: 'a' }] })],
    ['코드 id', request({ items: [{ id: 'c:AWAY_CHILDREN', text: 'a' }] })],
  ])('%s는 통과한다', (_label, value) => {
    const result = TranslateRequestSchema.safeParse(value)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data).toEqual(value)
  })

  it.each([
    ['빈 목록', request({ items: [] })],
    ['61개', request({ items: items(61) })],
    ['301자 문장', request({ items: [{ id: 'm:0', text: '가'.repeat(301) }] })],
    [
      'back 1,201자 문장',
      request({ direction: 'back', items: [{ id: 'm:0', text: 'a'.repeat(1_201) }] }),
    ],
    ['back 빈 문장', request({ direction: 'back', items: [{ id: 'm:0', text: '' }] })],
    ['forward 공백뿐인 문장', request({ items: [{ id: 'm:0', text: ' \n\t ' }] })],
    ['back 공백뿐인 문장', request({ direction: 'back', items: [{ id: 'm:0', text: '   ' }] })],
    ['back 61개', request({ direction: 'back', items: items(61) })],
    [
      'back 중복 id',
      request({
        direction: 'back',
        items: [
          { id: 'm:0', text: 'a' },
          { id: 'm:0', text: 'b' },
        ],
      }),
    ],
    ['이모지 301개', request({ items: [{ id: 'm:0', text: '💊'.repeat(301) }] })],
    ['빈 문장', request({ items: [{ id: 'm:0', text: '' }] })],
    ['빈 id', request({ items: [{ id: '', text: 'a' }] })],
    ['65자 id', request({ items: [{ id: 'x'.repeat(65), text: 'a' }] })],
    ['한국어 id', request({ items: [{ id: '짠 음식은 피하세요', text: 'a' }] })],
    ['이모지 id', request({ items: [{ id: '💊', text: 'a' }] })],
    ['공백 든 id', request({ items: [{ id: 'm 0', text: 'a' }] })],
    [
      '중복 id',
      request({
        items: [
          { id: 'm:0', text: 'a' },
          { id: 'm:0', text: 'b' },
        ],
      }),
    ],
    ['잘못된 lang', request({ lang: 'ko' })],
    ['잘못된 direction', request({ direction: 'sideways' })],
    ['direction 없음', { lang: 'en', items: items(1) }],
    ['text가 숫자', request({ items: [{ id: 'm:0', text: 1 }] })],
    ['id가 숫자', request({ items: [{ id: 1, text: 'a' }] })],
    ['items가 배열 아님', request({ items: 'a' })],
    ['null', null],
  ])('%s는 거절한다', (_label, value) => {
    expect(TranslateRequestSchema.safeParse(value).success).toBe(false)
  })
})

describe('TranslateResponseSchema', () => {
  it('items와 failedIds를 받는다', () => {
    const value = { items: [{ id: 'm:0', text: 'Take it.' }], failedIds: ['m:1'] }
    expect(TranslateResponseSchema.parse(value)).toEqual(value)
  })

  it('빈 목록 둘을 받는다', () => {
    expect(TranslateResponseSchema.safeParse({ items: [], failedIds: [] }).success).toBe(true)
  })

  it.each([
    ['failedIds 없음', { items: [] }],
    ['items 없음', { failedIds: [] }],
    ['text 없음', { items: [{ id: 'm:0' }], failedIds: [] }],
    ['failedIds가 숫자 배열', { items: [], failedIds: [1] }],
  ])('%s는 거절한다', (_label, value) => {
    expect(TranslateResponseSchema.safeParse(value).success).toBe(false)
  })
})
