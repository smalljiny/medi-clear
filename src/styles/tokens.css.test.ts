import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseSideEffectImports } from '../test/entryImports.ts'
import { flattenTokens, TOKENS_CSS_HEADER, toCssText } from './cssText.ts'
import { tokens } from './tokens.ts'

const root = join(import.meta.dirname, '..', '..')
// CRLF 체크아웃(core.autocrlf)에서도 생성 결과(LF)와 비교할 수 있게 줄바꿈을 맞춘다
const cssText = readFileSync(join(root, 'src', 'styles', 'tokens.css'), 'utf8').replace(
  /\r\n/g,
  '\n',
)
const entryText = readFileSync(join(root, 'src', 'main.tsx'), 'utf8')

const DECLARATION = /^\s*(--[a-z0-9-]+):\s*(.*);\s*$/

// tokens.css의 `--이름: 값;` 줄을 { 이름 → 값 }으로 읽는다
function parseCssVariables(text: string): Map<string, string> {
  const variables = new Map<string, string>()
  for (const line of text.split('\n')) {
    const match = DECLARATION.exec(line)
    if (match) variables.set(match[1] as string, match[2] as string)
  }
  return variables
}

describe('tokens.css 동기화', () => {
  it('첫 줄은 생성 파일 주석이다', () => {
    expect(cssText.split('\n')[0]).toBe(TOKENS_CSS_HEADER)
  })

  it('생성 주석을 뺀 본문이 toCssText(tokens)와 같다', () => {
    const headerEnd = cssText.indexOf('\n')
    expect(headerEnd).toBeGreaterThan(-1)
    expect(cssText.slice(headerEnd + 1)).toBe(toCssText(tokens))
  })

  it('CSS 변수 이름·값이 flattenTokens(tokens)와 양방향으로 같다', () => {
    const fromCss = parseCssVariables(cssText)
    const fromTokens = new Map(flattenTokens(tokens))
    expect([...fromCss.keys()].sort()).toEqual([...fromTokens.keys()].sort())
    for (const [name, value] of fromTokens) {
      expect(fromCss.get(name), name).toBe(value)
    }
  })
})

describe('앱 진입점', () => {
  it('src/main.tsx가 ./styles/tokens.css를 import한다', () => {
    expect(parseSideEffectImports(entryText)).toContain('./styles/tokens.css')
  })
})
