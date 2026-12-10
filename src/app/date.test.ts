import { afterEach, describe, expect, it, vi } from 'vitest'
import { todayLocal } from './date.ts'

describe('todayLocal', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('vi.setSystemTime으로 고정한 현지 날짜를 돌려준다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 5, 23, 59))
    expect(todayLocal()).toBe('2026-01-05')
  })

  it('현지 자정 직후도 현지 날짜다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 31, 0, 1))
    expect(todayLocal()).toBe('2026-12-31')
  })

  it('인자로 받은 시각의 현지 날짜를 돌려준다', () => {
    expect(todayLocal(new Date(2027, 8, 9, 12))).toBe('2027-09-09')
  })
})
