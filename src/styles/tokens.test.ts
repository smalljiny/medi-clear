import { describe, expect, it } from 'vitest'
import { contrastRatio } from './contrast.ts'
import { nonTextPairs, textPairs, tokens } from './tokens.ts'

describe('tokens', () => {
  it('대비 쌍 개수가 스펙 목록과 같다', () => {
    expect(textPairs).toHaveLength(12)
    expect(nonTextPairs).toHaveLength(4)
  })

  it.each(textPairs)('글자 쌍 $name 의 대비가 4.5 이상이다', ({ fg, bg }) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5)
  })

  it.each(nonTextPairs)('비글자 쌍 $name 의 대비가 3.0 이상이다', ({ fg, bg }) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(3)
  })

  it('노랑 테두리색(#F1C21B)을 글자색으로 쓰는 글자 쌍이 없다', () => {
    const yellowText = textPairs.filter((pair) => pair.fg.toUpperCase() === '#F1C21B')
    expect(yellowText).toHaveLength(0)
    expect(tokens.colors.yellowBorder).toBe('#F1C21B')
  })

  it('굵기 토큰은 전부 400 이상이고 regular 400·emphasis 600이다', () => {
    expect(tokens.fontWeights).toEqual({ regular: 400, emphasis: 600 })
    for (const weight of Object.values(tokens.fontWeights)) {
      expect(weight).toBeGreaterThanOrEqual(400)
    }
  })

  it('모서리는 버튼·입력칸·카드 0px, 배지 2px이다', () => {
    expect(tokens.radii).toEqual({ button: '0px', input: '0px', card: '0px', badge: '2px' })
  })

  it('포커스 링은 2px 두께의 primary 색이다', () => {
    expect(tokens.focusRing.width).toBe('2px')
    expect(tokens.focusRing.color).toBe(tokens.colors.primary)
  })

  it('색 값이 원본 스펙 §3.7과 같다', () => {
    expect(tokens.colors).toEqual({
      canvas: '#FFFFFF',
      surface1: '#F4F4F4',
      ink: '#161616',
      inkMuted: '#525252',
      hairline: '#E0E0E0',
      controlBorder: '#8D8D8D',
      primary: '#0F62FE',
      onPrimary: '#FFFFFF',
      primaryPressed: '#002D9C',
      redText: '#A2191F',
      redBg: '#FFF1F1',
      redBorder: '#DA1E28',
      dangerFill: '#DA1E28',
      yellowText: '#684E00',
      yellowBg: '#FCF4D6',
      yellowBorder: '#F1C21B',
      passText: '#0E6027',
      passBg: '#DEFBE6',
      passBorder: '#24A148',
      phraseText: '#0043CE',
      phraseBg: '#EDF5FF',
    })
  })

  it('글꼴 스택이 스펙과 같다', () => {
    expect(tokens.fonts.sans).toBe(
      '"IBM Plex Sans", "IBM Plex Sans KR", "IBM Plex Sans Thai", "Noto Sans SC", sans-serif',
    )
    expect(tokens.fonts.mono).toBe('"IBM Plex Mono", monospace')
  })

  it('글자 크기·줄 높이가 스펙과 같다', () => {
    expect(tokens.fontSizes).toEqual({
      staffBody: '17px',
      patientBody: '18px',
      cardTitle: '24px',
      subhead: '20px',
      printBody: '12pt',
      printTitle: '16pt',
    })
    expect(tokens.lineHeights.body).toBe(1.5)
  })

  it('간격·버튼 안쪽 여백·터치 대상이 스펙과 같다', () => {
    expect(tokens.spacing).toEqual({
      1: '4px',
      2: '8px',
      3: '12px',
      4: '16px',
      5: '24px',
      6: '32px',
      7: '48px',
    })
    expect(tokens.button.padding).toBe('12px 16px')
    expect(tokens.touchTarget.min).toBe('44px')
  })

  it('필수 글자 쌍을 모두 포함한다', () => {
    const c = tokens.colors
    const pairs = textPairs.map(({ fg, bg }) => `${fg}/${bg}`)
    const expected = [
      [c.ink, c.canvas],
      [c.ink, c.surface1],
      [c.inkMuted, c.canvas],
      [c.inkMuted, c.surface1],
      [c.onPrimary, c.primary],
      [c.onPrimary, c.primaryPressed],
      [c.primary, c.canvas],
      [c.redText, c.redBg],
      [c.yellowText, c.yellowBg],
      [c.passText, c.passBg],
      [c.phraseText, c.phraseBg],
      [c.onPrimary, c.dangerFill],
    ]
    for (const [fg, bg] of expected) {
      expect(pairs).toContain(`${fg}/${bg}`)
    }
  })

  it('필수 비글자 쌍을 모두 포함한다', () => {
    const c = tokens.colors
    const pairs = nonTextPairs.map(({ fg, bg }) => `${fg}/${bg}`)
    expect(pairs).toEqual([
      `${c.controlBorder}/${c.canvas}`,
      `${c.controlBorder}/${c.surface1}`,
      `${tokens.focusRing.color}/${c.canvas}`,
      `${tokens.focusRing.color}/${c.surface1}`,
    ])
  })
})
