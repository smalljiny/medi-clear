// 메뉴 화면 공통 틀: 메뉴 문구를 제목(h1)으로 두고, 화면이 열리면 제목에 초점을 옮겨
// 스크린 리더가 새 화면을 읽게 한다. 홈 버튼은 두지 않는다(뒤로 가기로 홈에 돌아간다)
import { type ReactNode, useEffect, useRef } from 'react'

interface ScreenFrameProps {
  readonly title: string
  /** main 요소에 더할 클래스(화면별 배치) */
  readonly className?: string
  readonly children?: ReactNode
}

export function ScreenFrame({ title, className, children }: ScreenFrameProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const classes = className === undefined ? 'patient-screen' : `patient-screen ${className}`
  return (
    <main className={classes}>
      <h1 ref={headingRef} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </main>
  )
}
