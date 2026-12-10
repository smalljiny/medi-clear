import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BookletInput } from '../domain/index.ts'
import type { RunPipelineOptions, RunPipelineResult } from '../pipeline/index.ts'
import { unlockedCheckState } from '../test/checkStateFixture.ts'
import { type RunPipelineFn, useRunPipeline } from './useRunPipeline.ts'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const INPUT: BookletInput = unlockedCheckState().input

interface Deferred {
  readonly promise: Promise<RunPipelineResult>
  readonly resolve: (result: RunPipelineResult) => void
}

function deferred(): Deferred {
  let resolve: (result: RunPipelineResult) => void = () => {}
  const promise = new Promise<RunPipelineResult>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('useRunPipeline', () => {
  it('start는 처리 시작을 알리고 입력과 진행률 콜백으로 runPipeline을 부른다', async () => {
    const dispatch = vi.fn()
    const pending = deferred()
    const run = vi.fn<RunPipelineFn>(() => pending.promise)
    const { result } = renderHook(() => useRunPipeline(dispatch, run))

    act(() => result.current.start(INPUT))

    expect(dispatch).toHaveBeenCalledWith({ type: 'startProcessing' })
    expect(run).toHaveBeenCalledWith(
      INPUT,
      expect.objectContaining({ onProgress: expect.any(Function) }),
    )
    expect(result.current.progress).toBeNull()

    const options = run.mock.calls[0]?.[1] as RunPipelineOptions
    act(() => options.onProgress?.({ stage: 'translate', done: 3, total: 7 }))
    expect(result.current.progress).toEqual({ stage: 'translate', done: 3, total: 7 })

    await act(async () => pending.resolve({ ok: true, state: unlockedCheckState() }))
    expect(dispatch).toHaveBeenLastCalledWith({
      type: 'processingDone',
      state: unlockedCheckState(),
    })
  })

  it('실패하면 processingFailed(kind)를 보낸다', async () => {
    const dispatch = vi.fn()
    const run = vi.fn<RunPipelineFn>(async () => ({ ok: false, error: { kind: 'network' } }))
    const { result } = renderHook(() => useRunPipeline(dispatch, run))

    await act(async () => result.current.start(INPUT))

    expect(dispatch).toHaveBeenLastCalledWith({ type: 'processingFailed', kind: 'network' })
  })

  it('runPipeline이 예상과 달리 던지면 aiFailed로 돌아간다', async () => {
    const dispatch = vi.fn()
    const run = vi.fn<RunPipelineFn>(async () => {
      throw new Error('boom')
    })
    const { result } = renderHook(() => useRunPipeline(dispatch, run))

    await act(async () => result.current.start(INPUT))

    expect(dispatch).toHaveBeenLastCalledWith({ type: 'processingFailed', kind: 'aiFailed' })
  })

  it('화면이 사라진 뒤 끝난 결과·진행률은 버린다', async () => {
    const dispatch = vi.fn()
    const pending = deferred()
    const run = vi.fn<RunPipelineFn>(() => pending.promise)
    const { result, unmount } = renderHook(() => useRunPipeline(dispatch, run))
    act(() => result.current.start(INPUT))
    const options = run.mock.calls[0]?.[1] as RunPipelineOptions

    unmount()
    options.onProgress?.({ stage: 'check' })
    await act(async () => pending.resolve({ ok: true, state: unlockedCheckState() }))

    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(dispatch).toHaveBeenCalledWith({ type: 'startProcessing' })
  })

  it('실행 중에 다시 start하면 무시하고, 끝난 뒤에는 다시 시작할 수 있다', async () => {
    const dispatch = vi.fn()
    const first = deferred()
    const second = deferred()
    const run = vi
      .fn<RunPipelineFn>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useRunPipeline(dispatch, run))

    act(() => result.current.start(INPUT))
    act(() => result.current.start(INPUT))
    expect(run).toHaveBeenCalledTimes(1)

    await act(async () => first.resolve({ ok: false, error: { kind: 'timeout' } }))
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'processingFailed', kind: 'timeout' })

    act(() => result.current.start(INPUT))
    expect(run).toHaveBeenCalledTimes(2)
    await act(async () => second.resolve({ ok: true, state: unlockedCheckState() }))
    expect(dispatch).toHaveBeenLastCalledWith({
      type: 'processingDone',
      state: unlockedCheckState(),
    })
  })
})
