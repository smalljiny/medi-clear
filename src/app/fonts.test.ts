import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tokens } from '../styles/tokens.ts'
import { parseSideEffectImports } from '../test/entryImports.ts'

// 의료진 앱과 환자 화면 두 진입점을 같은 기준으로 검사한다
const ENTRIES = [
  ['src/main.tsx', join(import.meta.dirname, '..', 'main.tsx')],
  ['src/patient/main.tsx', join(import.meta.dirname, '..', 'patient', 'main.tsx')],
] as const

// 토큰의 글꼴 스택에서 따옴표로 감싼 글꼴 이름을 @fontsource 패키지 이름으로 바꾼다
// (예: "IBM Plex Sans KR" → ibm-plex-sans-kr). 일반 글꼴(sans-serif 등)은 따옴표가 없어 빠진다
const FONT_PACKAGES = Object.values(tokens.fonts).flatMap((stack) =>
  [...stack.matchAll(/"([^"]+)"/g)].map(([, name = '']) => name.toLowerCase().replaceAll(' ', '-')),
)
const FONT_WEIGHTS = Object.values(tokens.fontWeights).map(String)

describe('진입점 글꼴 import', () => {
  it.each(ENTRIES)(
    '%s: 토큰의 글꼴 5개 패키지를 토큰 굵기(400·600)로만 정확히 불러온다',
    (_name, entryPath) => {
      const entryText = readFileSync(entryPath, 'utf8')
      const fontImports = parseSideEffectImports(entryText).filter((spec) =>
        spec.startsWith('@fontsource/'),
      )

      const expected = FONT_PACKAGES.flatMap((pkg) =>
        FONT_WEIGHTS.map((weight) => `@fontsource/${pkg}/${weight}.css`),
      )

      expect(FONT_PACKAGES).toHaveLength(5)
      expect([...fontImports].sort()).toEqual([...expected].sort())
    },
  )
})
