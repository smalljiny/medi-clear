import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PREFS_KEY, parsePrefs, readPrefs, savePrefs, usePrefs } from './usePrefs.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('parsePrefs', () => {
  it.each([
    ['없음', null],
    ['깨진 JSON', '{broken'],
    ['배열', '[1,2]'],
    ['null', 'null'],
    ['숫자 병동 전화', '{"wardPhone":123}'],
  ])('%s이면 빈 값이다', (_label, raw) => {
    expect(parsePrefs(raw)).toEqual({})
  })

  it('병동 전화와 허용 언어를 읽는다', () => {
    expect(parsePrefs('{"wardPhone":"02-123-4567","lang":"vi"}')).toEqual({
      wardPhone: '02-123-4567',
      lang: 'vi',
    })
  })

  it('허용 밖 언어는 무시하고 병동 전화는 남긴다', () => {
    expect(parsePrefs('{"wardPhone":"02-123-4567","lang":"ko"}')).toEqual({
      wardPhone: '02-123-4567',
    })
  })
})

describe('usePrefs', () => {
  it(`localStorage['${PREFS_KEY}']가 깨졌으면 예외 없이 빈 값으로 시작한다`, () => {
    localStorage.setItem(PREFS_KEY, '{broken')

    const { result } = renderHook(() => usePrefs())

    expect(result.current[0]).toEqual({})
  })

  it('저장 뒤 새로 렌더하면 병동 전화·언어가 채워진다', () => {
    const first = renderHook(() => usePrefs())
    act(() => first.result.current[1]({ wardPhone: '02-123-4567' }))
    act(() => first.result.current[1]({ lang: 'th' }))
    expect(first.result.current[0]).toEqual({ wardPhone: '02-123-4567', lang: 'th' })
    first.unmount()

    const second = renderHook(() => usePrefs())

    expect(second.result.current[0]).toEqual({ wardPhone: '02-123-4567', lang: 'th' })
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '')).toEqual({
      wardPhone: '02-123-4567',
      lang: 'th',
    })
  })

  it('저장한 허용 밖 언어는 읽을 때 무시한다', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ wardPhone: '02-1', lang: 'fr' }))

    const { result } = renderHook(() => usePrefs())

    expect(result.current[0]).toEqual({ wardPhone: '02-1' })
  })

  it('다른 탭의 storage 이벤트를 받으면 새 값을 읽는다', () => {
    const { result } = renderHook(() => usePrefs())
    expect(result.current[0]).toEqual({})

    act(() => {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ lang: 'zh' }))
      window.dispatchEvent(new StorageEvent('storage', { key: PREFS_KEY }))
    })

    expect(result.current[0]).toEqual({ lang: 'zh' })
  })

  it('localStorage 접근이 막혀도 예외 없이 빈 값을 쓰고 저장은 조용히 넘어간다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })

    const { result } = renderHook(() => usePrefs())

    expect(result.current[0]).toEqual({})
    expect(() => act(() => result.current[1]({ wardPhone: '02-1' }))).not.toThrow()
  })
})

describe('savePrefs', () => {
  it('훅 없이도 기존 값에 합쳐 저장한다', () => {
    savePrefs({ wardPhone: '02-123-4567' })
    savePrefs({ lang: 'zh' })

    expect(readPrefs()).toEqual({ wardPhone: '02-123-4567', lang: 'zh' })
  })
})
