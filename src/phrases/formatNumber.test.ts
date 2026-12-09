import { describe, expect, it } from 'vitest'
import { formatDecimal } from './formatNumber'

// R17: ASCII 십진 표기(지수 표기·반올림·천 단위 구분자·언어별 숫자 없음)
const CASES: readonly (readonly [number, string])[] = [
  [2, '2'],
  [0.5, '0.5'],
  [123456789.125, '123456789.125'],
  [1e-7, '0.0000001'],
  [1.5e-7, '0.00000015'],
  [1e-6, '0.000001'],
  [1e21, '1000000000000000000000'],
  [1.234e22, '12340000000000000000000'],
  [0.1 + 0.2, '0.30000000000000004'],
  // 극단값: 가장 작은 양수, 17자리 가수
  [5e-324, `0.${'0'.repeat(323)}5`],
  [1.2345678901234566e-7, '0.00000012345678901234566'],
]

describe('formatDecimal', () => {
  it.each(CASES)('%s → %s', (input, expected) => {
    expect(formatDecimal(input)).toBe(expected)
  })

  it('지수 표기 가수의 숫자열을 그대로 옮긴다(반올림 없음)', () => {
    expect(formatDecimal(1.23456789e-10)).toBe('0.000000000123456789')
    expect(formatDecimal(9.87654321e25)).toBe('98765432100000000000000000')
  })

  it('결과를 다시 숫자로 읽으면 원래 값이다(반올림 없음)', () => {
    for (const [input] of CASES) {
      expect(Number(formatDecimal(input))).toBe(input)
    }
  })

  it('결과는 항상 ASCII 십진 표기다', () => {
    for (const [input] of CASES) {
      const out = formatDecimal(input)
      expect(out).toMatch(/^\d+(\.\d+)?$/)
      expect(out).not.toMatch(/[e,\s]/)
      expect(out).not.toMatch(/[^\x30-\x39.]/)
    }
  })
})
