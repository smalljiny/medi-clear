// 도움 전화: 도움 전화 장의 줄마다 이름·운영 시간과 전화 링크(문구는 번호)
import type { BookletView } from '../../booklet/viewTypes.ts'
import { findChapter } from './chapters.ts'
import { ScreenFrame } from './ScreenFrame.tsx'
import { TelLink } from './TelLink.tsx'

interface HelpScreenProps {
  readonly title: string
  readonly view: BookletView
}

export function HelpScreen({ title, view }: HelpScreenProps) {
  const lines = findChapter(view, 'help')?.lines ?? []
  return (
    <ScreenFrame title={title}>
      {lines.map((line) => (
        <section key={line.id} className="patient-help-line">
          <h2>{line.name}</h2>
          <p>{line.hours}</p>
          <TelLink tel={line.tel} />
        </section>
      ))}
    </ScreenFrame>
  )
}
