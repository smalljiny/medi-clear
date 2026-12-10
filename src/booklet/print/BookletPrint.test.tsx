// A4 인쇄 책자(BookletPrint) 테스트: 확인을 마친 예시 상태 → toPayload → buildView로 만든 뷰를 그린다
import { cleanup, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { confirmAll } from '../../../fixtures/booklet/confirmAll.ts'
import { CLEAN_IDS, loadClean } from '../../../fixtures/examples/checkFixtures.ts'
import { loadPhrases, type PhraseData } from '../../phrases/load.ts'
import { DONT_ICON, EDUCATION_ICONS, TODO_ICON } from '../icons/index.ts'
import { type BookletPayload, toPayload } from '../payload.ts'
import { buildView } from '../view.ts'
import type { BookletView, Chapter, ChapterId, ViewSentence } from '../viewTypes.ts'
import { BookletPrint } from './BookletPrint.tsx'

function realPhrases(): PhraseData {
  const loaded = loadPhrases()
  if (!loaded.ok) throw new Error('번들 문장 데이터가 깨졌다')
  return loaded.data
}

const PHRASES = realPhrases()

// 전역 자동 정리(globals)를 켜지 않았으므로 렌더 결과를 테스트마다 지운다
afterEach(() => {
  cleanup()
})

function viewOf(payload: BookletPayload): BookletView {
  const result = buildView(payload, PHRASES)
  if (!result.ok) throw new Error(`missing: ${result.missing.join(', ')}`)
  return result.view
}

/** 예시 상태를 모두 확인 처리한 뒤 뷰로 바꾼다. 여러 it.each가 같은 예시를 쓰므로 한 번만 만든다 */
const EXAMPLE_VIEWS: ReadonlyMap<string, BookletView> = new Map(
  CLEAN_IDS.map((id) => [id, viewOf(toPayload(confirmAll(loadClean(id))))]),
)

function exampleView(id: string): BookletView {
  const view = EXAMPLE_VIEWS.get(id)
  if (view === undefined) throw new Error(`unknown example: ${id}`)
  return view
}

// 직접 만든 페이로드: 같은 교육 코드(WITH_WATER)가 두 장에 있고, AI 문장은 내 상태·해야 할 것에만 있다
const HAND_PAYLOAD: BookletPayload = {
  v: 1,
  lang: 'en',
  dischargeDate: '2026-12-01',
  wardPhone: '02-1234-5678',
  nextVisit: { date: '2026-12-15', time: '09:30', deptCode: 'IM' },
  sections: [
    { section: 'myMeds', items: [{ k: 'p', code: 'WITH_WATER' }] },
    { section: 'myCondition', items: [{ k: 'f', text: 'Your wound is healing.', ai: true }] },
    {
      section: 'todo',
      items: [
        { k: 'f', text: 'Walk daily', ai: true },
        { k: 'p', code: 'WITH_WATER' },
      ],
    },
    { section: 'dont', items: [{ k: 'f', text: 'No heavy lifting', ai: false }] },
    { section: 'callIf', items: [{ k: 'p', code: 'CALL_IF_RASH' }] },
  ],
  meds: [
    {
      id: { atc: 'C08CA01' },
      irregular: false,
      dose: 1,
      unitCode: 'TAB',
      frequency: 1,
      slots: [{ slot: 'morning', mealCode: 'AFTER_MEAL' }],
      days: 7,
    },
  ],
  emergency: {},
}

const HAND_VIEW = viewOf(HAND_PAYLOAD)
const EX01 = exampleView('ex01')

function sectionOf(container: HTMLElement, id: ChapterId): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[data-chapter="${id}"]`)
  if (found === null) throw new Error(`장 요소 없음: ${id}`)
  return found
}

function chapterOf<Id extends ChapterId>(view: BookletView, id: Id): Extract<Chapter, { id: Id }> {
  const found = view.chapters.find((c): c is Extract<Chapter, { id: Id }> => c.id === id)
  if (found === undefined) throw new Error(`장 없음: ${id}`)
  return found
}

// 장에 들어 있는 AI 표시 문장 수(문장 + 자유 용법 약)
function aiCount(chapter: Chapter): number {
  const sentences: readonly ViewSentence[] = 'sentences' in chapter ? chapter.sentences : []
  const fromSentences = sentences.filter((s) => s.kind === 'free' && s.ai).length
  const fromMeds =
    chapter.id === 'myMeds'
      ? chapter.meds.filter((m) => m.irregular && m.ai === true && m.text !== undefined).length
      : 0
  return fromSentences + fromMeds
}

describe('BookletPrint: 장 머리', () => {
  it.each(CLEAN_IDS)('%s: 장 순서가 뷰와 같고 장 머리마다 언어 이름과 장 제목이 있다', (id) => {
    const view = exampleView(id)
    const { container } = render(<BookletPrint view={view} />)
    const sections = [...container.querySelectorAll<HTMLElement>('[data-chapter]')]
    expect(sections.map((s) => s.dataset.chapter)).toEqual(view.chapters.map((c) => c.id))
    sections.forEach((section, index) => {
      const head = section.querySelector('header')
      expect(head).not.toBeNull()
      expect(head).toHaveTextContent(view.labels.langName)
      expect(head).toHaveTextContent(view.chapters[index]?.title ?? '?')
    })
  })
})

describe('BookletPrint: 환자 이름', () => {
  it('넘기면 표지에만 한 번 나온다', () => {
    const { getAllByText, container } = render(
      <BookletPrint view={EX01} patientName="Nguyen Van An" />,
    )
    expect(getAllByText('Nguyen Van An')).toHaveLength(1)
    // 다른 요소 안에 부분 문자열로 섞여 들어가도 잡는다
    expect((container.textContent ?? '').split('Nguyen Van An')).toHaveLength(2)
    expect(within(sectionOf(container, 'cover')).getByText('Nguyen Van An')).toBeInTheDocument()
  })

  it('넘기지 않으면 나오지 않는다', () => {
    const { queryByText, container } = render(<BookletPrint view={EX01} />)
    expect(queryByText('Nguyen Van An')).toBeNull()
    expect(container.querySelector('[data-patient-name]')).toBeNull()
  })
})

describe('BookletPrint: QR', () => {
  it('qrSvg가 있으면 표지에 SVG 이미지와 scanQr 문구가 있다', () => {
    const qrSvg = '<svg xmlns="http://www.w3.org/2000/svg" data-qr-test="1"></svg>'
    const { container } = render(<BookletPrint view={EX01} qrSvg={qrSvg} />)
    const cover = sectionOf(container, 'cover')
    const img = cover.querySelector<HTMLImageElement>('img[data-qr-image]')
    expect(img?.getAttribute('src')).toBe(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`,
    )
    // SVG 문자열이 HTML로 해석돼 DOM에 들어가지 않는다
    expect(container.querySelector('svg[data-qr-test]')).toBeNull()
    expect(within(cover).getByText(EX01.labels.scanQr)).toBeInTheDocument()
    expect(container.querySelector('[data-qr-placeholder]')).toBeNull()
  })

  it('qrSvg가 없으면 표지에 빈 자리 요소만 있다', () => {
    const { container, queryByText } = render(<BookletPrint view={EX01} />)
    const cover = sectionOf(container, 'cover')
    expect(cover.querySelector('[data-qr-placeholder]')).not.toBeNull()
    expect(cover.querySelector('svg')).toBeNull()
    expect(cover.querySelector('[data-qr-image]')).toBeNull()
    expect(queryByText(EX01.labels.scanQr)).toBeNull()
  })
})

describe('BookletPrint: AI 배지와 설명', () => {
  it('AI 문장마다 배지가 붙고 그런 문장이 있는 장에만 설명이 한 줄 있다', () => {
    const { container } = render(<BookletPrint view={HAND_VIEW} />)
    for (const chapter of HAND_VIEW.chapters) {
      const section = sectionOf(container, chapter.id)
      const badges = section.querySelectorAll('[data-ai-badge]')
      expect(badges).toHaveLength(aiCount(chapter))
      for (const badge of badges) expect(badge).toHaveTextContent(HAND_VIEW.labels.aiBadge)
      const notes = section.querySelectorAll('[data-ai-note]')
      expect(notes).toHaveLength(aiCount(chapter) > 0 ? 1 : 0)
      for (const note of notes) expect(note).toHaveTextContent(HAND_VIEW.labels.aiNote)
    }
    expect(sectionOf(container, 'myCondition').querySelectorAll('[data-ai-badge]')).toHaveLength(1)
    expect(sectionOf(container, 'callIf').querySelector('[data-ai-note]')).toBeNull()
  })

  it.each(CLEAN_IDS)('%s: 배지 수가 뷰의 AI 문장 수와 같다', (id) => {
    const view = exampleView(id)
    const { container } = render(<BookletPrint view={view} />)
    const expected = view.chapters.reduce((sum, chapter) => sum + aiCount(chapter), 0)
    expect(container.querySelectorAll('[data-ai-badge]')).toHaveLength(expected)
    for (const chapter of view.chapters) {
      const notes = sectionOf(container, chapter.id).querySelectorAll('[data-ai-note]')
      expect(notes).toHaveLength(aiCount(chapter) > 0 ? 1 : 0)
    }
  })
})

describe('BookletPrint: 아이콘', () => {
  it('같은 교육 코드 문장은 어느 장에 있든 같은 아이콘이다', () => {
    const { container } = render(<BookletPrint view={HAND_VIEW} />)
    const icons = [...container.querySelectorAll<HTMLImageElement>('img[data-icon="WITH_WATER"]')]
    const chapters = icons.map((icon) =>
      icon.closest('[data-chapter]')?.getAttribute('data-chapter'),
    )
    expect(chapters).toEqual(['myMeds', 'todoDont'])
    for (const icon of icons) expect(icon.getAttribute('src')).toBe(EDUCATION_ICONS.WITH_WATER)
    const rash = container.querySelector('img[data-icon="CALL_IF_RASH"]')
    expect(rash?.getAttribute('src')).toBe(EDUCATION_ICONS.CALL_IF_RASH)
  })

  it('해야 할 것·안 되는 것의 자유 문장은 todo·dont 기본 아이콘이다', () => {
    const { getByText } = render(<BookletPrint view={HAND_VIEW} />)
    const walk = getByText('Walk daily').closest('li')
    const lifting = getByText('No heavy lifting').closest('li')
    expect(walk?.querySelector('img[data-icon="todo"]')?.getAttribute('src')).toBe(TODO_ICON)
    expect(lifting?.querySelector('img[data-icon="dont"]')?.getAttribute('src')).toBe(DONT_ICON)
  })

  it('아이콘은 장식이라 대체 텍스트가 비어 있다', () => {
    const { container } = render(<BookletPrint view={HAND_VIEW} />)
    for (const icon of container.querySelectorAll('img[data-icon]')) {
      expect(icon.getAttribute('alt')).toBe('')
    }
  })
})

describe('BookletPrint: 바닥글', () => {
  it('바닥글 요소가 하나이고 고지 문구·119·병동 전화가 있다', () => {
    const { container } = render(<BookletPrint view={HAND_VIEW} />)
    const footers = container.querySelectorAll('[data-booklet-footer]')
    expect(footers).toHaveLength(1)
    const footer = footers[0]
    expect(footer).toHaveTextContent(HAND_VIEW.labels.disclaimer)
    expect(footer).toHaveTextContent('119')
    expect(footer).toHaveTextContent('02-1234-5678')
  })
})

describe('BookletPrint: 도움 전화', () => {
  // 이름 문구에 번호가 이미 들어 있어(예: "Cấp cứu 119") 한 줄로 이어 쓰면 "Cấp cứu 11911924 giờ"처럼 숫자가 붙는다
  it('줄마다 이름·전화·운영 시간이 각자 블록 요소로 나뉜다', () => {
    const help = chapterOf(EX01, 'help')
    const { container } = render(<BookletPrint view={EX01} />)
    const items = sectionOf(container, 'help').querySelectorAll('li')
    expect(items).toHaveLength(help.lines.length)
    help.lines.forEach((line, index) => {
      const parts = Array.from(items[index]?.children ?? [])
      expect(parts.map((part) => part.tagName)).toEqual(['DIV', 'DIV', 'DIV'])
      expect(parts.map((part) => part.textContent)).toEqual([line.name, line.tel, line.hours])
    })
  })
})

describe('BookletPrint: 기록표', () => {
  it.each(CLEAN_IDS)('%s: 머리글은 thead 안에 있고 줄 수가 뷰와 같다', (id) => {
    const view = exampleView(id)
    const record = chapterOf(view, 'record')
    const { container } = render(<BookletPrint view={view} />)
    const table = sectionOf(container, 'record').querySelector('table')
    expect(table).not.toBeNull()
    const thead = table?.querySelector('thead')
    for (const text of Object.values(record.headers)) expect(thead).toHaveTextContent(text)
    for (const slot of record.slots) expect(thead).toHaveTextContent(slot.label)
    const rows = table?.querySelectorAll('tbody tr') ?? []
    expect(rows).toHaveLength(record.dates.length)
    expect(rows[0]).toHaveTextContent(record.dates[0] ?? '?')
  })
})

describe('BookletPrint: 장 미리보기(currentChapter)', () => {
  it('주면 그 장 외의 장에만 data-screen-hidden이 붙는다', () => {
    const { container } = render(<BookletPrint view={EX01} currentChapter="record" />)
    for (const chapter of EX01.chapters) {
      const hidden = sectionOf(container, chapter.id).hasAttribute('data-screen-hidden')
      expect(hidden).toBe(chapter.id !== 'record')
    }
  })

  it('주지 않으면 어느 장에도 붙지 않는다', () => {
    const { container } = render(<BookletPrint view={EX01} />)
    expect(container.querySelectorAll('[data-screen-hidden]')).toHaveLength(0)
  })
})

describe('BookletPrint: 응급 카드', () => {
  it('항목을 수술·시술 → 약 → 알레르기 → 병동 전화 순서로 보인다(환자 화면과 같은 순서)', () => {
    const view = viewOf({
      ...HAND_PAYLOAD,
      emergency: { procedures: '충수 절제술', allergies: '페니실린' },
    })
    const { container } = render(<BookletPrint view={view} />)
    const { labels } = chapterOf(view, 'emergency')
    const dts = [...sectionOf(container, 'emergency').querySelectorAll('dt')]
    const order = dts.map((dt) => dt.querySelector('[lang="ko"]')?.textContent)
    expect(order).toEqual([
      labels.procedures.ko,
      labels.meds.ko,
      labels.allergies.ko,
      labels.wardPhone.ko,
    ])
  })
})
