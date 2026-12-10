// 응급 카드: 항목 이름은 책자 언어와 한국어를 함께, 값은 한국어 원문 그대로 보인다
// (응급실 의료진에게 화면을 보여 주는 용도). 값이 없는 항목은 보이지 않는다
import type { BookletView } from '../../booklet/viewTypes.ts'
import { emergencyRows, findChapter } from './chapters.ts'
import { ScreenFrame } from './ScreenFrame.tsx'

interface EmergencyScreenProps {
  readonly title: string
  readonly view: BookletView
}

export function EmergencyScreen({ title, view }: EmergencyScreenProps) {
  const emergency = findChapter(view, 'emergency')
  if (emergency === undefined) return <ScreenFrame title={title} />
  return (
    <ScreenFrame title={title} className="patient-emergency">
      <dl>
        {emergencyRows(emergency).map((row) => (
          <div key={row.key} className="patient-emergency__row">
            <dt>
              <span>{row.label.text}</span> <span lang="ko">{row.label.ko}</span>
            </dt>
            {row.values.map((value, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 같은 약 이름이 두 번 올 수 있는 고정 목록
              <dd key={index} lang="ko">
                {value}
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </ScreenFrame>
  )
}
