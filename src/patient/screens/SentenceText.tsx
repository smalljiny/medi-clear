// 문장 한 줄: 문장 글과, AI 번역 자유 문장이면 AI 표시 문구(책자 언어 fixed.aiBadge)
import type { ViewSentence } from '../../booklet/viewTypes.ts'

interface SentenceTextProps {
  readonly sentence: ViewSentence
  readonly aiBadge: string
}

export function SentenceText({ sentence, aiBadge }: SentenceTextProps) {
  const isAi = sentence.kind === 'free' && sentence.ai
  return (
    <>
      <span>{sentence.text}</span>
      {isAi ? <span className="patient-ai-badge">{aiBadge}</span> : null}
    </>
  )
}

interface SentenceListProps {
  readonly sentences: readonly ViewSentence[]
  readonly aiBadge: string
}

/** 문장 목록(문장이 없으면 그리지 않는다) */
export function SentenceList({ sentences, aiBadge }: SentenceListProps) {
  if (sentences.length === 0) return null
  return (
    <ul className="patient-sentences">
      {sentences.map((sentence, index) => (
        // 같은 문장이 두 번 올 수 있어 순서를 key로 쓴다(목록은 바뀌지 않는다)
        // biome-ignore lint/suspicious/noArrayIndexKey: 고정 목록
        <li key={index}>
          <SentenceText sentence={sentence} aiBadge={aiBadge} />
        </li>
      ))}
    </ul>
  )
}
