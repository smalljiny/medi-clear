// 책자 장 본문(표지 외 9개 장). 문구는 모두 뷰에서 가져온다(장 제목·머리글은 언어 파일 fixed에서 채운 값)
import type {
  BilingualText,
  Chapter,
  EmergencyChapter,
  HelpChapter,
  MedView,
  MyMedsChapter,
  NextVisitChapter,
  QuestionsChapter,
  RecordChapter,
} from '../viewTypes.ts'
import { AiBadge, SentenceList } from './sentences.tsx'

type BodyChapter = Exclude<Chapter, { id: 'cover' }>

/** 장 id에 맞는 본문 */
export function ChapterBody({
  chapter,
  aiBadge,
}: {
  readonly chapter: BodyChapter
  readonly aiBadge: string
}) {
  switch (chapter.id) {
    case 'myMeds':
      return <MyMeds chapter={chapter} aiBadge={aiBadge} />
    case 'nextVisit':
      return <NextVisit chapter={chapter} aiBadge={aiBadge} />
    case 'record':
      return <RecordTable chapter={chapter} />
    case 'help':
      return <Help chapter={chapter} />
    case 'questions':
      return <Questions chapter={chapter} />
    case 'emergency':
      return <Emergency chapter={chapter} />
    default:
      return <SentenceList sentences={chapter.sentences} aiBadge={aiBadge} />
  }
}

function MyMeds({
  chapter,
  aiBadge,
}: {
  readonly chapter: MyMedsChapter
  readonly aiBadge: string
}) {
  return (
    <>
      <div className="booklet-meds">
        {chapter.meds.map((med, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 처방 순서 그대로인 정적 목록
          <Med key={index} med={med} aiBadge={aiBadge} />
        ))}
      </div>
      <SentenceList sentences={chapter.sentences} aiBadge={aiBadge} />
    </>
  )
}

// 약 하나: 정상 약은 복용 문장과 4칸 시간표, 자유 용법 약은 이름과 자유 용법 문장
function Med({ med, aiBadge }: { readonly med: MedView; readonly aiBadge: string }) {
  if (med.irregular) {
    return (
      <div className="booklet-med" data-irregular="">
        <p className="booklet-med-name">{med.name}</p>
        {med.text === undefined ? null : (
          <p className="booklet-med-dose">
            {med.text}
            {med.ai === true ? <AiBadge label={aiBadge} /> : null}
          </p>
        )}
      </div>
    )
  }
  return (
    <div className="booklet-med">
      <p className="booklet-med-name">{med.name}</p>
      <p className="booklet-med-dose">{med.doseText}</p>
      <ol className="booklet-slots">
        {med.slots.map((cell) => (
          <li key={cell.slot} className="booklet-slot" data-taken={cell.taken ? '' : undefined}>
            <span className="booklet-slot-label">{cell.label}</span>
            <span className="booklet-slot-mark" aria-hidden="true">
              {cell.taken ? '●' : '–'}
            </span>
            {cell.meal === undefined ? null : (
              <span className="booklet-slot-meal">{cell.meal}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

function NextVisit({
  chapter,
  aiBadge,
}: {
  readonly chapter: NextVisitChapter
  readonly aiBadge: string
}) {
  const visit = chapter.nextVisit
  return (
    <>
      {visit === undefined ? null : (
        <p className="booklet-visit">
          {[visit.date, visit.time, visit.deptName].filter((v) => v !== undefined).join(' · ')}
        </p>
      )}
      <SentenceList sentences={chapter.sentences} aiBadge={aiBadge} />
    </>
  )
}

// 기록표: 머리글은 thead(인쇄에서 쪽마다 반복), 줄은 날짜마다 하나
function RecordTable({ chapter }: { readonly chapter: RecordChapter }) {
  const { headers, slots, dates } = chapter
  return (
    <table className="booklet-record">
      <thead>
        <tr>
          <th rowSpan={2}>{headers.date}</th>
          <th rowSpan={2}>{headers.temperature}</th>
          <th rowSpan={2}>{headers.pain}</th>
          <th colSpan={slots.length}>{headers.dose}</th>
        </tr>
        <tr>
          {slots.map((slot) => (
            <th key={slot.slot}>{slot.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {dates.map((date) => (
          <tr key={date}>
            <td>{date}</td>
            <td />
            <td />
            {slots.map((slot) => (
              <td key={slot.slot} />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Help({ chapter }: { readonly chapter: HelpChapter }) {
  return (
    <ul className="booklet-help">
      {chapter.lines.map((line) => (
        <li key={line.id} className="booklet-help-line">
          {/* 이름 문구에 번호가 이미 들어 있어 한 줄로 이으면 숫자가 붙어 읽힌다 → 칸마다 블록으로 나눈다 */}
          <div className="booklet-help-name">{line.name}</div>
          <div className="booklet-help-tel">{line.tel}</div>
          <div className="booklet-help-hours">{line.hours}</div>
        </li>
      ))}
    </ul>
  )
}

function Questions({ chapter }: { readonly chapter: QuestionsChapter }) {
  return (
    <>
      <ol className="booklet-questions">
        {chapter.questions.map((question) => (
          <li key={question.text} className="booklet-question">
            <Bilingual value={question} />
          </li>
        ))}
      </ol>
      <div className="booklet-blank-lines" aria-hidden="true">
        {Array.from({ length: chapter.blankLines }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 내용 없는 고정 개수의 줄
          <div key={index} className="booklet-blank-line" />
        ))}
      </div>
    </>
  )
}

// 응급 카드: 항목 이름은 책자 언어 + 한국어, 값은 한국어 원문
function Emergency({ chapter }: { readonly chapter: EmergencyChapter }) {
  const { labels } = chapter
  // 항목 순서는 환자 화면 응급 카드(emergencyRows)와 같다: 수술·시술 → 약 → 알레르기 → 병동 전화
  const rows: readonly (readonly [BilingualText, string | undefined])[] = [
    [labels.procedures, chapter.procedures],
    [labels.meds, chapter.meds.length === 0 ? undefined : chapter.meds.join(', ')],
    [labels.allergies, chapter.allergies],
    [labels.wardPhone, chapter.wardPhone],
  ]
  return (
    <dl className="booklet-emergency">
      {rows.map(([label, value]) =>
        value === undefined ? null : (
          <div key={label.ko} className="booklet-emergency-row">
            <dt>
              <Bilingual value={label} />
            </dt>
            <dd lang="ko">{value}</dd>
          </div>
        ),
      )}
    </dl>
  )
}

function Bilingual({ value }: { readonly value: BilingualText }) {
  return (
    <>
      <span className="booklet-bi-text">{value.text}</span>
      <span className="booklet-bi-ko" lang="ko">
        {value.ko}
      </span>
    </>
  )
}
