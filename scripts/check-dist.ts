// 빌드 산출물 검사: `npm run check:dist`
// dist/assets의 CSS에 모든 토큰 변수가 tokens.ts와 같은 값으로 있는지,
// 5개 글꼴 패키지 × 굵기 400·600의 .woff2가 있고 다른 굵기가 없는지 본다. 문제가 있으면 exit 1
// 종료는 process.exitCode로만 정한다(파이프 출력에서 process.exit가 버퍼를 버리지 않도록)

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flattenTokens } from '../src/styles/cssText.ts'
import { tokens } from '../src/styles/tokens.ts'
import { checkFonts, classifyFontFiles, compareCssVariables } from './checkDistLib.ts'

const assetsDir = join(import.meta.dirname, '..', 'dist', 'assets')

function findProblems(dir: string): string[] {
  const files = readdirSync(dir)
  const cssText = files
    .filter((name) => name.endsWith('.css'))
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n')
  const css = compareCssVariables(cssText, flattenTokens(tokens))
  return [
    ...css.missing.map((name) => `토큰 변수 없음: ${name}`),
    ...css.mismatched.map((m) => `토큰 값 다름: ${m.name} 기대 ${m.expected}, 실제 ${m.actual}`),
    ...checkFonts(classifyFontFiles(files.filter((name) => name.endsWith('.woff2')))),
  ]
}

if (!existsSync(assetsDir)) {
  process.stderr.write('dist/assets가 없습니다. 먼저 `npm run build`를 실행하세요.\n')
  process.exitCode = 1
} else {
  const problems = findProblems(assetsDir)
  if (problems.length > 0) {
    process.stderr.write(`${['check:dist 실패:', ...problems.map((p) => `- ${p}`)].join('\n')}\n`)
    process.exitCode = 1
  } else {
    process.stdout.write('check:dist 통과: 토큰 변수와 글꼴 파일이 모두 맞습니다.\n')
  }
}
