import { useEffect } from 'react'

/** active일 때 페이지를 떠나려 하면 브라우저 경고를 띄운다(메모·처리 결과는 저장하지 않으므로) */
export function useBeforeUnload(active: boolean): void {
  useEffect(() => {
    if (!active) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [active])
}
