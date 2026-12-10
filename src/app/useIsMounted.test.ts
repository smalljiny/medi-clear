import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useIsMounted } from './useIsMounted.ts'

describe('useIsMounted', () => {
  it('마운트 중에는 true, 언마운트 뒤에는 false를 돌려준다', () => {
    const { result, unmount } = renderHook(() => useIsMounted())
    const isMounted = result.current
    expect(isMounted()).toBe(true)
    unmount()
    expect(isMounted()).toBe(false)
  })
})
