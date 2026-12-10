import { describe, expect, it } from 'vitest'
import { SectionSchema } from '../domain/common.ts'
import { EDUCATION_CODES } from '../phrases/schema.ts'
import {
  ORGANIZE_MEMO_MAX_LENGTH,
  ORGANIZE_SECTIONS,
  OrganizeRequestSchema,
  OrganizeResponseSchema,
} from './organizeContract.ts'

const SENTENCE = { section: 'todo', ko: '물을 드세요.', lines: [0], code: null }

describe('OrganizeRequestSchema', () => {
  it('상한은 4,000자다', () => {
    expect(ORGANIZE_MEMO_MAX_LENGTH).toBe(4_000)
  })

  it.each([
    ['1자', 'a'],
    ['4,000자', '가'.repeat(4_000)],
    ['이모지 4,000개(코드 포인트 4,000, UTF-16 8,000)', '💊'.repeat(4_000)],
    ['빈 줄이 섞인 메모', '첫 줄\n\n셋째 줄\n'],
  ])('%s는 통과한다', (_label, memo) => {
    const result = OrganizeRequestSchema.safeParse({ memo })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.memo).toBe(memo)
  })

  it.each([
    ['빈 문자열', ''],
    ['공백만', '  \n\t '],
    ['4,001자', '가'.repeat(4_001)],
    ['이모지 4,001개', '💊'.repeat(4_001)],
  ])('%s는 거절한다', (_label, memo) => {
    expect(OrganizeRequestSchema.safeParse({ memo }).success).toBe(false)
  })

  it.each([
    ['숫자', 1],
    ['null', null],
    ['배열', ['a']],
  ])('memo가 %s이면 거절한다', (_label, memo) => {
    expect(OrganizeRequestSchema.safeParse({ memo }).success).toBe(false)
  })

  it('memo가 없으면 거절한다', () => {
    expect(OrganizeRequestSchema.safeParse({}).success).toBe(false)
  })
})

describe('OrganizeResponseSchema', () => {
  it('항목 6개는 도메인 section과 같다', () => {
    expect([...ORGANIZE_SECTIONS]).toEqual(SectionSchema.options)
  })

  it('문장 목록과 코드 없는 문장을 받는다', () => {
    expect(OrganizeResponseSchema.safeParse({ sentences: [SENTENCE] }).success).toBe(true)
    expect(OrganizeResponseSchema.safeParse({ sentences: [] }).success).toBe(true)
  })

  it.each(EDUCATION_CODES)('교육 코드 %s를 받는다', (code) => {
    const result = OrganizeResponseSchema.safeParse({ sentences: [{ ...SENTENCE, code }] })
    expect(result.success).toBe(true)
  })

  it('메모 줄 범위를 모르는 계약이라 큰 줄 번호도 받는다', () => {
    const result = OrganizeResponseSchema.safeParse({ sentences: [{ ...SENTENCE, lines: [99] }] })
    expect(result.success).toBe(true)
  })

  it.each([
    ['목록 밖 code', { code: 'FAKE_CODE' }],
    ['목록 밖 section', { section: 'extra' }],
    ['음수 줄 번호', { lines: [-1] }],
    ['소수 줄 번호', { lines: [1.5] }],
    ['ko가 문자열이 아님', { ko: 1 }],
  ])('%s는 거절한다', (_label, patch) => {
    const result = OrganizeResponseSchema.safeParse({ sentences: [{ ...SENTENCE, ...patch }] })
    expect(result.success).toBe(false)
  })

  it('code가 빠진 문장은 거절한다(빈 값은 null)', () => {
    const { code: _omit, ...withoutCode } = SENTENCE
    expect(OrganizeResponseSchema.safeParse({ sentences: [withoutCode] }).success).toBe(false)
  })
})
