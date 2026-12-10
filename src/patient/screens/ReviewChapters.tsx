// 다시 보기의 장별 본문. 장 id로 나눠 각 장의 데이터를 간결하게 그린다
import type {
  Chapter,
  CoverChapter,
  EmergencyChapter,
  HelpChapter,
  IrregularMedView,
  MedView,
  MyMedsChapter,
  NextVisitChapter,
  QuestionsChapter,
  RecordChapter,
  RegularMedView,
  TodoDontChapter,
} from '../../booklet/viewTypes.ts'
import { emergencyRows } from './chapters.ts'
import { SentenceList, SentenceText } from './SentenceText.tsx'

interface BodyProps<C extends Chapter> {
  readonly chapter: C
  readonly aiBadge: string
}

/** 장 하나의 본문 */
export function ChapterBody({ chapter, aiBadge }: BodyProps<Chapter>) {
  switch (chapter.id) {
    case 'cover':
      return <CoverBody chapter={chapter} />
    case 'myMeds':
      return <MyMedsBody chapter={chapter} aiBadge={aiBadge} />
    case 'myCondition':
    case 'callIf':
      return <SentenceList sentences={chapter.sentences} aiBadge={aiBadge} />
    case 'todoDont':
      return <TodoDontBody chapter={chapter} aiBadge={aiBadge} />
    case 'nextVisit':
      return <NextVisitBody chapter={chapter} aiBadge={aiBadge} />
    case 'record':
      return <RecordBody chapter={chapter} />
    case 'help':
      return <HelpBody chapter={chapter} />
    case 'questions':
      return <QuestionsBody chapter={chapter} />
    case 'emergency':
      return <EmergencyBody chapter={chapter} />
  }
}

function CoverBody({ chapter }: { readonly chapter: CoverChapter }) {
  return (
    <p>
      {chapter.dischargeDate} · {chapter.wardPhone}
    </p>
  )
}

function MyMedsBody({ chapter, aiBadge }: BodyProps<MyMedsChapter>) {
  return (
    <>
      <ul className="patient-meds">
        {chapter.meds.map((med, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 같은 약 이름이 두 번 올 수 있는 고정 목록
          <li key={index}>
            <MedLine med={med} aiBadge={aiBadge} />
          </li>
        ))}
      </ul>
      <SentenceList sentences={chapter.sentences} aiBadge={aiBadge} />
    </>
  )
}

// 약 한 줄: 이름, 복용 문장, 먹는 시점(식사 조건 포함). 자유 용법 약은 용법 문장(AI 번역이면 AI 표시)
function MedLine({ med, aiBadge }: { readonly med: MedView; readonly aiBadge: string }) {
  return (
    <>
      <strong>{med.name}</strong>
      {med.irregular ? <IrregularText med={med} aiBadge={aiBadge} /> : <RegularText med={med} />}
    </>
  )
}

function IrregularText({
  med,
  aiBadge,
}: {
  readonly med: IrregularMedView
  readonly aiBadge: string
}) {
  if (med.text === undefined) return null
  return (
    <p>
      <span>{med.text}</span>
      {med.ai ? <span className="patient-ai-badge">{aiBadge}</span> : null}
    </p>
  )
}

function RegularText({ med }: { readonly med: RegularMedView }) {
  const taken = med.slots.filter((cell) => cell.taken)
  return (
    <>
      <p>{med.doseText}</p>
      <p>
        {taken
          .map((cell) => (cell.meal === undefined ? cell.label : `${cell.label} (${cell.meal})`))
          .join(' · ')}
      </p>
    </>
  )
}

function TodoDontBody({ chapter, aiBadge }: BodyProps<TodoDontChapter>) {
  return (
    <ul className="patient-sentences patient-sentences--marked">
      {chapter.sentences.map((sentence, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 고정 목록
        <li key={index}>
          <span aria-hidden="true">{sentence.mark === 'todo' ? '✓' : '✕'}</span>{' '}
          <SentenceText sentence={sentence} aiBadge={aiBadge} />
        </li>
      ))}
    </ul>
  )
}

function NextVisitBody({ chapter, aiBadge }: BodyProps<NextVisitChapter>) {
  const visit = chapter.nextVisit
  const parts =
    visit === undefined
      ? []
      : [visit.date, visit.time, visit.deptName].filter((p) => p !== undefined)
  return (
    <>
      {parts.length > 0 ? <p>{parts.join(' · ')}</p> : null}
      <SentenceList sentences={chapter.sentences} aiBadge={aiBadge} />
    </>
  )
}

// 기록표는 화면에서 적지 않으므로 머리글과 날짜 범위만 간결하게 보인다
function RecordBody({ chapter }: { readonly chapter: RecordChapter }) {
  const { headers, dates } = chapter
  const first = dates[0]
  const last = dates[dates.length - 1]
  return (
    <>
      <p>{[headers.date, headers.temperature, headers.pain, headers.dose].join(' · ')}</p>
      {first === undefined ? null : <p>{first === last ? first : `${first} ~ ${last}`}</p>}
    </>
  )
}

function HelpBody({ chapter }: { readonly chapter: HelpChapter }) {
  return (
    <ul>
      {chapter.lines.map((line) => (
        <li key={line.id}>
          {line.name} · {line.hours} · {line.tel}
        </li>
      ))}
    </ul>
  )
}

function QuestionsBody({ chapter }: { readonly chapter: QuestionsChapter }) {
  return (
    <ol>
      {chapter.questions.map((question) => (
        <li key={question.ko}>
          <span>{question.text}</span> <span lang="ko">{question.ko}</span>
        </li>
      ))}
    </ol>
  )
}

function EmergencyBody({ chapter }: { readonly chapter: EmergencyChapter }) {
  return (
    <dl>
      {emergencyRows(chapter).map((row) => (
        <div key={row.key}>
          {/* 항목 이름은 응급 카드 화면처럼 책자 언어와 한국어를 함께 보인다 */}
          <dt>
            <span>{row.label.text}</span> <span lang="ko">{row.label.ko}</span>
          </dt>
          <dd lang="ko">{row.values.join(', ')}</dd>
        </div>
      ))}
    </dl>
  )
}
