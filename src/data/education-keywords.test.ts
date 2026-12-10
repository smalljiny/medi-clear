import { describe, expect, it } from 'vitest'
import keywords from './education-keywords.ko.json'
import koJson from './i18n/ko.json'

describe('education-keywords.ko.json', () => {
  it('키 집합이 ko.json education 키 집합과 같다', () => {
    expect(Object.keys(keywords).sort()).toEqual(Object.keys(koJson.education).sort())
  })

  it('모든 값은 배열이고 모든 키워드는 비지 않은 문자열이다', () => {
    for (const list of Object.values(keywords)) {
      expect(Array.isArray(list)).toBe(true)
      for (const word of list as unknown[]) {
        expect(typeof word).toBe('string')
        expect((word as string).trim().length).toBeGreaterThan(0)
      }
    }
  })
})
