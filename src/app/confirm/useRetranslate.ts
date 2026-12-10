// 확인 화면의 "다시 번역" 공용 훅(P-5). 문장 표 [고치기]·[다시 시도]와 약 표 [고치기](Story 11)가 함께 쓴다.
// 도는 동안 busy가 true이고, 화면은 이 값으로 편집 동작과 Enter 확인을 막는다.
// 결과 state는 받은 state 전체를 바꾼 것이므로 호출한 쪽이 통째로 교체한다
import { useCallback, useRef, useState } from 'react'
import type { CheckState } from '../../check/index.ts'
import { type ApiErrorKind, retrySentence } from '../../pipeline/index.ts'
import { useIsMounted } from '../useIsMounted.ts'

/** retrySentence와 같은 모양(테스트에서 mock을 넣는다) */
export type RetrySentenceFn = (state: CheckState, id: string) => ReturnType<typeof retrySentence>

/** 훅 결과. 화면 컴포넌트가 props로 주고받을 수 있다 */
export interface Retranslate {
  /** 다시 번역 중인가 */
  readonly busy: boolean
  /** 문장 id별 마지막 실패 오류 kind(성공하면 지운다) */
  readonly errors: Readonly<Record<string, ApiErrorKind>>
  /** ids를 차례로 다시 번역하고(앞 결과 state를 다음 호출에 넘긴다) 마지막 state를 돌려준다 */
  run(state: CheckState, ids: readonly string[]): Promise<CheckState>
}

// 이번에 다시 번역한 id의 오류만 바꾼 새 오류 목록
function mergeErrors(
  previous: Readonly<Record<string, ApiErrorKind>>,
  outcomes: ReadonlyMap<string, ApiErrorKind | undefined>,
): Record<string, ApiErrorKind> {
  const kept = Object.entries(previous).filter(([id]) => !outcomes.has(id))
  const failed = [...outcomes].flatMap(([id, kind]) =>
    kind === undefined ? [] : [[id, kind] as const],
  )
  return Object.fromEntries([...kept, ...failed])
}

/** 문장 하나를 다시 번역한다. 주입된 retry가 던져도 오류 kind로 바꿔 흐름을 이어 간다 */
async function retryOne(
  retry: RetrySentenceFn,
  state: CheckState,
  id: string,
): Promise<{ state: CheckState; kind: ApiErrorKind | undefined }> {
  try {
    const result = await retry(state, id)
    return { state: result.state, kind: result.error?.kind }
  } catch {
    // 실제 retrySentence는 던지지 않으므로 던짐은 예상 밖 처리 실패다. 호출 오류 정보가 없을 때
    // retrySentence가 쓰는 값과 같게 aiFailed로 둔다(D10). 그 문장의 state는 바꾸지 않는다
    return { state, kind: 'aiFailed' }
  }
}

export function useRetranslate(retry: RetrySentenceFn = retrySentence): Retranslate {
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Readonly<Record<string, ApiErrorKind>>>({})
  // 진행 중 표시(렌더를 기다리지 않는 재진입 가드)와 마운트 여부
  const running = useRef(false)
  const isMounted = useIsMounted()

  const run = useCallback(
    async (state: CheckState, ids: readonly string[]): Promise<CheckState> => {
      // 이미 도는 중이면 덮어쓰기를 막으려고 아무것도 하지 않는다(P-5)
      if (ids.length === 0 || running.current) return state
      running.current = true
      setBusy(true)
      const outcomes = new Map<string, ApiErrorKind | undefined>()
      let current = state
      for (const id of ids) {
        // 앞 문장의 결과 state 위에서 다음 문장을 다시 번역한다(덮어쓰기 방지)
        const result = await retryOne(retry, current, id)
        current = result.state
        outcomes.set(id, result.kind)
      }
      running.current = false
      if (isMounted()) {
        setErrors((previous) => mergeErrors(previous, outcomes))
        setBusy(false)
      }
      return current
    },
    [retry, isMounted],
  )

  return { busy, errors, run }
}

/** 다시 번역 결과를 반영할 곳: 공용 다시 번역 상태, state 교체 함수, 화면에 아직 있는지 */
export interface RetranslateTarget {
  readonly shared: Retranslate
  readonly onChange: (state: CheckState) => void
  /** 표가 아직 화면에 있는가(다시 번역이 끝난 뒤 사라진 표에서 onChange를 부르지 않는다) */
  readonly isMounted: () => boolean
}

/** ids를 다시 번역하고, 표가 아직 있으면 결과 state로 통째로 바꾼다(P-5). ids가 비면 아무것도 하지 않는다 */
export async function retranslateAndApply(
  target: RetranslateTarget,
  state: CheckState,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return
  const retranslated = await target.shared.run(state, ids)
  if (target.isMounted()) target.onChange(retranslated)
}
