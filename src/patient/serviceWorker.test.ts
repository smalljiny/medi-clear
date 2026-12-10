import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Service Worker 등록은 환자 화면 진입점에서만 한다(의료진 앱은 오프라인 대상이 아니다)
const read = (...parts: string[]) => readFileSync(join(import.meta.dirname, ...parts), 'utf8')
const REGISTER_IMPORT = /import\s*\{\s*registerSW\s*\}\s*from\s*['"]virtual:pwa-register['"]/
const REGISTER_CALL = /registerSW\(\s*\{\s*immediate:\s*true\s*\}\s*\)/

describe('Service Worker 등록 위치', () => {
  it('src/patient/main.tsx가 virtual:pwa-register의 registerSW를 immediate로 부른다', () => {
    const text = read('main.tsx')
    expect(text).toMatch(REGISTER_IMPORT)
    expect(text).toMatch(REGISTER_CALL)
  })

  it('src/main.tsx(의료진 앱)에는 등록 코드가 없다', () => {
    const text = read('..', 'main.tsx')
    expect(text).not.toMatch(/registerSW|virtual:pwa-register/)
  })
})
