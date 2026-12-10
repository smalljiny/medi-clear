// 화면에 들어오면 키보드·읽기 프로그램 사용자가 화면 처음부터 시작하도록 제목(h1, tabIndex -1)으로 포커스를 옮긴다.
// 누른 버튼이 화면 전환으로 사라져 포커스가 body로 떨어지는 것도 막는다
import { useEffect, useRef } from 'react'

export function useHeadingFocus() {
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    headingRef.current?.focus()
  }, [])
  return headingRef
}
