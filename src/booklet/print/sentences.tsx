// 책자 문장 목록: 교육 코드 아이콘·기본 아이콘(✓·✕)·AI 배지를 붙여 그린다.
// 문장 문구는 뷰(언어 파일에서 채운 값)에서만 가져오고 React 텍스트로만 넣는다
import { isEducationCode } from '../../pipeline/educationSections.ts'
import { DONT_ICON, EDUCATION_ICONS, TODO_ICON } from '../icons/index.ts'
import type { Chapter, MedView, TodoDontSentence, ViewSentence } from '../viewTypes.ts'

type Mark = TodoDontSentence['mark']

const MARK_ICONS: Readonly<Record<Mark, string>> = { todo: TODO_ICON, dont: DONT_ICON }

/** 장식 아이콘(읽기 보조기는 건너뛴다) */
function Icon({ name, src }: { readonly name: string; readonly src: string }) {
  return <img className="booklet-icon" data-icon={name} src={src} alt="" width={24} height={24} />
}

/** AI 번역 배지 */
export function AiBadge({ label }: { readonly label: string }) {
  return (
    <span className="booklet-ai-badge" data-ai-badge="">
      {label}
    </span>
  )
}

// 문장 앞 아이콘: 검수 문장은 교육 코드 아이콘, 해야 할 것·안 되는 것의 자유 문장은 기본 아이콘
function sentenceIcon(sentence: ViewSentence, mark: Mark | undefined) {
  if (sentence.kind === 'phrase') {
    return isEducationCode(sentence.code) ? (
      <Icon name={sentence.code} src={EDUCATION_ICONS[sentence.code]} />
    ) : null
  }
  return mark === undefined ? null : <Icon name={mark} src={MARK_ICONS[mark]} />
}

/** 문장 목록 한 개. 문장이 없으면 그리지 않는다 */
export function SentenceList({
  sentences,
  aiBadge,
}: {
  readonly sentences: readonly (ViewSentence | TodoDontSentence)[]
  readonly aiBadge: string
}) {
  if (sentences.length === 0) return null
  return (
    <ul className="booklet-sentences">
      {sentences.map((sentence, index) => {
        const mark = 'mark' in sentence ? sentence.mark : undefined
        return (
          // 문장은 순서만 있고 고유 id가 없다(같은 문장이 두 번 올 수 있다)
          // biome-ignore lint/suspicious/noArrayIndexKey: 순서가 바뀌지 않는 정적 목록
          <li key={index} className="booklet-sentence" data-mark={mark}>
            {sentenceIcon(sentence, mark)}
            <span className="booklet-sentence-text">{sentence.text}</span>
            {sentence.kind === 'free' && sentence.ai ? <AiBadge label={aiBadge} /> : null}
          </li>
        )
      })}
    </ul>
  )
}

function isAiMed(med: MedView): boolean {
  return med.irregular && med.ai === true && med.text !== undefined
}

/** 장에 AI 표시 문장(자유 문장·자유 용법 약 문장)이 있는가 */
export function chapterHasAi(chapter: Chapter): boolean {
  const sentences: readonly ViewSentence[] = 'sentences' in chapter ? chapter.sentences : []
  if (sentences.some((s) => s.kind === 'free' && s.ai)) return true
  return chapter.id === 'myMeds' && chapter.meds.some(isAiMed)
}
