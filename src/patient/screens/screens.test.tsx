// 환자 메뉴 화면 테스트: 다시 보기(장 순서·AI 표시), 이럴 땐?(callIf 문장만·전화 버튼),
// 응급 카드(한국어 값 + 항목 이름 병기), 도움 전화(tel: 링크 3종), 열릴 때 제목 초점
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { confirmAll } from '../../../fixtures/booklet/confirmAll.ts'
import { loadClean } from '../../../fixtures/examples/checkFixtures.ts'
import { type BookletPayload, toPayload } from '../../booklet/payload.ts'
import { buildView } from '../../booklet/view.ts'
import { fixedText } from '../../booklet/viewLookup.ts'
import type { BookletView, Chapter, ChapterId } from '../../booklet/viewTypes.ts'
import { loadPhrases, type PhraseData } from '../../phrases/load.ts'
import type { MenuId, MenuLabels } from '../menu.ts'
import { CallIfScreen } from './CallIfScreen.tsx'
import { findChapter } from './chapters.ts'
import { EmergencyScreen } from './EmergencyScreen.tsx'
import { HelpScreen } from './HelpScreen.tsx'
import { MenuScreen } from './MenuScreen.tsx'
import { ReviewScreen } from './ReviewScreen.tsx'

function realPhrases(): PhraseData {
  const loaded = loadPhrases()
  if (!loaded.ok) throw new Error('번들 문장 데이터가 깨졌다')
  return loaded.data
}

const PHRASES = realPhrases()
const TITLE = '화면 제목'

const AI_IRREGULAR_TEXT = 'Take one when you have pain.'

// ex01 페이로드에 callIf 문장(검수 문장·AI 아닌 자유 문장), AI 번역 자유 용법 약, 응급 카드 값을 더한다
function richPayload(): BookletPayload {
  const base = toPayload(confirmAll(loadClean('ex01')))
  const sections = base.sections.map((section) =>
    section.section === 'callIf'
      ? {
          ...section,
          items: [
            ...section.items,
            { k: 'p' as const, code: 'AWAY_CHILDREN' },
            { k: 'f' as const, text: 'Call if you have a fever.', ai: false },
          ],
        }
      : section,
  )
  const meds = [
    ...base.meds,
    { id: { name: '진통제' }, irregular: true as const, text: AI_IRREGULAR_TEXT, ai: true },
  ]
  return {
    ...base,
    sections,
    meds,
    emergency: { procedures: '충수 절제술', allergies: '페니실린' },
  }
}

const PAYLOAD = richPayload()

function viewOf(payload: BookletPayload): BookletView {
  const built = buildView(payload, PHRASES)
  if (!built.ok) throw new Error(`뷰를 만들 수 없다: ${built.missing.join(', ')}`)
  return built.view
}

const VIEW = viewOf(PAYLOAD)

function chapter<Id extends ChapterId>(id: Id): Extract<Chapter, { id: Id }> {
  const found = findChapter(VIEW, id)
  if (found === undefined) throw new Error(`장 ${id} 없음`)
  return found
}

// 장 하나를 바꾼 새 뷰(원본은 그대로)
function withChapter(view: BookletView, replaced: Chapter): BookletView {
  return {
    ...view,
    chapters: view.chapters.map((item) => (item.id === replaced.id ? replaced : item)),
  }
}

function linkHrefs(): (string | null)[] {
  return screen.getAllByRole('link').map((link) => link.getAttribute('href'))
}

afterEach(() => {
  cleanup()
})

describe('ReviewScreen', () => {
  it('제목(h1)에 초점을 두고 뷰의 장 제목을 같은 순서로 보인다', () => {
    render(<ReviewScreen title={TITLE} view={VIEW} />)
    const heading = screen.getByRole('heading', { level: 1, name: TITLE })
    expect(heading).toHaveAttribute('tabindex', '-1')
    expect(document.activeElement).toBe(heading)
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(titles).toEqual(VIEW.chapters.map((item) => item.title))
  })

  it('ai 문장마다 AI 표시 문구를 붙이고, AI가 아닌 문장에는 붙이지 않는다', () => {
    const { container } = render(<ReviewScreen title={TITLE} view={VIEW} />)
    const aiSentences = VIEW.chapters.flatMap((item) =>
      'sentences' in item
        ? item.sentences.filter((sentence) => sentence.kind === 'free' && sentence.ai)
        : [],
    )
    const aiMeds = chapter('myMeds').meds.filter(
      (med) => med.irregular && med.ai === true && med.text !== undefined,
    )
    expect(aiSentences.length).toBeGreaterThan(0)
    expect(aiMeds).toHaveLength(1)
    const badges = screen.getAllByText(VIEW.labels.aiBadge)
    expect(badges).toHaveLength(aiSentences.length + aiMeds.length)
    const [aiMedText] = screen.getAllByText(AI_IRREGULAR_TEXT)
    expect(aiMedText?.parentElement?.textContent).toContain(VIEW.labels.aiBadge)
    const [plain] = screen.getAllByText('Call if you have a fever.')
    expect(plain?.closest('li')?.textContent).not.toContain(VIEW.labels.aiBadge)
    expect(container.querySelector('.patient-review')).not.toBeNull()
  })

  it('해야 할 것·안 되는 것 문장에 ✓·✕ 표시를 둔다', () => {
    render(<ReviewScreen title={TITLE} view={VIEW} />)
    const todoDont = chapter('todoDont')
    const marks = todoDont.sentences.map((sentence) => (sentence.mark === 'todo' ? '✓' : '✕'))
    const section = screen.getByRole('region', { name: todoDont.title })
    const rendered = within(section)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.trim().charAt(0))
    expect(rendered).toEqual(marks)
  })

  it('내 약 장에 약 이름과 복용 문장을 보인다', () => {
    render(<ReviewScreen title={TITLE} view={VIEW} />)
    const myMeds = chapter('myMeds')
    const section = screen.getByRole('region', { name: myMeds.title })
    for (const med of myMeds.meds) {
      expect(within(section).getAllByText(med.name).length).toBeGreaterThan(0)
      if (!med.irregular) expect(within(section).getByText(med.doseText)).toBeInTheDocument()
    }
  })
})

describe('CallIfScreen', () => {
  it('페이로드 callIf 항목 수만큼 문장을 보이고 다른 섹션 문장은 없다', () => {
    render(<CallIfScreen title={TITLE} view={VIEW} />)
    const heading = screen.getByRole('heading', { level: 1, name: TITLE })
    expect(document.activeElement).toBe(heading)
    const expected = PAYLOAD.sections
      .filter((section) => section.section === 'callIf')
      .flatMap((section) => section.items).length
    expect(expected).toBe(3)
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(expected)
    const texts = items.map((li) => li.textContent ?? '')
    const callIf = chapter('callIf')
    callIf.sentences.forEach((sentence, index) => {
      expect(texts[index]).toContain(sentence.text)
    })
    const [other] = chapter('myCondition').sentences
    expect(other).toBeDefined()
    expect(screen.queryByText(other?.text ?? '')).toBeNull()
  })

  it('119와 병동 전화 tel: 링크를 이름과 번호로 둔다', () => {
    render(<CallIfScreen title={TITLE} view={VIEW} />)
    const hrefs = linkHrefs()
    expect(hrefs).toEqual(['tel:119', `tel:${chapter('emergency').wardPhone}`])
    const links = screen.getAllByRole('link')
    for (const link of links) expect(link).toHaveClass('patient-card')
    const name119 = chapter('help').lines.find((line) => line.id === '119')?.name
    expect(name119).toBeDefined()
    expect(links[0]?.textContent).toContain(name119)
    expect(links[0]?.textContent).toContain('119')
    expect(links[1]?.textContent).toContain(chapter('emergency').labels.wardPhone.text)
    expect(links[1]?.textContent).toContain('02-1234-5678')
  })

  it.each([
    ['빈칸', '   '],
    ['빈 문자열', ''],
  ])('병동 전화가 %s이면 119 버튼만 둔다', (_name, wardPhone) => {
    const view = withChapter(VIEW, { ...chapter('emergency'), wardPhone })
    render(<CallIfScreen title={TITLE} view={view} />)
    expect(linkHrefs()).toEqual(['tel:119'])
  })

  it('응급 카드 장이 없으면 119 버튼만 둔다', () => {
    const view = { ...VIEW, chapters: VIEW.chapters.filter((item) => item.id !== 'emergency') }
    render(<CallIfScreen title={TITLE} view={view} />)
    expect(linkHrefs()).toEqual(['tel:119'])
  })
})

describe('ReviewScreen 응급 카드', () => {
  it('항목 이름을 책자 언어와 한국어로 함께 보인다(응급 카드 화면과 같다)', () => {
    render(<ReviewScreen title={TITLE} view={VIEW} />)
    const emergency = chapter('emergency')
    const section = screen.getByRole('region', { name: emergency.title })
    const dts = within(section).getAllByRole('term')
    expect(dts.length).toBeGreaterThan(0)
    for (const label of Object.values(emergency.labels)) {
      expect(within(section).getByText(label.text)).toBeInTheDocument()
      expect(within(section).getByText(label.ko)).toHaveAttribute('lang', 'ko')
    }
  })
})

describe('EmergencyScreen', () => {
  it('항목 이름을 책자 언어와 한국어로 함께 보이고 값은 한국어 그대로 보인다', () => {
    render(<EmergencyScreen title={TITLE} view={VIEW} />)
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: TITLE }))
    const emergency = chapter('emergency')
    for (const label of Object.values(emergency.labels)) {
      expect(screen.getByText(label.text)).toBeInTheDocument()
      expect(screen.getByText(label.ko)).toHaveAttribute('lang', 'ko')
    }
    expect(screen.getByText('충수 절제술')).toHaveAttribute('lang', 'ko')
    expect(screen.getByText('페니실린')).toHaveAttribute('lang', 'ko')
    expect(emergency.meds.length).toBeGreaterThan(0)
    for (const med of emergency.meds) {
      expect(screen.getAllByText(med).length).toBeGreaterThan(0)
    }
    expect(screen.getByText(emergency.wardPhone)).toBeInTheDocument()
  })

  it('수술·알레르기 값이 없으면 그 항목을 보이지 않는다', () => {
    const view = viewOf({ ...PAYLOAD, emergency: {} })
    render(<EmergencyScreen title={TITLE} view={view} />)
    const labels = chapter('emergency').labels
    expect(screen.queryByText(labels.procedures.text)).toBeNull()
    expect(screen.queryByText(labels.allergies.text)).toBeNull()
    expect(screen.getByText(labels.meds.text)).toBeInTheDocument()
  })

  it('약이 없으면 약 항목을 보이지 않는다', () => {
    const view = withChapter(VIEW, { ...chapter('emergency'), meds: [] })
    render(<EmergencyScreen title={TITLE} view={view} />)
    expect(screen.queryByText(chapter('emergency').labels.meds.text)).toBeNull()
    expect(screen.getByText(chapter('emergency').labels.wardPhone.text)).toBeInTheDocument()
  })
})

describe('HelpScreen', () => {
  it('도움 전화 3줄을 이름·운영 시간과 tel: 링크로 보인다', () => {
    render(<HelpScreen title={TITLE} view={VIEW} />)
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: TITLE }))
    const hrefs = linkHrefs()
    expect(hrefs).toEqual(['tel:1345', 'tel:1577-1366', 'tel:119'])
    for (const line of chapter('help').lines) {
      expect(screen.getByText(line.name)).toBeInTheDocument()
      expect(screen.getByText(line.hours)).toBeInTheDocument()
    }
  })
})

const MENU: MenuLabels = {
  review: '메뉴 다시 보기',
  question: '메뉴 질문',
  callIf: '메뉴 이럴 땐',
  nextVisitMeds: '메뉴 다음 진료',
  emergency: '메뉴 응급 카드',
  help: '메뉴 도움 전화',
}

// 메뉴 id별로 그 화면만의 표시를 확인한다
const SIGNALS: readonly (readonly [MenuId, (container: HTMLElement) => void])[] = [
  [
    'review',
    () => expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(VIEW.chapters.length),
  ],
  ['callIf', () => expect(linkHrefs()).toEqual(['tel:119', 'tel:02-1234-5678'])],
  ['emergency', (container) => expect(container.querySelector('dl')).not.toBeNull()],
  ['help', () => expect(linkHrefs()).toContain('tel:1345')],
]

const HASH = '#menu-screen-hash'

function renderMenu(id: MenuId) {
  return render(<MenuScreen id={id} menu={MENU} view={VIEW} phrases={PHRASES} hash={HASH} />)
}

describe('MenuScreen', () => {
  it.each(SIGNALS)('%s 메뉴는 그 화면을 제목과 함께 보인다', (id, check) => {
    const { container } = renderMenu(id)
    const heading = screen.getByRole('heading', { level: 1, name: MENU[id] })
    expect(document.activeElement).toBe(heading)
    check(container)
  })

  it('question 메뉴는 질문 만들기 화면(추천 질문·입력 칸)을 제목과 함께 보인다', () => {
    renderMenu('question')
    const heading = screen.getByRole('heading', { level: 1, name: MENU.question })
    expect(document.activeElement).toBe(heading)
    expect(screen.getByRole('textbox', { name: MENU.question })).toBeInTheDocument()
    const q1 = fixedText(PHRASES.languages[VIEW.lang], 'questions.q1') ?? ''
    expect(screen.getByRole('button', { name: q1 })).toBeInTheDocument()
  })

  it('nextVisitMeds 메뉴는 다음 진료·약 화면을 제목 하나로 보인다', async () => {
    renderMenu('nextVisitMeds')
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent(MENU.nextVisitMeds)
    expect(document.activeElement).toBe(headings[0])
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0)
    // 책자 id를 구한 뒤 복용 칸이 켜질 때까지 기다려 act 경고를 남기지 않는다
    await waitFor(() => expect(screen.getAllByRole('button', { pressed: false })[0]).toBeEnabled())
  })
})
