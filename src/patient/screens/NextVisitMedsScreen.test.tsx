// 다음 진료·약 화면 테스트: 다음 진료 블록과 [캘린더에 추가], 날짜별 약 시간표·오늘 줄, 복용 체크 저장
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmAll } from '../../../fixtures/booklet/confirmAll.ts'
import { loadClean } from '../../../fixtures/examples/checkFixtures.ts'
import { type BookletPayload, toPayload } from '../../booklet/payload.ts'
import { buildView } from '../../booklet/view.ts'
import { fixedText } from '../../booklet/viewLookup.ts'
import type { BookletView } from '../../booklet/viewTypes.ts'
import { loadPhrases, type PhraseData } from '../../phrases/load.ts'
import { downloadIcs } from '../ics.ts'
import { bookletIdOf, dosesStorageKey } from '../storage.ts'
import { MAX_SCHEDULE_DAYS, NextVisitMedsScreen } from './NextVisitMedsScreen.tsx'

// buildIcs는 실제 함수를 쓰고 내려받기만 가로챈다
vi.mock('../ics.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ics.ts')>()),
  downloadIcs: vi.fn(),
}))

function realPhrases(): PhraseData {
  const loaded = loadPhrases()
  if (!loaded.ok) throw new Error('번들 문장 데이터가 깨졌다')
  return loaded.data
}

const PHRASES = realPhrases()
const HASH = '#test-booklet-hash'
const HEADING = 'Next visit & medicines'
// 로컬 시각 2026-12-11 23:30(UTC로는 날짜가 다를 수 있다)
const NOW = new Date(2026, 11, 11, 23, 30)

// ex01(en): 퇴원 2026-12-09, amlodipine 14일 아침, atorvastatin 14일 저녁
function payload(example: string, patch: Partial<BookletPayload> = {}): BookletPayload {
  return { ...toPayload(confirmAll(loadClean(example))), ...patch }
}

function viewOf(source: BookletPayload): BookletView {
  const built = buildView(source, PHRASES)
  if (!built.ok) throw new Error(`뷰를 만들 수 없다: ${built.missing.join(',')}`)
  return built.view
}

function withoutNextVisit(source: BookletPayload): BookletPayload {
  const { nextVisit: _omit, ...rest } = source
  return rest
}

function renderScreen(view: BookletView, now: Date = NOW) {
  return render(
    <NextVisitMedsScreen view={view} phrases={PHRASES} hash={HASH} heading={HEADING} now={now} />,
  )
}

// 약 이름(h3)으로 이름 붙은 시간표
function tableOf(medName: string): HTMLElement {
  return screen.getByRole('table', { name: medName })
}

async function idOfHash(): Promise<string> {
  return bookletIdOf(HASH)
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('NextVisitMedsScreen 제목', () => {
  it('main 안 h1에 메뉴 문구를 보이고 열릴 때 초점을 옮긴다', () => {
    renderScreen(viewOf(payload('ex01')))
    const heading = screen.getByRole('heading', { level: 1, name: HEADING })
    expect(heading.closest('main')).toHaveClass('patient-screen')
    expect(heading).toHaveAttribute('tabindex', '-1')
    expect(heading).toHaveFocus()
  })
})

describe('다음 진료 블록', () => {
  it('날짜·시간·과 이름을 보이고 [캘린더에 추가]가 시간 있는 .ics를 내려받는다', () => {
    const nextVisit = { date: '2026-12-15', time: '09:30', deptCode: 'IM' }
    renderScreen(viewOf(payload('ex01', { nextVisit })))
    const section = screen.getByRole('region', { name: 'My Next Visit' })
    expect(section).toHaveTextContent('2026-12-15')
    expect(section).toHaveTextContent('09:30')
    expect(section).toHaveTextContent(PHRASES.languages.en.departments.IM)

    fireEvent.click(within(section).getByRole('button', { name: 'Add to calendar' }))
    expect(downloadIcs).toHaveBeenCalledTimes(1)
    const ics = vi.mocked(downloadIcs).mock.calls[0]?.[0] ?? ''
    // 서울 09:30 = UTC 00:30
    expect(ics).toContain('DTSTART:20261215T003000Z')
    expect(ics).toContain(`SUMMARY:Hospital visit - ${PHRASES.languages.en.departments.IM}`)
  })

  it('날짜만 있으면 하루 종일 일정이고 시간·과 이름 자리를 비운다', () => {
    renderScreen(viewOf(payload('ex01', { nextVisit: { date: '2026-12-15' } })))
    const section = screen.getByRole('region', { name: 'My Next Visit' })
    expect(section).not.toHaveTextContent(':')
    fireEvent.click(within(section).getByRole('button', { name: 'Add to calendar' }))
    const ics = vi.mocked(downloadIcs).mock.calls[0]?.[0] ?? ''
    expect(ics).toContain('DTSTART;VALUE=DATE:20261215')
    expect(ics).toContain('SUMMARY:Hospital visit\r\n')
  })

  it('날짜와 시간을 " · "로 이어 보인다', () => {
    const nextVisit = { date: '2026-12-15', time: '09:30' }
    const { container } = renderScreen(viewOf(payload('ex01', { nextVisit })))
    const when = container.querySelector('.patient-next-visit__when')
    expect(when?.textContent).toBe('2026-12-15 · 09:30')
  })

  it('시간이 없으면 날짜만 보인다', () => {
    const { container } = renderScreen(
      viewOf(payload('ex01', { nextVisit: { date: '2026-12-15' } })),
    )
    const when = container.querySelector('.patient-next-visit__when')
    expect(when?.textContent).toBe('2026-12-15')
  })

  it('책자 언어(vi)의 버튼 문구를 쓴다', () => {
    renderScreen(viewOf(payload('ex03', { nextVisit: { date: '2026-12-15' } })))
    const label = fixedText(PHRASES.languages.vi, 'patient.addCalendar')
    expect(label).toBeDefined()
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
  })

  it('다음 진료가 없으면 블록과 버튼이 없다', () => {
    renderScreen(viewOf(withoutNextVisit(payload('ex01'))))
    expect(screen.queryByRole('region', { name: 'My Next Visit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add to calendar' })).toBeNull()
  })
})

describe('약 시간표', () => {
  it('정상 약마다 퇴원일부터 days일의 날짜 줄이 있다', () => {
    renderScreen(viewOf(payload('ex01')))
    const rows = within(tableOf('amlodipine')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(14)
    expect(rows[0]).toHaveTextContent('2026-12-09')
    expect(rows[13]).toHaveTextContent('2026-12-22')
  })

  it('복용하는 시점에만 체크 칸이 있다', () => {
    renderScreen(viewOf(payload('ex01')))
    const amlodipine = tableOf('amlodipine')
    expect(within(amlodipine).getAllByRole('button')).toHaveLength(14)
    expect(within(amlodipine).getByRole('columnheader', { name: 'morning' })).toBeInTheDocument()
    expect(within(amlodipine).queryByRole('columnheader', { name: 'evening' })).toBeNull()
    expect(
      within(tableOf('atorvastatin')).getByRole('button', {
        name: '2026-12-09 atorvastatin evening',
      }),
    ).toBeInTheDocument()
  })

  it('월·연도 경계를 시간대 영향 없이 넘긴다', () => {
    renderScreen(viewOf(payload('ex01', { dischargeDate: '2026-12-28' })))
    const rows = within(tableOf('amlodipine')).getAllByRole('row').slice(1)
    expect(rows[3]).toHaveTextContent('2026-12-31')
    expect(rows[4]).toHaveTextContent('2027-01-01')
    expect(rows[13]).toHaveTextContent('2027-01-10')
  })

  it('오늘(주입한 now의 로컬 날짜) 줄에만 aria-current="date"가 있다', () => {
    renderScreen(viewOf(payload('ex01')))
    const rows = within(tableOf('amlodipine')).getAllByRole('row')
    const current = rows.filter((row) => row.getAttribute('aria-current') === 'date')
    expect(current).toHaveLength(1)
    expect(current[0]).toHaveTextContent('2026-12-11')
  })

  it('오늘이 기간 밖이면 강조 줄이 없다', () => {
    renderScreen(viewOf(payload('ex01')), new Date(2027, 5, 1))
    expect(document.querySelector('[aria-current]')).toBeNull()
  })

  it('days가 아주 커도 시간표 줄은 상한(90일)까지만 만든다', () => {
    const view = viewOf(payload('ex01'))
    const chapters = view.chapters.map((chapter) =>
      chapter.id === 'myMeds'
        ? {
            ...chapter,
            meds: chapter.meds.map((med) => (med.irregular ? med : { ...med, days: 10_000 })),
          }
        : chapter,
    )
    renderScreen({ ...view, chapters })
    const rows = within(tableOf('amlodipine')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(MAX_SCHEDULE_DAYS)
  })

  it('정상 약 이름도 h3 제목이다', () => {
    renderScreen(viewOf(payload('ex01')))
    expect(screen.getByRole('heading', { level: 3, name: 'amlodipine' })).toBeInTheDocument()
  })

  it('irregular 약은 이름과 용법 문장만 있고 체크 칸이 없다', () => {
    const view = viewOf(payload('ex03'))
    renderScreen(view)
    const meds = view.chapters.find((chapter) => chapter.id === 'myMeds')
    const tramadol = meds?.id === 'myMeds' ? meds.meds[2] : undefined
    if (tramadol?.irregular !== true) throw new Error('ex03의 세 번째 약은 irregular다')
    const item = screen.getByText(tramadol.name).closest('li')
    expect(item).not.toBeNull()
    expect(item).toHaveTextContent(tramadol.text ?? '')
    expect(screen.queryByRole('table', { name: tramadol.name })).toBeNull()
    expect(screen.queryByRole('button', { name: new RegExp(tramadol.name) })).toBeNull()
  })
})

describe('AI 번역 표시', () => {
  it('AI 번역 용법 문장에는 공용 patient-ai-badge 배지가 붙는다', () => {
    const source = payload('ex03')
    const meds = source.meds.map((med) =>
      med.irregular ? { ...med, text: 'Take as needed.', ai: true } : med,
    )
    const { container } = renderScreen(viewOf({ ...source, meds }))
    const badges = container.querySelectorAll('.patient-meds__item .patient-ai-badge')
    expect(badges.length).toBeGreaterThan(0)
    expect(container.querySelector('.patient-meds__ai')).toBeNull()
  })
})

describe('복용 체크', () => {
  const CELL = '2026-12-11 amlodipine morning'

  it('책자 id를 구하기 전에는 칸을 누를 수 없고, 구하면 누를 수 있다', async () => {
    renderScreen(viewOf(payload('ex01')))
    expect(screen.getByRole('button', { name: CELL })).toBeDisabled()
    await waitFor(() => expect(screen.getByRole('button', { name: CELL })).toBeEnabled())
  })

  it('칸을 누르면 aria-pressed가 바뀌고 기록 키를 저장·삭제한다', async () => {
    renderScreen(viewOf(payload('ex01')))
    const cell = screen.getByRole('button', { name: CELL })
    await waitFor(() => expect(cell).toBeEnabled())
    expect(cell).toHaveAttribute('aria-pressed', 'false')

    const key = dosesStorageKey(await idOfHash())
    fireEvent.click(cell)
    expect(cell).toHaveAttribute('aria-pressed', 'true')
    expect(JSON.parse(localStorage.getItem(key) ?? '{}')).toEqual({ '2026-12-11|0|morning': true })

    fireEvent.click(cell)
    expect(cell).toHaveAttribute('aria-pressed', 'false')
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('저장된 체크가 다시 열어도(새로고침) 보인다', async () => {
    const id = await idOfHash()
    localStorage.setItem(
      dosesStorageKey(id),
      JSON.stringify({ '2026-12-10|1|evening': true, '2026-12-11|0|morning': true }),
    )
    renderScreen(viewOf(payload('ex01')))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: CELL })).toHaveAttribute('aria-pressed', 'true'),
    )
    expect(screen.getByRole('button', { name: '2026-12-10 atorvastatin evening' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: '2026-12-10 amlodipine morning' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('해시가 바뀌면 이전 책자의 체크를 지우고 새 책자의 기록을 읽는다', async () => {
    const id = await idOfHash()
    localStorage.setItem(dosesStorageKey(id), JSON.stringify({ '2026-12-11|0|morning': true }))
    const view = viewOf(payload('ex01'))
    const { rerender } = renderScreen(view)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: CELL })).toHaveAttribute('aria-pressed', 'true'),
    )
    rerender(
      <NextVisitMedsScreen
        view={view}
        phrases={PHRASES}
        hash="#another-booklet"
        heading={HEADING}
        now={NOW}
      />,
    )
    expect(screen.getByRole('button', { name: CELL })).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(screen.getByRole('button', { name: CELL })).toBeEnabled())
    expect(screen.getByRole('button', { name: CELL })).toHaveAttribute('aria-pressed', 'false')
  })

  it('같은 틱에 두 칸을 눌러도 두 체크가 모두 저장된다', async () => {
    renderScreen(viewOf(payload('ex01')))
    const cell = screen.getByRole('button', { name: CELL })
    await waitFor(() => expect(cell).toBeEnabled())
    const other = screen.getByRole('button', { name: '2026-12-11 atorvastatin evening' })
    const key = dosesStorageKey(await idOfHash())
    act(() => {
      cell.click()
      other.click()
    })
    expect(JSON.parse(localStorage.getItem(key) ?? '{}')).toEqual({
      '2026-12-11|0|morning': true,
      '2026-12-11|1|evening': true,
    })
  })

  it('저장소에 쓸 수 없어도 화면의 체크는 바뀐다', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    renderScreen(viewOf(payload('ex01')))
    const cell = screen.getByRole('button', { name: CELL })
    await waitFor(() => expect(cell).toBeEnabled())
    fireEvent.click(cell)
    expect(cell).toHaveAttribute('aria-pressed', 'true')
  })

  it('책자 id를 구할 수 없으면(crypto.subtle 실패) 저장 없이 화면에서만 체크한다', async () => {
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('insecure context'))
    renderScreen(viewOf(payload('ex01')))
    const cell = screen.getByRole('button', { name: CELL })
    await waitFor(() => expect(cell).toBeEnabled())
    fireEvent.click(cell)
    expect(cell).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.length).toBe(0)
  })
})
