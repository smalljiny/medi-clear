// 메뉴 화면 자리: 이 단계에서는 제목만 보인다. 메뉴별 내용은 screens/ 아래 화면이 채운다.
// 화면이 열리면 제목에 초점을 옮겨 스크린 리더가 새 화면을 읽게 한다
import { useEffect, useRef } from 'react'
import type { MenuId, MenuLabels } from '../menu.ts'

interface MenuScreenProps {
  readonly id: MenuId
  readonly menu: MenuLabels
}

export function MenuScreen({ id, menu }: MenuScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  return (
    <main className="patient-screen">
      <h1 ref={headingRef} tabIndex={-1}>
        {menu[id]}
      </h1>
    </main>
  )
}
