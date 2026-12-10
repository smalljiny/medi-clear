// 토큰 객체를 CSS 사용자 정의 속성으로 바꾼다
// 이 파일은 다른 모듈을 import하지 않는다(tokens.css 생성 스크립트가 Node 타입 제거로 직접 불러온다)
//
// 이름 규칙(결정적):
// 1. 객체 경로를 위에서 아래로 따라가며 각 키를 camelCase → kebab-case로 바꾸고 '-'로 잇는다
// 2. 맨 위 그룹 이름은 GROUP_PREFIXES 표에 있으면 표의 단수형 접두어로 바꾸고, 없으면 그대로 쓴다
//    (예: colors.primary → --color-primary, fontSizes.staffBody → --font-size-staff-body,
//     focusRing.width → --focus-ring-width, spacing.1 → --spacing-1)
// 3. 값이 문자열·숫자인 잎만 변수가 된다. 그 밖의 값(배열·boolean·null 등)은 예외를 던진다
//    (색 쌍 목록은 tokens 밖의 별도 export다)
// 4. 순서는 Object.entries 순서를 따른다(정수 모양 키가 오름차순으로 먼저, 나머지는 선언 순서)
// 5. 이름은 소문자·숫자·'-'만 쓰고, 값에 ';'·'{'·'}'·줄바꿈이 있으면 예외를 던진다(생성 CSS 보호).
//    펼친 이름이 겹쳐도 예외를 던진다

type TokenValue = string | number | TokenTree
export type TokenTree = { readonly [key: string]: TokenValue }

// 복수형 그룹 이름 → 단수형 접두어(kebab-case). 's'를 기계적으로 떼면 'status'가 'statu'가 되므로 표로 고정한다
const GROUP_PREFIXES: Readonly<Record<string, string>> = {
  colors: 'color',
  fonts: 'font',
  fontSizes: 'font-size',
  lineHeights: 'line-height',
  fontWeights: 'font-weight',
  radii: 'radius',
}

const VALID_NAME = /^--[a-z0-9]+(-[a-z0-9]+)*$/
const UNSAFE_VALUE = /[;{}\r\n]/

function toKebab(key: string): string {
  return key.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`)
}

function groupPrefix(group: string): string {
  return Object.hasOwn(GROUP_PREFIXES, group) ? (GROUP_PREFIXES[group] as string) : toKebab(group)
}

function toDeclaration(path: readonly string[], value: string | number): [string, string] {
  const name = `--${path.join('-')}`
  const text = String(value)
  if (!VALID_NAME.test(name)) throw new Error(`Invalid CSS variable name: ${name}`)
  if (UNSAFE_VALUE.test(text)) throw new Error(`Unsafe CSS value at ${name}`)
  return [name, text]
}

function walk(node: TokenTree, path: readonly string[]): [string, string][] {
  return Object.entries(node).flatMap(([key, value]): [string, string][] => {
    const nextPath = [...path, path.length === 0 ? groupPrefix(key) : toKebab(key)]
    if (typeof value === 'string' || typeof value === 'number') {
      return [toDeclaration(nextPath, value)]
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(`Unsupported token value at --${nextPath.join('-')}`)
    }
    return walk(value as TokenTree, nextPath)
  })
}

export function flattenTokens(tokens: TokenTree): [string, string][] {
  const entries = walk(tokens, [])
  const seen = new Set<string>()
  for (const [name] of entries) {
    if (seen.has(name)) throw new Error(`Duplicate CSS variable name: ${name}`)
    seen.add(name)
  }
  return entries
}

// 생성된 tokens.css의 첫 줄. 생성 스크립트가 쓰고 동기화 테스트가 떼어 낸다
export const TOKENS_CSS_HEADER =
  '/* 생성 파일: tokens.ts에서 `npm run tokens:css`로 다시 만든다. 손으로 고치지 않는다 */'

export function toCssText(tokens: TokenTree): string {
  const declarations = flattenTokens(tokens).map(([name, value]) => `  ${name}: ${value};`)
  return [':root {', ...declarations, '}', ''].join('\n')
}
