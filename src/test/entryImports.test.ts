import { describe, expect, it } from 'vitest'
import { parseSideEffectImports } from './entryImports.ts'

describe('parseSideEffectImports', () => {
  it('큰따옴표 side-effect import를 뽑는다', () => {
    expect(parseSideEffectImports('import "./styles/tokens.css"\n')).toEqual([
      './styles/tokens.css',
    ])
  })

  it('작은따옴표 side-effect import를 뽑는다', () => {
    expect(parseSideEffectImports("import '@fontsource/ibm-plex-sans/400.css';\n")).toEqual([
      '@fontsource/ibm-plex-sans/400.css',
    ])
  })

  it('주석 안의 import는 무시한다', () => {
    const text = [
      "// import './line-comment.css'",
      '/* import "./block-comment.css" */',
      '/*',
      " import './multi-line.css'",
      '*/',
      "import './real.css'",
    ].join('\n')
    expect(parseSideEffectImports(text)).toEqual(['./real.css'])
  })

  it('템플릿 문자열 안의 import 문은 무시한다', () => {
    const text = "const s = `\nimport './fake.css'\n`\nimport './real.css'\n"
    expect(parseSideEffectImports(text)).toEqual(['./real.css'])
  })

  it('바인딩이 있는 일반 import 문은 제외한다', () => {
    const text = [
      "import { StrictMode } from 'react'",
      "import App from './app/App.tsx'",
      "import * as ns from './ns.ts'",
      "import type { X } from './types.ts'",
      "import './side-effect.css'",
    ].join('\n')
    expect(parseSideEffectImports(text)).toEqual(['./side-effect.css'])
  })
})
