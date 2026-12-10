import { describe, expect, it } from 'vitest'
import { EvidenceSchema, SentenceSchema } from './sentence.ts'

const validSentence = {
  id: 's1',
  section: 'todo',
  ko: '하루 30분 걷기',
  evidence: { type: 'memo', lines: [1, 2] },
  kind: 'phrase',
  code: 'walk30',
  translated: 'Walk 30 minutes a day',
  backTranslated: '하루 30분 걸으세요',
  aiTranslated: false,
  status: 'phrase',
  reasons: [],
  translateState: 'notNeeded',
  confirmed: false,
}

describe('EvidenceSchema', () => {
  it('memo 근거를 허용한다', () => {
    expect(EvidenceSchema.safeParse({ type: 'memo', lines: [0, 3] }).success).toBe(true)
  })

  it('checked 근거를 허용한다', () => {
    expect(EvidenceSchema.safeParse({ type: 'checked', code: 'noAlcohol' }).success).toBe(true)
  })

  it('prescription 근거를 허용한다', () => {
    expect(EvidenceSchema.safeParse({ type: 'prescription', medIndex: 0 }).success).toBe(true)
  })

  it('허용 밖 type을 거부한다', () => {
    expect(EvidenceSchema.safeParse({ type: 'guess', code: 'x' }).success).toBe(false)
  })

  it('type에 맞지 않는 필드 조합을 거부한다', () => {
    expect(EvidenceSchema.safeParse({ type: 'memo', code: 'x' }).success).toBe(false)
    expect(EvidenceSchema.safeParse({ type: 'checked', medIndex: 0 }).success).toBe(false)
    expect(EvidenceSchema.safeParse({ type: 'prescription', lines: [1] }).success).toBe(false)
  })

  it('숫자가 아닌 줄 번호를 거부한다', () => {
    expect(EvidenceSchema.safeParse({ type: 'memo', lines: ['1'] }).success).toBe(false)
  })

  it('type으로 판별해 좁혀진 값을 돌려준다', () => {
    const parsed = EvidenceSchema.parse({ type: 'prescription', medIndex: 2 })
    expect(parsed.type === 'prescription' && parsed.medIndex).toBe(2)
  })
})

describe('SentenceSchema', () => {
  it('유효한 문장을 허용한다', () => {
    expect(SentenceSchema.safeParse(validSentence).success).toBe(true)
  })

  it('선택 필드(code·translated·backTranslated) 없이 허용한다', () => {
    const { code: _code, translated: _t, backTranslated: _b, ...rest } = validSentence
    expect(SentenceSchema.safeParse({ ...rest, kind: 'free' }).success).toBe(true)
  })

  it('사유가 있는 문장을 허용한다', () => {
    const sentence = {
      ...validSentence,
      status: 'red',
      reasons: [{ rule: 'R2m', message: '숫자 불일치', field: 'dose' }],
      translateState: 'backFailed',
    }
    expect(SentenceSchema.safeParse(sentence).success).toBe(true)
  })

  it.each([
    'id',
    'section',
    'ko',
    'evidence',
    'kind',
    'aiTranslated',
    'status',
    'reasons',
    'translateState',
    'confirmed',
  ])('필수 필드 %s 누락을 거부한다', (key) => {
    const { [key as keyof typeof validSentence]: _omitted, ...rest } = validSentence
    expect(SentenceSchema.safeParse(rest).success).toBe(false)
  })

  it('허용 밖 section을 거부한다', () => {
    expect(SentenceSchema.safeParse({ ...validSentence, section: 'extra' }).success).toBe(false)
  })

  it('허용 밖 kind를 거부한다', () => {
    expect(SentenceSchema.safeParse({ ...validSentence, kind: 'other' }).success).toBe(false)
  })

  it('허용 밖 translateState를 거부한다', () => {
    expect(SentenceSchema.safeParse({ ...validSentence, translateState: 'pending' }).success).toBe(
      false,
    )
  })

  it('허용 밖 status를 거부한다', () => {
    expect(SentenceSchema.safeParse({ ...validSentence, status: 'green' }).success).toBe(false)
  })

  it.each(['x', -1, 1.5])('정수 인덱스가 아닌 medIndex %s를 가진 근거를 거부한다', (medIndex) => {
    const sentence = { ...validSentence, evidence: { type: 'prescription', medIndex } }
    expect(SentenceSchema.safeParse(sentence).success).toBe(false)
  })

  it.each([-1, 1.5])('음수·소수 메모 줄 번호 %s를 거부한다', (line) => {
    const sentence = { ...validSentence, evidence: { type: 'memo', lines: [line] } }
    expect(SentenceSchema.safeParse(sentence).success).toBe(false)
  })
})
