// 컴포넌트가 아직 화면에 있는지 알려 주는 공용 훅.
// 비동기 작업(다시 번역 등)이 끝난 뒤 사라진 컴포넌트의 상태나 상위 state를 바꾸지 않으려고 쓴다
import { useCallback, useEffect, useRef } from 'react'

export function useIsMounted(): () => boolean {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return useCallback(() => mounted.current, [])
}
