import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseSideEffectImports } from '../test/entryImports.ts'

const root = join(import.meta.dirname, '..', '..')
const cssText = readFileSync(join(root, 'src', 'app', 'app.css'), 'utf8')
const entryText = readFileSync(join(root, 'src', 'main.tsx'), 'utf8')

// 공백을 하나로 줄여 규칙 비교를 줄바꿈·들여쓰기와 무관하게 한다
const compact = cssText.replace(/\s+/g, ' ')

describe('app.css', () => {
  it('진입점이 tokens.css 다음에 app.css를 불러온다', () => {
    const imports = parseSideEffectImports(entryText)
    const tokensAt = imports.indexOf('./styles/tokens.css')
    const appAt = imports.indexOf('./app/app.css')

    expect(tokensAt).toBeGreaterThanOrEqual(0)
    expect(appAt).toBeGreaterThan(tokensAt)
  })

  it('본문 글자 크기는 의료진 본문 토큰(17px)이다', () => {
    expect(compact).toMatch(/body \{[^}]*font-size: var\(--font-size-staff-body\);/)
  })

  it('모든 포커스 가능 요소에 2px primary 포커스 링을 둔다', () => {
    for (const selector of ['button', 'input', 'select', 'textarea', '[tabindex]', 'a']) {
      expect(compact).toContain(`${selector}:focus-visible`)
    }
    expect(compact).toMatch(
      /:focus-visible \{ outline: 2px solid var\(--color-primary\); outline-offset: 2px; \}/,
    )
  })

  it('색 값은 CSS 변수만 쓴다', () => {
    expect(cssText).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(cssText).not.toMatch(/rgba?\(/)
  })
})
