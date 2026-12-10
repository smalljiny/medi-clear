// 환자 화면 홈: 상단 띠(책자 언어 이름 + 표지 제목, 언어 바꾸기 없음)와 메뉴 카드 6개
import { useEffect, useRef } from 'react'
import { MENU_IDS, type MenuId, type MenuLabels } from './menu.ts'

interface HomeProps {
  readonly langName: string
  readonly title: string
  readonly menu: MenuLabels
  /** 메뉴 화면에서 돌아왔을 때 초점을 돌려줄 카드(없으면 초점을 옮기지 않는다) */
  readonly focusId: MenuId | null
  readonly onOpen: (id: MenuId) => void
}

export function Home({ langName, title, menu, focusId, onOpen }: HomeProps) {
  const focusRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    focusRef.current?.focus()
  }, [])

  return (
    <>
      <header className="patient-band">
        <span className="patient-band__lang">{langName}</span>
        <h1 className="patient-band__title">{title}</h1>
      </header>
      <main className="patient-home">
        {MENU_IDS.map((id) => (
          <button
            key={id}
            ref={id === focusId ? focusRef : undefined}
            type="button"
            className="patient-card"
            onClick={() => onOpen(id)}
          >
            {menu[id]}
          </button>
        ))}
      </main>
    </>
  )
}
