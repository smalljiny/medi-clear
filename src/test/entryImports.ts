// 진입 파일 텍스트에서 바인딩 없는 side-effect import(`import "<spec>"`)의 지정자를 뽑는다(테스트 전용)
// 주석(`//`·`/* */`)과 템플릿 문자열 안의 import는 무시한다. 문자열 안의 `//`·`/*`는 주석으로 보지 않는다

const SIDE_EFFECT_IMPORT = /(?:^|[;\n])[ \t]*import[ \t]*(['"])([^'"\n]+)\1/g

// 주석을 같은 길이의 공백으로 바꾼다(줄바꿈은 남겨 줄 경계를 지킨다)
function stripComments(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i] as string
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      out += ' '.repeat(stop - i)
      i = stop
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
    } else if (ch === '`') {
      // 템플릿 문자열 안의 import 문은 코드가 아니므로 내용을 지운다(줄바꿈은 남김)
      const stop = skipString(text, i, ch)
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
    } else if (ch === '"' || ch === "'") {
      const stop = skipString(text, i, ch)
      out += text.slice(i, stop)
      i = stop
    } else {
      out += ch
      i += 1
    }
  }
  return out
}

// 따옴표 quote로 시작한 문자열의 끝 다음 위치를 돌려준다(이스케이프 고려)
function skipString(text: string, start: number, quote: string): number {
  let i = start + 1
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\') {
      i += 2
    } else if (ch === quote) {
      return i + 1
    } else if (ch === '\n' && quote !== '`') {
      return i
    } else {
      i += 1
    }
  }
  return text.length
}

export function parseSideEffectImports(text: string): string[] {
  const code = stripComments(text)
  return [...code.matchAll(SIDE_EFFECT_IMPORT)].map((match) => match[2] as string)
}
