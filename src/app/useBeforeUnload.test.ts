import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, shouldWarnBeforeUnload } from './state.ts'
import { useBeforeUnload } from './useBeforeUnload.ts'

// beforeunload 이벤트를 보내고 preventDefault 호출 여부를 돌려준다
function fireBeforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  const spy = vi.spyOn(event, 'preventDefault')
  window.dispatchEvent(event)
  return spy.mock.calls.length > 0
}

afterEach(cleanup)

describe('useBeforeUnload', () => {
  it('메모가 비었고 run이 없으면 beforeunload를 막지 않는다', () => {
    const state = createInitialState({})
    renderHook(() => useBeforeUnload(shouldWarnBeforeUnload(state)))

    expect(fireBeforeUnload()).toBe(false)
  })

  it('메모가 있으면 preventDefault를 부른다', () => {
    const base = createInitialState({})
    const state = { ...base, draft: { ...base.draft, memo: '술 금지' } }
    renderHook(() => useBeforeUnload(shouldWarnBeforeUnload(state)))

    expect(fireBeforeUnload()).toBe(true)
  })

  it('경고가 꺼지거나 언마운트되면 더 이상 막지 않는다', () => {
    const { rerender, unmount } = renderHook(({ active }) => useBeforeUnload(active), {
      initialProps: { active: true },
    })
    expect(fireBeforeUnload()).toBe(true)

    rerender({ active: false })
    expect(fireBeforeUnload()).toBe(false)

    rerender({ active: true })
    unmount()
    expect(fireBeforeUnload()).toBe(false)
  })
})
