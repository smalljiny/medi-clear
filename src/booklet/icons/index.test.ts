// 교육 아이콘 목록 테스트: 교육 코드 15개 모두 아이콘이 있고, 기본 아이콘(✓·✕)과 겹치지 않는다
import { describe, expect, it } from 'vitest'
import { EDUCATION_CODES } from '../../phrases/schema.ts'
import { DONT_ICON, EDUCATION_ICONS, TODO_ICON } from './index.ts'

describe('EDUCATION_ICONS', () => {
  it('교육 코드 15개 모두를 키로 가지고 다른 키는 없다', () => {
    expect(Object.keys(EDUCATION_ICONS).sort()).toEqual([...EDUCATION_CODES].sort())
  })

  it('코드마다 비어 있지 않은 서로 다른 아이콘 주소를 가진다', () => {
    const urls = EDUCATION_CODES.map((code) => EDUCATION_ICONS[code])
    for (const url of urls) expect(url.length).toBeGreaterThan(0)
    expect(new Set([...urls, TODO_ICON, DONT_ICON]).size).toBe(EDUCATION_CODES.length + 2)
  })
})
