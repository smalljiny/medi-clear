import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CheckState } from '../../check/index.ts'
import type { RetrySentenceResult } from '../../pipeline/index.ts'
import { unlockedCheckState } from '../../test/checkStateFixture.ts'
import { useRetranslate } from './useRetranslate.ts'

// 호출마다 memo 끝에 id를 덧붙인 새 state를 돌려줘 차례대로 이어 받는지 본다
function appendingRetry(errors: Readonly<Record<string, RetrySentenceResult['error']>> = {}) {
  return vi.fn(async (state: CheckState, id: string): Promise<RetrySentenceResult> => {
    const next = { ...state, input: { ...state.input, memo: `${state.input.memo}+${id}` } }
    const error = errors[id]
    return error === undefined ? { state: next } : { state: next, error }
  })
}

describe('useRetranslate', () => {
  it('처음에는 busy가 아니고 오류가 없다', () => {
    const { result } = renderHook(() => useRetranslate(appendingRetry()))
    expect(result.current.busy).toBe(false)
    expect(result.current.errors).toEqual({})
  })

  it('id마다 차례로 retrySentence를 부르고 앞 결과 state를 다음 호출에 넘겨 마지막 state를 돌려준다', async () => {
    const retry = appendingRetry()
    const { result } = renderHook(() => useRetranslate(retry))
    const start = unlockedCheckState()

    let final: CheckState | undefined
    await act(async () => {
      final = await result.current.run(start, ['s1', 's2'])
    })

    expect(retry).toHaveBeenNthCalledWith(1, start, 's1')
    expect(retry.mock.calls[1]?.[1]).toBe('s2')
    expect(final?.input.memo).toBe('술 금지+s1+s2')
    expect(result.current.busy).toBe(false)
  })

  it('도는 동안 busy가 true다', async () => {
    let release: () => void = () => {}
    const retry = vi.fn(
      (state: CheckState) =>
        new Promise<RetrySentenceResult>((resolve) => {
          release = () => resolve({ state })
        }),
    )
    const { result } = renderHook(() => useRetranslate(retry))

    let pending: Promise<CheckState> | undefined
    act(() => {
      pending = result.current.run(unlockedCheckState(), ['s1'])
    })
    expect(result.current.busy).toBe(true)

    await act(async () => {
      release()
      await pending
    })
    expect(result.current.busy).toBe(false)
  })

  it('실패한 id의 오류 kind를 errors에 담고, 다음에 성공하면 지운다', async () => {
    const failing = appendingRetry({ s1: { kind: 'timeout' } })
    const { result, rerender } = renderHook(({ retry }) => useRetranslate(retry), {
      initialProps: { retry: failing },
    })

    await act(async () => {
      await result.current.run(unlockedCheckState(), ['s1', 's2'])
    })
    expect(result.current.errors).toEqual({ s1: 'timeout' })

    rerender({ retry: appendingRetry() })
    await act(async () => {
      await result.current.run(unlockedCheckState(), ['s1'])
    })
    expect(result.current.errors).toEqual({})
  })

  it('id가 없으면 부르지 않고 받은 state를 그대로 돌려준다', async () => {
    const retry = appendingRetry()
    const { result } = renderHook(() => useRetranslate(retry))
    const start = unlockedCheckState()

    let final: CheckState | undefined
    await act(async () => {
      final = await result.current.run(start, [])
    })

    expect(retry).not.toHaveBeenCalled()
    expect(final).toBe(start)
  })

  it('진행 중에 다시 부르면 아무것도 하지 않고 받은 state를 그대로 돌려준다', async () => {
    let release: () => void = () => {}
    const retry = vi.fn(
      (state: CheckState) =>
        new Promise<RetrySentenceResult>((resolve) => {
          release = () => resolve({ state })
        }),
    )
    const { result } = renderHook(() => useRetranslate(retry))

    let first: Promise<CheckState> | undefined
    act(() => {
      first = result.current.run(unlockedCheckState(), ['s1'])
    })
    const second = unlockedCheckState()
    let returned: CheckState | undefined
    await act(async () => {
      returned = await result.current.run(second, ['s2'])
    })

    expect(returned).toBe(second)
    expect(retry).toHaveBeenCalledTimes(1)
    await act(async () => {
      release()
      await first
    })
    expect(result.current.busy).toBe(false)
  })

  it('주입된 retry가 던지면 그 id를 aiFailed로 기록하고 다음 id를 이어 간다', async () => {
    const retry = vi.fn(async (state: CheckState, id: string): Promise<RetrySentenceResult> => {
      if (id === 's1') throw new Error('boom')
      return { state: { ...state, input: { ...state.input, memo: 'after' } } }
    })
    const { result } = renderHook(() => useRetranslate(retry))

    let final: CheckState | undefined
    await act(async () => {
      final = await result.current.run(unlockedCheckState(), ['s1', 's2'])
    })

    expect(result.current.errors).toEqual({ s1: 'aiFailed' })
    expect(final?.input.memo).toBe('after')
    expect(result.current.busy).toBe(false)
  })
})
