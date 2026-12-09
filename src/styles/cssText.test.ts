import { describe, expect, it } from 'vitest'
import { flattenTokens, toCssText } from './cssText.ts'
import { tokens } from './tokens.ts'

describe('flattenTokens', () => {
  it('그룹 이름을 단수형으로, camelCase를 kebab-case로 바꾼다', () => {
    const map = new Map(flattenTokens(tokens))
    expect(map.get('--color-primary')).toBe('#0F62FE')
    expect(map.get('--color-ink-muted')).toBe('#525252')
    expect(map.get('--focus-ring-width')).toBe('2px')
    expect(map.get('--font-size-staff-body')).toBe('17px')
    expect(map.get('--font-weight-emphasis')).toBe('600')
    expect(map.get('--line-height-body')).toBe('1.5')
    expect(map.get('--radius-badge')).toBe('2px')
    expect(map.get('--spacing-1')).toBe('4px')
    expect(map.get('--button-padding')).toBe('12px 16px')
    expect(map.get('--touch-target-min')).toBe('44px')
  })

  it('이름이 중복되지 않는다', () => {
    const names = flattenTokens(tokens).map(([name]) => name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('입력 순서대로 결정적으로 펼친다', () => {
    expect(flattenTokens({ b: { y: 1 }, a: { x: 'v' } })).toEqual([
      ['--b-y', '1'],
      ['--a-x', 'v'],
    ])
  })

  it('여러 단계로 중첩된 객체도 펼친다', () => {
    expect(flattenTokens({ shadows: { cardHover: { offsetX: '1px' } } })).toEqual([
      ['--shadows-card-hover-offset-x', '1px'],
    ])
  })

  it('표에 없는 그룹 이름은 끝의 s를 떼지 않는다', () => {
    expect(flattenTokens({ status: { ok: 'a' } })).toEqual([['--status-ok', 'a']])
  })

  it('CSS 이름으로 쓸 수 없는 키는 예외를 던진다', () => {
    expect(() => flattenTokens({ colors: { Primary: 'a' } })).toThrow('Invalid CSS variable name')
    expect(() => flattenTokens({ colors: { 'a b': 'a' } })).toThrow('Invalid CSS variable name')
  })

  it('CSS 규칙을 깨는 값은 예외를 던진다', () => {
    expect(() => flattenTokens({ colors: { ink: 'red; } body {' } })).toThrow('Unsafe CSS value')
    expect(() => flattenTokens({ colors: { ink: 'a\nb' } })).toThrow('Unsafe CSS value')
  })

  it('문자열·숫자·배열·객체가 아닌 값은 예외를 던진다', () => {
    const bad = { colors: { ink: null } } as unknown as Parameters<typeof flattenTokens>[0]
    expect(() => flattenTokens(bad)).toThrow('Unsupported token value at --color-ink')
  })

  it('배열 값은 예외를 던진다', () => {
    const bad = { list: ['a', 'b'] } as unknown as Parameters<typeof flattenTokens>[0]
    expect(() => flattenTokens(bad)).toThrow('Unsupported token value at --list')
  })

  it('펼친 이름이 겹치면 예외를 던진다', () => {
    expect(() => flattenTokens({ colors: { redText: 'a', red: { text: 'b' } } })).toThrow(
      '--color-red-text',
    )
  })
})

describe('toCssText', () => {
  it(':root 블록 안에 토큰마다 한 줄씩 선언한다', () => {
    const css = toCssText(tokens)
    const lines = css.trimEnd().split('\n')
    expect(lines[0]).toBe(':root {')
    expect(lines.at(-1)).toBe('}')
    const declarations = lines.slice(1, -1)
    const flat = flattenTokens(tokens)
    expect(declarations).toHaveLength(flat.length)
    expect(declarations).toEqual(flat.map(([name, value]) => `  ${name}: ${value};`))
  })

  it('개행으로 끝난다', () => {
    expect(toCssText({ a: { b: 'c' } })).toBe(':root {\n  --a-b: c;\n}\n')
  })
})
