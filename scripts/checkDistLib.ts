// 빌드 산출물(dist/assets) 검사 도우미: 토큰 CSS 변수와 글꼴 파일
// Node 내장 타입 제거로 실행하므로 지울 수 있는 문법만 쓴다

// 자체 호스팅 글꼴 패키지(Story 5). 접두사가 겹치므로 분류는 긴 이름부터 본다
export const FONT_PACKAGES = [
  'ibm-plex-sans',
  'ibm-plex-sans-kr',
  'ibm-plex-sans-thai',
  'noto-sans-sc',
  'ibm-plex-mono',
] as const

export const ALLOWED_WEIGHTS = [400, 600] as const

export type FontPackage = (typeof FONT_PACKAGES)[number]

export type ClassifiedFont = {
  readonly name: string
  readonly pkg: FontPackage
  readonly weight: number
}

export type FontClassification = {
  readonly classified: readonly ClassifiedFont[]
  readonly unclassified: readonly string[]
}

export type CssMismatch = {
  readonly name: string
  readonly expected: string
  readonly actual: string
}

export type CssComparison = {
  readonly missing: readonly string[]
  readonly mismatched: readonly CssMismatch[]
}

// 사용자 정의 속성 선언(`--name: value`)만 잡는다. 선언은 '{'나 ';' 바로 뒤에서만 시작하므로
// var(--name) 참조와 BEM 선택자(.btn--x:hover)는 제외된다. 주석은 먼저 지운다
const DECLARATION = /(?<=[{;]\s*)(--[a-zA-Z0-9-]+)\s*:\s*([^;}]*)/g
const COMMENT = /\/\*[\s\S]*?\*\//g
const IMPORTANT = /\s*!important\s*$/i
const SHORT_HEX = /#([0-9a-f])([0-9a-f])([0-9a-f])(?![0-9a-f])/g
// 해시 접미사가 있으면 '-', 없으면 확장자 '.'가 뒤따른다
const WEIGHT = /-(\d{3})-normal(?:-|\.)/

// 압축기가 바꾸는 표기(대소문자, 공백, 3자리 hex)를 같은 형태로 맞춘다
export function normalizeCssValue(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(SHORT_HEX, (_m, r: string, g: string, b: string) => `#${r}${r}${g}${g}${b}${b}`)
}

function collectDeclarations(cssText: string): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const match of cssText.replace(COMMENT, '').matchAll(DECLARATION)) {
    const name = match[1] as string
    const value = (match[2] as string).replace(IMPORTANT, '').trim()
    found.set(name, [...(found.get(name) ?? []), value])
  }
  return found
}

// 기대 변수마다 CSS에 선언이 있는지, 모든 선언 값이 정규화 후 같은지 본다.
// 토큰은 tokens.ts 하나가 원천이므로 미디어 쿼리 등에서 다른 값으로 덮어쓰는 것도 불일치로 본다(의도한 엄격함)
export function compareCssVariables(
  cssText: string,
  expected: readonly (readonly [string, string])[],
): CssComparison {
  const found = collectDeclarations(cssText)
  const missing = expected.filter(([name]) => !found.has(name)).map(([name]) => name)
  const mismatched = expected.flatMap(([name, value]): CssMismatch[] => {
    const actualValues = found.get(name) ?? []
    return actualValues
      .filter((actual) => normalizeCssValue(actual) !== normalizeCssValue(value))
      .map((actual) => ({ name, expected: value, actual }))
  })
  return { missing, mismatched }
}

const PACKAGES_BY_LENGTH = [...FONT_PACKAGES].sort((a, b) => b.length - a.length)

function classifyOne(name: string): ClassifiedFont | undefined {
  const pkg = PACKAGES_BY_LENGTH.find((p) => name.startsWith(`${p}-`))
  const weight = WEIGHT.exec(name)?.[1]
  if (pkg === undefined || weight === undefined) return undefined
  return { name, pkg, weight: Number(weight) }
}

// 파일 이름을 가장 긴 패키지 이름 접두사로 분류하고 `-(\d{3})-normal-`에서 굵기를 읽는다
export function classifyFontFiles(names: readonly string[]): FontClassification {
  const results = names.map((name) => ({ name, font: classifyOne(name) }))
  return {
    classified: results.flatMap((r) => (r.font === undefined ? [] : [r.font])),
    unclassified: results.filter((r) => r.font === undefined).map((r) => r.name),
  }
}

// 5개 패키지 × 굵기 400·600 각각 1개 이상, 그 밖의 굵기 0, 분류되지 않은 파일 0
export function checkFonts(classification: FontClassification): string[] {
  const { classified, unclassified } = classification
  const allowed: readonly number[] = ALLOWED_WEIGHTS
  const missing = FONT_PACKAGES.flatMap((pkg) =>
    ALLOWED_WEIGHTS.filter(
      (weight) => !classified.some((f) => f.pkg === pkg && f.weight === weight),
    ).map((weight) => `${pkg} ${weight} 글꼴 파일이 없습니다`),
  )
  const badWeights = classified
    .filter((f) => !allowed.includes(f.weight))
    .map((f) => `허용하지 않는 굵기 ${f.weight}: ${f.name}`)
  const unknown = unclassified.map((name) => `분류되지 않은 글꼴 파일: ${name}`)
  return [...missing, ...badWeights, ...unknown]
}
