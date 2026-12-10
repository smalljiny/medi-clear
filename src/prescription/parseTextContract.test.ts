import { describe, expect, it } from 'vitest'
import {
  PARSE_TEXT_FIELD_MAX_LENGTH,
  PARSE_TEXT_MAX_LENGTH,
  PARSE_TEXT_MAX_ROWS,
  ParseTextRequestSchema,
  ParseTextResponseSchema,
  ParseTextRowSchema,
} from './parseTextContract'

describe('ParseTextRequestSchema', () => {
  it('상한은 10,000자다', () => {
    expect(PARSE_TEXT_MAX_LENGTH).toBe(10_000)
  })

  it.each([
    ['1자', 'a'],
    ['10,000자', 'a'.repeat(10_000)],
    ['앞뒤 공백이 있는 글자', '  타이레놀 1정  '],
    ['이모지 10,000개(코드 포인트 10,000, UTF-16 20,000)', '💊'.repeat(10_000)],
  ])('%s는 통과한다', (_label, text) => {
    const result = ParseTextRequestSchema.safeParse({ text })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.text).toBe(text)
  })

  it.each([
    ['10,001자', 'a'.repeat(10_001)],
    ['이모지 10,001개', '💊'.repeat(10_001)],
    ['빈 문자열', ''],
    ['공백만', '   \n\t  '],
  ])('%s는 거절한다', (_label, text) => {
    expect(ParseTextRequestSchema.safeParse({ text }).success).toBe(false)
  })

  it.each([
    ['숫자', 123],
    ['null', null],
    ['배열', ['a']],
    ['객체', { a: 1 }],
    ['undefined', undefined],
  ])('text가 문자열이 아니면(%s) 거절한다', (_label, text) => {
    expect(ParseTextRequestSchema.safeParse({ text }).success).toBe(false)
  })

  it('객체가 아니면 거절한다', () => {
    expect(ParseTextRequestSchema.safeParse('abc').success).toBe(false)
    expect(ParseTextRequestSchema.safeParse(null).success).toBe(false)
  })
})

describe('ParseTextRowSchema', () => {
  it('필수 필드만 있는 행을 받는다', () => {
    const result = ParseTextRowSchema.safeParse({ line: 1, productName: '타이레놀정' })
    expect(result.success).toBe(true)
  })

  it('선택 문자열 필드를 모두 받는다', () => {
    const row = {
      line: 12,
      productName: '타이레놀정',
      doseText: '1',
      unitText: '정',
      frequencyText: '3',
      daysText: '5',
      usageText: '아침 식후',
    }
    const result = ParseTextRowSchema.safeParse(row)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data).toEqual(row)
  })

  it.each([
    ['line 0', { line: 0, productName: 'a' }],
    ['line 음수', { line: -1, productName: 'a' }],
    ['line 소수', { line: 1.5, productName: 'a' }],
    ['line 문자열', { line: '1', productName: 'a' }],
    ['line 누락', { productName: 'a' }],
    ['productName 누락', { line: 1 }],
    ['productName 숫자', { line: 1, productName: 3 }],
    ['doseText 숫자', { line: 1, productName: 'a', doseText: 1 }],
    ['unitText null', { line: 1, productName: 'a', unitText: null }],
    ['frequencyText 숫자', { line: 1, productName: 'a', frequencyText: 3 }],
    ['daysText 숫자', { line: 1, productName: 'a', daysText: 5 }],
    ['usageText 배열', { line: 1, productName: 'a', usageText: ['식후'] }],
  ])('%s는 거절한다', (_label, row) => {
    expect(ParseTextRowSchema.safeParse(row).success).toBe(false)
  })
})

describe('ParseTextRowSchema 길이 상한', () => {
  it('문자열 칸 상한은 500자다', () => {
    expect(PARSE_TEXT_FIELD_MAX_LENGTH).toBe(500)
  })

  it.each(['productName', 'doseText', 'unitText', 'frequencyText', 'daysText', 'usageText'])(
    '%s 500자는 받고 501자는 거절한다',
    (field) => {
      const base = { line: 1, productName: 'a' }
      expect(ParseTextRowSchema.safeParse({ ...base, [field]: 'a'.repeat(500) }).success).toBe(true)
      expect(ParseTextRowSchema.safeParse({ ...base, [field]: 'a'.repeat(501) }).success).toBe(
        false,
      )
    },
  )
})

describe('ParseTextResponseSchema', () => {
  it('행 상한은 200개다', () => {
    expect(PARSE_TEXT_MAX_ROWS).toBe(200)
  })

  it('행 200개는 받고 201개는 거절한다', () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ line: index + 1, productName: 'a' }))
    expect(ParseTextResponseSchema.safeParse({ rows: rows(200) }).success).toBe(true)
    expect(ParseTextResponseSchema.safeParse({ rows: rows(201) }).success).toBe(false)
  })

  it('행 배열을 받는다(빈 배열 포함)', () => {
    expect(ParseTextResponseSchema.safeParse({ rows: [] }).success).toBe(true)
    expect(
      ParseTextResponseSchema.safeParse({
        rows: [
          { line: 1, productName: 'a' },
          { line: 2, productName: 'b', usageText: '필요시' },
        ],
      }).success,
    ).toBe(true)
  })

  it.each([
    ['rows 누락', {}],
    ['rows 객체', { rows: { line: 1, productName: 'a' } }],
    ['rows 문자열', { rows: 'a' }],
    ['잘못된 행 포함', { rows: [{ line: 1, productName: 'a' }, { line: 'x' }] }],
    ['null', null],
  ])('%s는 거절한다', (_label, body) => {
    expect(ParseTextResponseSchema.safeParse(body).success).toBe(false)
  })
})
