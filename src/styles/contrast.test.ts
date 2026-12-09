import { describe, expect, it } from 'vitest'
import { contrastRatio } from './contrast.ts'

describe('contrastRatio', () => {
  it('흰색과 검은색의 대비는 정확히 21이다', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBe(21)
  })

  it('글자색과 배경색의 순서와 무관하게 같은 값을 돌려준다', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBe(21)
  })

  it('#161616과 흰색의 대비는 소수 1자리로 18.1이다', () => {
    expect(Number(contrastRatio('#161616', '#FFFFFF').toFixed(1))).toBe(18.1)
  })

  it('같은 색끼리의 대비는 1이다', () => {
    expect(contrastRatio('#0F62FE', '#0F62FE')).toBe(1)
  })

  it('소문자 hex도 받는다', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBe(21)
  })

  it.each([
    ['', '#FFFFFF'],
    ['FFFFFF', '#FFFFFF'],
    ['#FFF', '#FFFFFF'],
    ['#GGGGGG', '#FFFFFF'],
    ['#FFFFFF', '#1234567'],
    ['#FFFFFF', 'red'],
  ])('잘못된 hex 입력(%s, %s)은 예외를 던진다', (fg, bg) => {
    expect(() => contrastRatio(fg, bg)).toThrow(/hex/i)
  })
})
