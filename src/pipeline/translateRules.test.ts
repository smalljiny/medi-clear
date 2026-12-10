import { describe, expect, it } from 'vitest'
import { isBackText, isForwardText } from './translateRules.ts'

describe('translateRules', () => {
  it.each([
    ['빈 문자열', ''],
    ['공백뿐', ' \n\t '],
    ['한글이 남은 번역문', 'Take 한 알.'],
    ['1,201자', 'a'.repeat(1_201)],
  ])('isBackText: %s는 back에 보내지 않는다', (_label, text) => {
    expect(isBackText(text)).toBe(false)
  })

  it('isBackText: 한글 없는 1,200자 번역문은 보낸다', () => {
    expect(isBackText('a'.repeat(1_200))).toBe(true)
  })

  it.each([
    ['공백뿐', '  '],
    ['301자', '가'.repeat(301)],
  ])('isForwardText: %s는 forward에 보내지 않는다', (_label, ko) => {
    expect(isForwardText(ko)).toBe(false)
  })
})
