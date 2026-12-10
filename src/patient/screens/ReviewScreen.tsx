// 다시 보기: 책자 뷰의 장을 책자 순서대로 모두 보인다. 인쇄용 책자 컴포넌트가 아니라
// 휴대폰 화면 전용으로 같은 장 데이터를 그린다(인쇄 CSS를 쓰지 않는다)
import { useId } from 'react'
import type { BookletView, Chapter } from '../../booklet/viewTypes.ts'
import { ChapterBody } from './ReviewChapters.tsx'
import { ScreenFrame } from './ScreenFrame.tsx'

interface ReviewScreenProps {
  readonly title: string
  readonly view: BookletView
}

export function ReviewScreen({ title, view }: ReviewScreenProps) {
  return (
    <ScreenFrame title={title} className="patient-review">
      {view.chapters.map((chapter) => (
        <ChapterSection key={chapter.id} chapter={chapter} aiBadge={view.labels.aiBadge} />
      ))}
    </ScreenFrame>
  )
}

interface ChapterSectionProps {
  readonly chapter: Chapter
  readonly aiBadge: string
}

// 장 하나: 제목(h2)으로 이름 붙인 구역
function ChapterSection({ chapter, aiBadge }: ChapterSectionProps) {
  const headingId = useId()
  return (
    <section className="patient-review__chapter" aria-labelledby={headingId}>
      <h2 id={headingId}>{chapter.title}</h2>
      <ChapterBody chapter={chapter} aiBadge={aiBadge} />
    </section>
  )
}
