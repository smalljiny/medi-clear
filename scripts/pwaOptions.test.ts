import { describe, expect, it } from 'vitest'
import { isApiRequest, pwaOptions } from './pwaOptions.ts'

// 런타임 캐시 규칙의 urlPattern이 함수일 때 workbox가 넘기는 인자 모양
const route = (href: string) => ({ url: new URL(href) })

describe('pwaOptions', () => {
  it('generateSW로 만들고 등록 코드는 넣지 않으며(직접 등록) 매니페스트는 만들지 않는다', () => {
    expect(pwaOptions.strategies).toBe('generateSW')
    expect(pwaOptions.injectRegister).toBeNull()
    expect(pwaOptions.manifest).toBe(false)
    expect(pwaOptions.registerType).toBe('autoUpdate')
  })

  it('Service Worker 범위는 환자 화면(/p/)뿐이다', () => {
    expect(pwaOptions.scope).toBe('/p/')
  })

  it('html·js·css와 svg를 미리 캐시한다', () => {
    expect(pwaOptions.workbox?.globPatterns).toEqual(['**/*.{js,css,html}', '**/*.svg'])
  })

  // 범위가 /p/라 Service Worker는 의료진 앱 파일을 쓰지 않는다: 환자 휴대폰이 받지 않게 미리 캐시에서 뺀다
  it('의료진 앱 진입 HTML과 main 번들은 미리 캐시하지 않는다', () => {
    expect(pwaOptions.workbox?.globIgnores).toEqual([
      'index.html',
      'assets/main-*.js',
      'assets/main-*.css',
    ])
  })

  it('탐색 요청은 /p/ 아래만 환자 화면 HTML로 대체한다', () => {
    expect(pwaOptions.workbox?.navigateFallback).toBe('/p/index.html')
    const allow = pwaOptions.workbox?.navigateFallbackAllowlist ?? []
    expect(allow).toHaveLength(1)
    expect(allow.some((re) => re.test('/p/'))).toBe(true)
    expect(allow.some((re) => re.test('/'))).toBe(false)
    expect(allow.some((re) => re.test('/print/p/'))).toBe(false)
  })

  it('글꼴(.woff2)은 CacheFirst, /api/는 NetworkOnly로 받는다', () => {
    const rules = pwaOptions.workbox?.runtimeCaching ?? []
    expect(rules.map((rule) => rule.handler)).toEqual(['CacheFirst', 'NetworkOnly'])
    const [font, api] = rules
    const fontPattern = font?.urlPattern
    if (!(fontPattern instanceof RegExp))
      throw new Error('글꼴 규칙의 urlPattern은 정규식이어야 한다')
    expect(fontPattern.test('http://localhost/assets/a-123.woff2')).toBe(true)
    expect(fontPattern.test('http://localhost/assets/a-123.woff')).toBe(false)
    expect(api?.urlPattern).toBe(isApiRequest)
    expect(font?.options?.cacheName).toBe('patient-fonts')
    expect(font?.options?.expiration?.maxEntries).toBe(60)
  })
})

describe('isApiRequest', () => {
  it.each([
    ['http://localhost:4173/api/question', true],
    ['https://example.com/api/booklet?x=1', true],
    ['http://localhost:4173/p/api/question', false],
    ['http://localhost:4173/apis/question', false],
    ['http://localhost:4173/p/', false],
  ])('%s → %s', (href, expected) => {
    expect(isApiRequest(route(href))).toBe(expected)
  })
})
