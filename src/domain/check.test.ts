import { describe, expect, it } from 'vitest'
import { BookletCheckSchema, CheckResultSchema } from './check.ts'

const sentenceResult = {
  target: { kind: 'sentence', id: 's1' },
  status: 'yellow',
  reasons: [{ rule: 'Y7', message: '지시 누락 의심' }],
}

const medResult = {
  target: { kind: 'med', index: 0 },
  status: 'pass',
  reasons: [],
}

const validCheck = {
  results: [sentenceResult, medResult],
  outputLocked: true,
  lockReasons: ['unconfirmed', 'red', 'noWardPhone', 'missingTemplate'],
  missingTemplates: ['templates.slotMeal'],
}

describe('CheckResultSchema', () => {
  it('문장 대상 결과를 허용한다', () => {
    expect(CheckResultSchema.safeParse(sentenceResult).success).toBe(true)
  })

  it('약 행 대상 결과를 허용한다', () => {
    expect(CheckResultSchema.safeParse(medResult).success).toBe(true)
  })

  it('허용 밖 target.kind를 거부한다', () => {
    const result = { ...medResult, target: { kind: 'row', index: 0 } }
    expect(CheckResultSchema.safeParse(result).success).toBe(false)
  })

  it('kind에 맞지 않는 target 필드를 거부한다', () => {
    expect(
      CheckResultSchema.safeParse({ ...medResult, target: { kind: 'sentence', index: 0 } }).success,
    ).toBe(false)
    expect(
      CheckResultSchema.safeParse({ ...medResult, target: { kind: 'med', id: 's1' } }).success,
    ).toBe(false)
  })

  it.each(['0', -1, 1.5])('정수 인덱스가 아닌 index %s를 거부한다', (index) => {
    const result = { ...medResult, target: { kind: 'med', index } }
    expect(CheckResultSchema.safeParse(result).success).toBe(false)
  })

  it.each(['target', 'status', 'reasons'])('필수 필드 %s 누락을 거부한다', (key) => {
    const { [key as keyof typeof medResult]: _omitted, ...rest } = medResult
    expect(CheckResultSchema.safeParse(rest).success).toBe(false)
  })

  it('허용 밖 status를 거부한다', () => {
    expect(CheckResultSchema.safeParse({ ...medResult, status: 'orange' }).success).toBe(false)
  })

  it('허용 밖 rule을 가진 사유를 거부한다', () => {
    const result = { ...sentenceResult, reasons: [{ rule: 'Y8', message: 'x' }] }
    expect(CheckResultSchema.safeParse(result).success).toBe(false)
  })
})

describe('BookletCheckSchema', () => {
  it('유효한 출력 잠금 결과를 허용한다', () => {
    expect(BookletCheckSchema.safeParse(validCheck).success).toBe(true)
  })

  it('잠금 없는 빈 결과를 허용한다', () => {
    const empty = { results: [], outputLocked: false, lockReasons: [], missingTemplates: [] }
    expect(BookletCheckSchema.safeParse(empty).success).toBe(true)
  })

  it.each(['results', 'outputLocked', 'lockReasons', 'missingTemplates'])(
    '필수 필드 %s 누락을 거부한다',
    (key) => {
      const { [key as keyof typeof validCheck]: _omitted, ...rest } = validCheck
      expect(BookletCheckSchema.safeParse(rest).success).toBe(false)
    },
  )

  it('허용 밖 lockReason을 거부한다', () => {
    expect(BookletCheckSchema.safeParse({ ...validCheck, lockReasons: ['late'] }).success).toBe(
      false,
    )
  })

  it('문자열이 아닌 missingTemplates 항목을 거부한다', () => {
    expect(BookletCheckSchema.safeParse({ ...validCheck, missingTemplates: [1] }).success).toBe(
      false,
    )
  })
})
