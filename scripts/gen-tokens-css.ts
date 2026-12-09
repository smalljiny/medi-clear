// tokens.ts에서 src/styles/tokens.css를 생성한다: `npm run tokens:css`
// Node 내장 타입 제거로 실행하므로 불러오는 파일은 지울 수 있는 문법만 쓴다

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TOKENS_CSS_HEADER, toCssText } from '../src/styles/cssText.ts'
import { tokens } from '../src/styles/tokens.ts'

const outPath = join(import.meta.dirname, '..', 'src', 'styles', 'tokens.css')

writeFileSync(outPath, `${TOKENS_CSS_HEADER}\n${toCssText(tokens)}`, 'utf8')
