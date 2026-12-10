import { describe, expect, it } from 'vitest'
import {
  checkFonts,
  classifyFontFiles,
  compareCssVariables,
  normalizeCssValue,
} from './checkDistLib.ts'

// 픽스처 이름은 Story 5 빌드(dist/assets)의 실제 산출물 이름에서 가져왔다
const REAL_FONT_NAMES = [
  'ibm-plex-sans-latin-400-normal-CYLoc0-x.woff2',
  'ibm-plex-sans-latin-600-normal-Cu4Hd6ag.woff2',
  'ibm-plex-sans-kr-0-400-normal-DEF_oZFa.woff2',
  'ibm-plex-sans-kr-100-600-normal-ZYmKSXu1.woff2',
  'ibm-plex-sans-thai-thai-400-normal-DKc8V4lk.woff2',
  'ibm-plex-sans-thai-latin-600-normal-P_JjY83V.woff2',
  'noto-sans-sc-100-400-normal-BT1M_hxC.woff2',
  'noto-sans-sc-latin-600-normal-BtwlK1Ui.woff2',
  'ibm-plex-mono-latin-400-normal-VQZwGNOI.woff2',
  'ibm-plex-mono-latin-600-normal-hF_k_r_K.woff2',
]

describe('normalizeCssValue', () => {
  it('소문자로 바꾸고 공백을 지우며 3자리 hex를 6자리로 펼친다', () => {
    expect(normalizeCssValue('#FFF')).toBe('#ffffff')
    expect(normalizeCssValue(' 12px 16px ')).toBe('12px16px')
    expect(normalizeCssValue('"IBM Plex Mono", monospace')).toBe('"ibmplexmono",monospace')
    expect(normalizeCssValue('#0F62FE')).toBe('#0f62fe')
  })
})

describe('compareCssVariables', () => {
  const expected: [string, string][] = [
    ['--color-canvas', '#FFFFFF'],
    ['--button-padding', '12px 16px'],
  ]

  it('모든 변수가 같은 값(정규화 후)이면 차이가 없다', () => {
    const css = ':root{--color-canvas:#fff;--button-padding:12px 16px}'
    expect(compareCssVariables(css, expected)).toEqual({ missing: [], mismatched: [] })
  })

  it('빠진 변수 이름을 보고한다', () => {
    const css = ':root{--color-canvas:#fff}'
    expect(compareCssVariables(css, expected)).toEqual({
      missing: ['--button-padding'],
      mismatched: [],
    })
  })

  it('값이 다른 변수를 보고한다', () => {
    const css = ':root{--color-canvas:#000;--button-padding:12px 16px}'
    expect(compareCssVariables(css, expected)).toEqual({
      missing: [],
      mismatched: [{ name: '--color-canvas', expected: '#FFFFFF', actual: '#000' }],
    })
  })

  it('주석 속 선언과 BEM 선택자는 무시하고 !important는 떼어 비교한다', () => {
    const css =
      '/*! --button-padding: 1px */.btn--x:hover{color:red}:root{/* --color-canvas: old */--color-canvas:#fff !important}'
    expect(compareCssVariables(css, expected)).toEqual({
      missing: ['--button-padding'],
      mismatched: [],
    })
  })

  it('같은 변수를 다른 값으로 덮어쓰면 불일치로 본다', () => {
    const css =
      ':root{--color-canvas:#fff;--button-padding:12px 16px}@media print{:root{--color-canvas:#000}}'
    expect(compareCssVariables(css, expected).mismatched).toEqual([
      { name: '--color-canvas', expected: '#FFFFFF', actual: '#000' },
    ])
  })

  it('var() 참조는 선언으로 보지 않는다', () => {
    const css = 'body{color:var(--color-canvas)}'
    expect(compareCssVariables(css, expected).missing).toEqual([
      '--color-canvas',
      '--button-padding',
    ])
  })
})

describe('classifyFontFiles', () => {
  it('실제 산출물 이름을 패키지와 굵기로 분류한다', () => {
    const result = classifyFontFiles(REAL_FONT_NAMES)
    expect(result.unclassified).toEqual([])
    expect(result.classified.map((f) => [f.pkg, f.weight])).toEqual([
      ['ibm-plex-sans', 400],
      ['ibm-plex-sans', 600],
      ['ibm-plex-sans-kr', 400],
      ['ibm-plex-sans-kr', 600],
      ['ibm-plex-sans-thai', 400],
      ['ibm-plex-sans-thai', 600],
      ['noto-sans-sc', 400],
      ['noto-sans-sc', 600],
      ['ibm-plex-mono', 400],
      ['ibm-plex-mono', 600],
    ])
  })

  it('접두사가 겹치면 가장 긴 패키지 이름을 고른다', () => {
    const result = classifyFontFiles([
      'ibm-plex-sans-kr-latin-400-normal-7kwLL-e3.woff2',
      'ibm-plex-sans-thai-latin-400-normal-YXrLwNa7.woff2',
      'ibm-plex-sans-latin-400-normal-CYLoc0-x.woff2',
    ])
    expect(result.classified.map((f) => f.pkg)).toEqual([
      'ibm-plex-sans-kr',
      'ibm-plex-sans-thai',
      'ibm-plex-sans',
    ])
  })

  it('해시 접미사가 없는 이름도 굵기를 읽는다', () => {
    const result = classifyFontFiles(['ibm-plex-mono-latin-600-normal.woff2'])
    expect(result.classified.map((f) => [f.pkg, f.weight])).toEqual([['ibm-plex-mono', 600]])
  })

  it('알 수 없는 패키지나 굵기 형식은 분류하지 않는다', () => {
    const result = classifyFontFiles(['roboto-latin-400-normal-abc.woff2', 'ibm-plex-sans-x.woff2'])
    expect(result.classified).toEqual([])
    expect(result.unclassified).toEqual([
      'roboto-latin-400-normal-abc.woff2',
      'ibm-plex-sans-x.woff2',
    ])
  })
})

describe('checkFonts', () => {
  it('5개 패키지 × 400·600이 모두 있으면 문제가 없다', () => {
    expect(checkFonts(classifyFontFiles(REAL_FONT_NAMES))).toEqual([])
  })

  it('패키지가 빠지면 빠진 굵기마다 보고한다', () => {
    const names = REAL_FONT_NAMES.filter((n) => !n.startsWith('noto-sans-sc'))
    expect(checkFonts(classifyFontFiles(names))).toEqual([
      'noto-sans-sc 400 글꼴 파일이 없습니다',
      'noto-sans-sc 600 글꼴 파일이 없습니다',
    ])
  })

  it('굵기 300 파일이 있으면 보고한다', () => {
    const names = [...REAL_FONT_NAMES, 'ibm-plex-sans-latin-300-normal-AbCdEfGh.woff2']
    expect(checkFonts(classifyFontFiles(names))).toEqual([
      '허용하지 않는 굵기 300: ibm-plex-sans-latin-300-normal-AbCdEfGh.woff2',
    ])
  })

  it('분류되지 않은 글꼴 파일을 보고한다', () => {
    const names = [...REAL_FONT_NAMES, 'roboto-latin-400-normal-abc.woff2']
    expect(checkFonts(classifyFontFiles(names))).toEqual([
      '분류되지 않은 글꼴 파일: roboto-latin-400-normal-abc.woff2',
    ])
  })
})
