// 이럴 땐?: 이럴 때 연락하세요 장의 문장만 보이고, 119·병동 전화 큰 버튼을 둔다.
// 버튼 문구는 기존 문구(도움 전화 119 이름, 응급 카드 병동 전화 항목 이름) + 번호다(새 fixed 키를 만들지 않는다)
import type { BookletView } from '../../booklet/viewTypes.ts'
import { findChapter, present } from './chapters.ts'
import { ScreenFrame } from './ScreenFrame.tsx'
import { SentenceList } from './SentenceText.tsx'
import { TelLink } from './TelLink.tsx'

// 도움 전화 목록에 119 줄이 없을 때도 응급 버튼은 남긴다
const FALLBACK_EMERGENCY_TEL = '119'

interface CallIfScreenProps {
  readonly title: string
  readonly view: BookletView
}

interface CallButton {
  // 역할로 key를 정한다(병동 번호가 119와 같아도 겹치지 않는다)
  readonly key: 'emergency' | 'ward'
  readonly tel: string
  readonly label?: string
}

// 119 버튼과, 병동 전화가 있으면(공백만이면 없는 것으로 본다) 병동 전화 버튼
function callButtons(view: BookletView): readonly CallButton[] {
  const line119 = findChapter(view, 'help')?.lines.find((line) => line.id === '119')
  const emergency: CallButton = {
    key: 'emergency',
    tel: line119?.tel ?? FALLBACK_EMERGENCY_TEL,
    label: line119?.name,
  }
  const card = findChapter(view, 'emergency')
  const wardPhone = present(card?.wardPhone)
  if (wardPhone === undefined) return [emergency]
  return [emergency, { key: 'ward', tel: wardPhone, label: card?.labels.wardPhone.text }]
}

export function CallIfScreen({ title, view }: CallIfScreenProps) {
  const callIf = findChapter(view, 'callIf')
  return (
    <ScreenFrame title={title}>
      <SentenceList sentences={callIf?.sentences ?? []} aiBadge={view.labels.aiBadge} />
      <div className="patient-calls">
        {callButtons(view).map(({ key, tel, label }) => (
          <TelLink key={key} tel={tel} label={label} />
        ))}
      </div>
    </ScreenFrame>
  )
}
