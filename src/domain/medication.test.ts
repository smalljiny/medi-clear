import { describe, expect, it } from 'vitest'
import { MedicationSchema } from './medication.ts'

const validMed = {
  productName: '타이레놀정500밀리그램',
  ingredientCode: 'acetaminophen',
  dose: 1,
  unitCode: 'tablet',
  frequency: 3,
  slots: [{ slot: 'morning', mealCode: 'afterMeal' }, { slot: 'noon' }, { slot: 'evening' }],
  days: 5,
  irregular: false,
  confirmed: false,
  manualFields: [],
  source: 'krcore',
}

function parseWith(patch: Record<string, unknown>) {
  return MedicationSchema.safeParse({ ...validMed, ...patch })
}

describe('MedicationSchema', () => {
  it('유효한 약 행을 허용한다', () => {
    expect(MedicationSchema.safeParse(validMed).success).toBe(true)
  })

  it('선택 필드를 모두 뺀 최소 약 행을 허용한다', () => {
    const minimal = {
      productName: '자유 입력 약',
      slots: [],
      irregular: true,
      confirmed: true,
      manualFields: ['dose'],
      source: 'text',
    }
    expect(MedicationSchema.safeParse(minimal).success).toBe(true)
  })

  it('slotsDefaulted·freeText·sourceText를 허용한다', () => {
    const result = parseWith({ slotsDefaulted: true, freeText: '필요 시', sourceText: '원문' })
    expect(result.success).toBe(true)
  })

  it.each(['krcore', 'pdf', 'text'])('source %s를 허용한다', (source) => {
    expect(parseWith({ source }).success).toBe(true)
  })

  it('허용 밖 source를 거부한다', () => {
    expect(parseWith({ source: 'ocr' }).success).toBe(false)
  })

  it('허용 밖 slot을 거부한다', () => {
    expect(parseWith({ slots: [{ slot: 'midnight' }] }).success).toBe(false)
  })

  it.each(['productName', 'slots', 'irregular', 'confirmed', 'manualFields', 'source'])(
    '필수 필드 %s 누락을 거부한다',
    (key) => {
      const { [key as keyof typeof validMed]: _omitted, ...rest } = validMed
      expect(MedicationSchema.safeParse(rest).success).toBe(false)
    },
  )

  it('배열이 아닌 manualFields를 거부한다', () => {
    expect(parseWith({ manualFields: 'dose' }).success).toBe(false)
  })

  it('불리언이 아닌 slotsDefaulted를 거부한다', () => {
    expect(parseWith({ slotsDefaulted: 'yes' }).success).toBe(false)
  })

  describe('dose', () => {
    it.each([0.5, 1e-7, 1e21, 1])('%s를 허용한다', (dose) => {
      expect(parseWith({ dose }).success).toBe(true)
    })

    it.each([0, -1, -0.5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN])(
      '%s를 거부한다',
      (dose) => {
        expect(parseWith({ dose }).success).toBe(false)
      },
    )
  })

  describe('frequency', () => {
    it.each([1, 4, 6])('%s를 허용한다', (frequency) => {
      expect(parseWith({ frequency }).success).toBe(true)
    })

    it.each([0, 1.5, -1, Number.POSITIVE_INFINITY, Number.NaN])('%s를 거부한다', (frequency) => {
      expect(parseWith({ frequency }).success).toBe(false)
    })
  })

  describe('days', () => {
    it.each([1, 90, 120])('%s를 허용한다', (days) => {
      expect(parseWith({ days }).success).toBe(true)
    })

    it.each([0, 1.5, -3, Number.POSITIVE_INFINITY, Number.NaN])('%s를 거부한다', (days) => {
      expect(parseWith({ days }).success).toBe(false)
    })
  })
})
