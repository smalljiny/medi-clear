// [책자 만들기]·[다시 시도]가 부르는 처리 실행 훅. 진행률은 훅 안에 두고 결과만 앱 상태로 보낸다.
// StrictMode에서 effect가 두 번 돌아 API가 중복으로 불리지 않도록 effect가 아니라 클릭에서 start를 부른다
import { type Dispatch, useCallback, useEffect, useRef, useState } from 'react'
import type { BookletInput } from '../domain/index.ts'
import {
  type PipelineProgress,
  type RunPipelineOptions,
  type RunPipelineResult,
  runPipeline,
} from '../pipeline/index.ts'
import type { AppAction } from './state.ts'

/** 처리 실행 함수(테스트에서 바꿔 끼운다) */
export type RunPipelineFn = typeof runPipeline

export interface RunPipelineControl {
  /** 마지막 진행 알림(처리 전이면 null) */
  readonly progress: PipelineProgress | null
  /** 처리 화면으로 넘어가 입력으로 처리를 시작한다 */
  readonly start: (input: BookletInput) => void
}

// 처리 흐름은 실패를 결과로 돌려주지만, 예상 밖 예외도 입력 화면으로 돌아가게 한다
async function safeRun(
  run: RunPipelineFn,
  input: BookletInput,
  options: RunPipelineOptions,
): Promise<RunPipelineResult> {
  try {
    return await run(input, options)
  } catch {
    return { ok: false, error: { kind: 'aiFailed' } }
  }
}

export function useRunPipeline(
  dispatch: Dispatch<AppAction>,
  run: RunPipelineFn = runPipeline,
): RunPipelineControl {
  const [progress, setProgress] = useState<PipelineProgress | null>(null)
  // 화면이 사라진 뒤 도착한 결과는 버린다
  const mountedRef = useRef(true)
  // 실행 중에 다시 시작하면 앞선 실행이 API를 계속 부르므로 끝날 때까지 새 시작을 받지 않는다
  // (앞선 실행 취소는 runPipeline이 AbortSignal을 받아야 해 범위 밖이다)
  const inFlightRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const start = useCallback(
    (input: BookletInput) => {
      if (inFlightRef.current) return
      inFlightRef.current = true
      // 앞선 실행의 진행률을 지운다(null은 처리 화면이 정리 단계로 보인다)
      setProgress(null)
      dispatch({ type: 'startProcessing' })
      const onProgress = (next: PipelineProgress) => {
        if (mountedRef.current) setProgress(next)
      }
      void safeRun(run, input, { onProgress }).then((result) => {
        inFlightRef.current = false
        if (!mountedRef.current) return
        dispatch(
          result.ok
            ? { type: 'processingDone', state: result.state }
            : { type: 'processingFailed', kind: result.error.kind },
        )
      })
    },
    [dispatch, run],
  )

  return { progress, start }
}
