// 다음 진료·약 화면(spec §3.5-4, FR-14·17): 다음 진료 날짜·시간·과 이름과 [캘린더에 추가],
// 정상 약마다 퇴원일부터 days일의 날짜별 시간표(오늘 줄 강조, 칸을 누르면 복용 체크 토글).
// 자유 용법(irregular) 약은 이름과 용법 문장만 보이고 체크 칸이 없다
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { fixedText } from '../../booklet/viewLookup.ts'
import type {
  BookletView,
  Chapter,
  ChapterId,
  IrregularMedView,
  MedView,
  NextVisitView,
  RegularMedView,
} from '../../booklet/viewTypes.ts'
import type { PhraseData } from '../../phrases/load.ts'
import { buildIcs, downloadIcs } from '../ics.ts'
import {
  bookletIdOf,
  type DoseRecord,
  doseKey,
  loadDoses,
  saveDoses,
  toggleDose,
} from '../storage.ts'

export interface NextVisitMedsScreenProps {
  readonly view: BookletView
  readonly phrases: PhraseData
  /** 책자 id(SHA-256 앞 8자리)를 만들 주소 해시 */
  readonly hash: string
  /** 메뉴 문구(h1) */
  readonly heading: string
  /** 오늘 줄 강조 기준 시각. 생략하면 현재 시각 */
  readonly now?: Date
}

const DAY_MS = 24 * 60 * 60 * 1000
// 시간표 줄 수 상한(src/check/stageA.ts Y2의 days 상한 90과 같다): Y2를 확인만 하고 넘긴 약이나
// 손으로 고친 해시의 큰 days가
// 버튼 수만큼 화면을 멈추게 하지 않도록 자른다
export const MAX_SCHEDULE_DAYS = 90

type ChapterOf<Id extends ChapterId> = Extract<Chapter, { readonly id: Id }>

const chapterOf = <Id extends ChapterId>(view: BookletView, id: Id): ChapterOf<Id> | undefined =>
  view.chapters.find((chapter): chapter is ChapterOf<Id> => chapter.id === id)

// 휴대폰(기기 시간대)의 달력 날짜 YYYY-MM-DD. 환자는 지금 있는 곳의 날짜로 약을 먹으므로
// 서울 시간이 아니라 의도적으로 기기 시간대를 쓴다
function localDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

// 시작일부터 count일의 YYYY-MM-DD. UTC 자정으로 계산해 시간대·서머타임 영향을 받지 않는다
function datesFrom(start: string, count: number): readonly string[] {
  const base = Date.parse(`${start}T00:00:00Z`)
  return Array.from({ length: count }, (_, offset) =>
    new Date(base + offset * DAY_MS).toISOString().slice(0, 10),
  )
}

// 한 책자(해시)의 체크 상태. id가 undefined면 구하는 중, null이면 구할 수 없음
// (이때는 저장 없이 화면에서만 체크)
interface DoseStore {
  readonly hash: string
  readonly id: string | null | undefined
  readonly record: DoseRecord
}

const pendingStore = (hash: string): DoseStore => ({ hash, id: undefined, record: {} })

// 해시로 책자 id를 구하고 저장된 기록을 읽는다. 토글은 새 기록을 만들어 저장한다
function useDoseRecord(hash: string) {
  const [store, setStore] = useState<DoseStore>(() => pendingStore(hash))
  // 같은 틱에 토글이 두 번 와도 앞 변경을 잃지 않도록 최신 상태를 ref로도 둔다
  const storeRef = useRef(store)

  const replaceStore = useCallback((next: DoseStore) => {
    storeRef.current = next
    setStore(next)
  }, [])

  useEffect(() => {
    let alive = true
    bookletIdOf(hash).then(
      (id) => {
        if (alive) replaceStore({ hash, id, record: loadDoses(id) })
      },
      () => {
        // 보안 컨텍스트가 아니어서 crypto.subtle이 없는 경우 등
        if (alive) replaceStore({ hash, id: null, record: {} })
      },
    )
    return () => {
      alive = false
    }
  }, [hash, replaceStore])

  const toggle = useCallback(
    (key: string) => {
      const current = storeRef.current
      if (current.id === undefined) return
      const next = { ...current, record: toggleDose(current.record, key) }
      replaceStore(next)
      // 저장에 실패해도 화면의 체크는 유지한다
      if (current.id !== null) saveDoses(current.id, next.record)
    },
    [replaceStore],
  )

  // 해시가 바뀐 직후에는 이전 책자의 체크를 보이지 않고 새 id를 기다린다
  const shown = store.hash === hash ? store : pendingStore(hash)
  return { ready: shown.id !== undefined, record: shown.record, toggle }
}

type DoseState = ReturnType<typeof useDoseRecord>

export function NextVisitMedsScreen({
  view,
  phrases,
  hash,
  heading,
  now = new Date(),
}: NextVisitMedsScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const doses = useDoseRecord(hash)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const file = phrases.languages[view.lang]
  const nextVisitChapter = chapterOf(view, 'nextVisit')
  const medsChapter = chapterOf(view, 'myMeds')
  const dischargeDate = chapterOf(view, 'cover')?.dischargeDate

  return (
    <main className="patient-screen">
      <h1 ref={headingRef} tabIndex={-1}>
        {heading}
      </h1>
      {nextVisitChapter?.nextVisit !== undefined && (
        <NextVisitBlock
          title={nextVisitChapter.title}
          nextVisit={nextVisitChapter.nextVisit}
          buttonLabel={fixedText(file, 'patient.addCalendar')}
          // 버튼 문구가 없으면 버튼을 숨기고, 일정 제목만 없으면 과 이름만으로 일정을 만든다
          calendarTitle={fixedText(file, 'patient.calendarTitle') ?? ''}
        />
      )}
      {medsChapter !== undefined && dischargeDate !== undefined && (
        <section className="patient-meds" aria-labelledby="patient-meds-title">
          <h2 id="patient-meds-title">{medsChapter.title}</h2>
          <MedList
            meds={medsChapter.meds}
            discharge={dischargeDate}
            today={localDate(now)}
            dateHeader={fixedText(file, 'record.date') ?? ''}
            aiBadge={view.labels.aiBadge}
            doses={doses}
          />
        </section>
      )}
    </main>
  )
}

interface NextVisitBlockProps {
  readonly title: string
  readonly nextVisit: NextVisitView
  readonly buttonLabel: string | undefined
  readonly calendarTitle: string
}

function NextVisitBlock({ title, nextVisit, buttonLabel, calendarTitle }: NextVisitBlockProps) {
  const { date, time, deptName } = nextVisit

  const addToCalendar = () => {
    const ics = buildIcs({
      nextVisit: { date, ...(time === undefined ? {} : { time }) },
      title: calendarTitle,
      ...(deptName === undefined ? {} : { deptName }),
    })
    downloadIcs(ics)
  }

  return (
    <section className="patient-next-visit" aria-labelledby="patient-next-visit-title">
      <h2 id="patient-next-visit-title">{title}</h2>
      <p className="patient-next-visit__when">
        {/* 날짜와 시간은 인쇄 책자·확인 화면처럼 " · "로 잇는다 */}
        <span>{date}</span>
        {time !== undefined && (
          <>
            {' · '}
            <span>{time}</span>
          </>
        )}
      </p>
      {deptName !== undefined && <p>{deptName}</p>}
      {buttonLabel !== undefined && (
        <button type="button" className="patient-card" onClick={addToCalendar}>
          {buttonLabel}
        </button>
      )}
    </section>
  )
}

interface MedListProps {
  readonly meds: readonly MedView[]
  readonly discharge: string
  readonly today: string
  readonly dateHeader: string
  readonly aiBadge: string
  readonly doses: DoseState
}

// medIndex는 myMeds 장 meds 배열의 순번(저장 키에 쓴다)
function MedList({ meds, discharge, today, dateHeader, aiBadge, doses }: MedListProps) {
  return (
    <ul className="patient-meds__list">
      {meds.map((med, medIndex) => (
        // 약 순서는 책자 안에서 바뀌지 않으므로 순번을 키로 쓴다
        // biome-ignore lint/suspicious/noArrayIndexKey: 같은 약이 두 번 나올 수 있다
        <li key={medIndex} className="patient-meds__item">
          {med.irregular ? (
            <IrregularMed med={med} aiBadge={aiBadge} />
          ) : (
            <MedSchedule
              med={med}
              medIndex={medIndex}
              discharge={discharge}
              today={today}
              dateHeader={dateHeader}
              doses={doses}
            />
          )}
        </li>
      ))}
    </ul>
  )
}

function IrregularMed({
  med,
  aiBadge,
}: {
  readonly med: IrregularMedView
  readonly aiBadge: string
}) {
  return (
    <>
      <h3>{med.name}</h3>
      {med.text !== undefined && (
        <p>
          {med.text}
          {med.ai === true && <span className="patient-ai-badge">{aiBadge}</span>}
        </p>
      )}
    </>
  )
}

interface MedScheduleProps {
  readonly med: RegularMedView
  readonly medIndex: number
  readonly discharge: string
  readonly today: string
  readonly dateHeader: string
  readonly doses: DoseState
}

function MedSchedule({ med, medIndex, discharge, today, dateHeader, doses }: MedScheduleProps) {
  // 토글마다 다시 그려도 날짜·시점 목록은 다시 만들지 않는다
  const dates = useMemo(
    () => datesFrom(discharge, Math.min(med.days, MAX_SCHEDULE_DAYS)),
    [discharge, med.days],
  )
  const slots = useMemo(() => med.slots.filter((cell) => cell.taken), [med.slots])
  const nameId = useId()
  return (
    <>
      {/* irregular 약과 같이 약 이름을 h3로 두어 제목 단위 이동에서 빠지지 않게 한다 */}
      <h3 id={nameId}>{med.name}</h3>
      <p className="patient-meds__dose">{med.doseText}</p>
      <div className="patient-schedule">
        <table className="patient-schedule__table" aria-labelledby={nameId}>
          <thead>
            <tr>
              <th scope="col">{dateHeader}</th>
              {slots.map((cell) => (
                <th key={cell.slot} scope="col">
                  {cell.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dates.map((date) => (
              <tr key={date} aria-current={date === today ? 'date' : undefined}>
                <th scope="row">{date}</th>
                {slots.map((cell) => {
                  const doseId = doseKey(date, medIndex, cell.slot)
                  return (
                    <td key={cell.slot}>
                      <DoseCell
                        doseId={doseId}
                        label={`${date} ${med.name} ${cell.label}`}
                        taken={Object.hasOwn(doses.record, doseId)}
                        ready={doses.ready}
                        toggle={doses.toggle}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

interface DoseCellProps {
  readonly doseId: string
  readonly label: string
  readonly taken: boolean
  readonly ready: boolean
  readonly toggle: (key: string) => void
}

// 체크 칸 하나. 값이 같으면 다시 그리지 않아 한 칸을 눌러도 그 칸만 바뀐다
const DoseCell = memo(function DoseCell({ doseId, label, taken, ready, toggle }: DoseCellProps) {
  return (
    <button
      type="button"
      className="patient-schedule__check"
      aria-label={label}
      aria-pressed={taken}
      disabled={!ready}
      onClick={() => toggle(doseId)}
    >
      {taken ? '✓' : ''}
    </button>
  )
})
