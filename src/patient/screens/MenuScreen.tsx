// 메뉴 화면: 메뉴 id에 맞는 화면을 고른다. 모든 화면은 메뉴 문구를 제목으로 두고 열릴 때 제목에 초점을 옮긴다.
// 다음 진료·약 화면은 자기 h1을 가지므로 ScreenFrame으로 다시 감싸지 않는다
import type { BookletView } from '../../booklet/viewTypes.ts'
import type { PhraseData } from '../../phrases/load.ts'
import type { MenuId, MenuLabels } from '../menu.ts'
import { CallIfScreen } from './CallIfScreen.tsx'
import { EmergencyScreen } from './EmergencyScreen.tsx'
import { HelpScreen } from './HelpScreen.tsx'
import { NextVisitMedsScreen } from './NextVisitMedsScreen.tsx'
import { QuestionScreen } from './QuestionScreen.tsx'
import { ReviewScreen } from './ReviewScreen.tsx'

interface MenuScreenProps {
  readonly id: MenuId
  readonly menu: MenuLabels
  readonly view: BookletView
  /** 책자 언어 fixed 문구를 찾을 문장 데이터(질문 만들기·다음 진료·약) */
  readonly phrases: PhraseData
  /** 책자 id를 만들 주소 해시(질문·복용 체크 저장) */
  readonly hash: string
}

export function MenuScreen({ id, menu, view, phrases, hash }: MenuScreenProps) {
  const title = menu[id]
  switch (id) {
    case 'review':
      return <ReviewScreen title={title} view={view} />
    case 'callIf':
      return <CallIfScreen title={title} view={view} />
    case 'emergency':
      return <EmergencyScreen title={title} view={view} />
    case 'help':
      return <HelpScreen title={title} view={view} />
    case 'question':
      return <QuestionScreen view={view} phrases={phrases} hash={hash} heading={title} />
    case 'nextVisitMeds':
      return <NextVisitMedsScreen view={view} phrases={phrases} hash={hash} heading={title} />
  }
}
