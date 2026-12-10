// 메뉴 화면: 메뉴 id에 맞는 화면을 고른다. 모든 화면은 메뉴 문구를 제목으로 두고 열릴 때 제목에 초점을 옮긴다.
// question·nextVisitMeds는 아직 제목만 있는 자리다(다른 단계에서 화면을 더한다)
import type { BookletView } from '../../booklet/viewTypes.ts'
import type { MenuId, MenuLabels } from '../menu.ts'
import { CallIfScreen } from './CallIfScreen.tsx'
import { EmergencyScreen } from './EmergencyScreen.tsx'
import { HelpScreen } from './HelpScreen.tsx'
import { ReviewScreen } from './ReviewScreen.tsx'
import { ScreenFrame } from './ScreenFrame.tsx'

interface MenuScreenProps {
  readonly id: MenuId
  readonly menu: MenuLabels
  readonly view: BookletView
}

export function MenuScreen({ id, menu, view }: MenuScreenProps) {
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
    case 'nextVisitMeds':
      return <ScreenFrame title={title} />
  }
}
