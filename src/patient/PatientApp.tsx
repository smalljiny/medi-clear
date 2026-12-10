// 환자 화면 진입: 해시를 풀어 책자 뷰를 만들고 오류 화면 또는 홈을 보인다.
// 메뉴 이동은 history.pushState(주소는 그대로)로 하고, 뒤로 가기(popstate)로 홈에 돌아온다.
// 같은 탭에서 해시만 바뀌면(다른 QR 주소를 연 경우) 새 해시로 다시 시작한다
import { useEffect, useMemo, useState } from 'react'
import { type LoadPhrasesResult, loadPhrases } from '../phrases/load.ts'
import { bootPatient } from './boot.ts'
import { ErrorScreen } from './ErrorScreen.tsx'
import { Home } from './Home.tsx'
import { isMenuId, type MenuId } from './menu.ts'
import { MenuScreen } from './screens/MenuScreen.tsx'

interface PatientAppProps {
  /** 문장 데이터 로더(테스트에서 주입). 기본은 번들 데이터 */
  readonly loadData?: () => LoadPhrasesResult
}

// history.state의 메뉴 id. 없거나 메뉴가 아니면 홈(null)
function menuFromState(state: unknown): MenuId | null {
  const menu: unknown =
    typeof state === 'object' && state !== null && 'menu' in state ? state.menu : undefined
  return isMenuId(menu) ? menu : null
}

// 지금 보이는 메뉴(null이면 홈)와 마지막으로 연 메뉴(홈으로 돌아올 때 초점을 돌려줄 카드)
interface Nav {
  readonly screen: MenuId | null
  readonly lastOpened: MenuId | null
}

// 주소 해시와 화면 이동 상태. popstate는 메뉴를, hashchange는 해시를 바꾸고 홈으로 돌린다
function usePatientLocation() {
  const [hash, setHash] = useState(() => window.location.hash)
  const [nav, setNav] = useState<Nav>(() => ({
    screen: menuFromState(window.history.state),
    lastOpened: null,
  }))

  useEffect(() => {
    const onPop = (event: PopStateEvent) =>
      setNav((prev) => ({ ...prev, screen: menuFromState(event.state) }))
    const onHash = () => {
      setHash(window.location.hash)
      setNav({ screen: null, lastOpened: null })
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('hashchange', onHash)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  const open = (id: MenuId) => {
    // url 인자를 주지 않아 주소(해시 포함)는 그대로 둔다
    window.history.pushState({ menu: id }, '')
    setNav({ screen: id, lastOpened: id })
  }

  return { hash, nav, open }
}

export function PatientApp({ loadData = loadPhrases }: PatientAppProps) {
  const { hash, nav, open } = usePatientLocation()
  const boot = useMemo(() => bootPatient(hash, loadData), [hash, loadData])
  const lang = boot.ok ? boot.view.lang : undefined

  useEffect(() => {
    if (lang !== undefined) document.documentElement.lang = lang
  }, [lang])

  if (!boot.ok) return <ErrorScreen />
  if (nav.screen !== null)
    return (
      <MenuScreen
        key={nav.screen}
        id={nav.screen}
        menu={boot.menu}
        view={boot.view}
        phrases={boot.phrases}
        hash={hash}
      />
    )
  return (
    <Home
      langName={boot.view.labels.langName}
      title={boot.title}
      menu={boot.menu}
      focusId={nav.lastOpened}
      onOpen={open}
    />
  )
}
