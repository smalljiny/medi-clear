// 환자 화면 진입(PatientApp) 테스트: 해시 풀기 실패 오류 화면, html lang, 홈 카드, history 이동
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { compressToEncodedURIComponent } from 'lz-string'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmAll } from '../../fixtures/booklet/confirmAll.ts'
import { loadClean } from '../../fixtures/examples/checkFixtures.ts'
import { type BookletPayload, toPayload } from '../booklet/payload.ts'
import { fixedText } from '../booklet/viewLookup.ts'
import type { Lang } from '../domain/index.ts'
import { type LoadPhrasesResult, loadPhrases, type PhraseData } from '../phrases/load.ts'
import { LANG5, type Lang5, type LanguageFile } from '../phrases/schema.ts'
import { type Raw, remove } from '../phrases/testFixtures.ts'
import { PatientApp } from './PatientApp.tsx'

function realPhrases(): PhraseData {
  const loaded = loadPhrases()
  if (!loaded.ok) throw new Error('번들 문장 데이터가 깨졌다')
  return loaded.data
}

const PHRASES = realPhrases()
const MENU_ORDER = ['review', 'question', 'callIf', 'nextVisitMeds', 'emergency', 'help'] as const

// 책자 언어 fixed 점 경로의 문구(없으면 테스트 준비 오류)
function fixed(lang: Lang5, path: string): string {
  const value = fixedText(PHRASES.languages[lang], path)
  if (value === undefined) throw new Error(`fixed.${path} 없음`)
  return value
}

function nested(lang: Lang5, section: string, key: string): string {
  return fixed(lang, `${section}.${key}`)
}

function payloadFor(lang: Lang): BookletPayload {
  return { ...toPayload(confirmAll(loadClean('ex01'))), lang }
}

function hashOf(payload: BookletPayload): string {
  return `#${compressToEncodedURIComponent(JSON.stringify(payload))}`
}

// 주소를 /p/<hash>로 바꾼다(history 항목을 늘리지 않는다)
function setHash(hash: string): void {
  window.history.replaceState(null, '', `/p/${hash}`)
}

// 책자 언어 파일의 fixed 점 경로 하나를 뺀 문장 데이터
function withoutFixed(lang: Lang, path: string): LoadPhrasesResult {
  const file = PHRASES.languages[lang]
  const fixed = remove(file.fixed as Raw, path) as LanguageFile['fixed']
  return {
    ok: true,
    data: { ...PHRASES, languages: { ...PHRASES.languages, [lang]: { ...file, fixed } } },
  }
}

function expectErrorScreen(container: HTMLElement): void {
  for (const lang of LANG5) {
    const element = container.querySelector(`[lang="${lang}"]`)
    expect(element?.textContent).toBe(nested(lang, 'patient', 'errorReissue'))
  }
  const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'))
  expect(hrefs).toEqual(['tel:119', 'tel:1345'])
  expect(screen.queryAllByRole('button')).toHaveLength(0)
}

let originalLang: string

beforeEach(() => {
  originalLang = document.documentElement.lang
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
  document.documentElement.lang = originalLang
})

describe('PatientApp: 오류 화면', () => {
  it('깨진 해시면 5개 언어 재발급 문장과 119·1345 전화 링크를 보인다', () => {
    setHash('#%%%not-a-booklet')
    const { container } = render(<PatientApp />)

    expectErrorScreen(container)
  })

  it('빈 해시면 오류 화면을 보인다', () => {
    setHash('')
    const { container } = render(<PatientApp />)

    expectErrorScreen(container)
  })

  it('buildView가 missing을 돌려주면 오류 화면을 보인다', () => {
    setHash(hashOf(payloadFor('en')))
    const { container } = render(<PatientApp loadData={() => withoutFixed('en', 'langName')} />)

    expectErrorScreen(container)
  })

  it('책자 언어의 메뉴 문구가 빠져 있으면 오류 화면을 보인다', () => {
    setHash(hashOf(payloadFor('vi')))
    const { container } = render(<PatientApp loadData={() => withoutFixed('vi', 'menu.help')} />)

    expectErrorScreen(container)
  })

  it('문장 데이터 검증이 실패해도 오류 화면을 보인다', () => {
    setHash(hashOf(payloadFor('en')))
    const { container } = render(<PatientApp loadData={() => ({ ok: false, errors: [] })} />)

    expectErrorScreen(container)
  })

  it('오류 화면에서는 html lang을 바꾸지 않는다', () => {
    document.documentElement.lang = 'ko'
    setHash('')
    render(<PatientApp />)

    expect(document.documentElement.lang).toBe('ko')
  })
})

describe('PatientApp: 홈', () => {
  it.each(['en', 'zh', 'vi', 'th'] as const)(
    '성공하면 html lang이 책자 언어(%s)가 된다',
    (lang) => {
      setHash(hashOf(payloadFor(lang)))
      render(<PatientApp />)

      expect(document.documentElement.lang).toBe(lang)
    },
  )

  it('상단 띠에 책자 언어 이름과 표지 제목을 보이고 언어 바꾸기는 없다', () => {
    setHash(hashOf(payloadFor('zh')))
    render(<PatientApp />)

    const banner = screen.getByRole('banner')
    expect(banner).toHaveTextContent(fixed('zh', 'langName'))
    expect(banner).toHaveTextContent(nested('zh', 'chapters', 'cover'))
    expect(
      within(banner).getByRole('heading', { level: 1, name: nested('zh', 'chapters', 'cover') }),
    ).toBeVisible()
    expect(within(banner).queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
  })

  it('메뉴 카드 6개를 review·question·callIf·nextVisitMeds·emergency·help 순서로 보인다', () => {
    setHash(hashOf(payloadFor('th')))
    render(<PatientApp />)

    const labels = screen.getAllByRole('button').map((button) => button.textContent)
    expect(labels).toEqual(MENU_ORDER.map((id) => nested('th', 'menu', id)))
  })
})

describe('PatientApp: 메뉴 이동', () => {
  it.each(MENU_ORDER)('%s 카드를 누르면 pushState로 이동하고 해시는 그대로다', async (id) => {
    const hash = hashOf(payloadFor('en'))
    setHash(hash)
    const pushState = vi.spyOn(window.history, 'pushState')
    render(<PatientApp />)

    fireEvent.click(screen.getByRole('button', { name: nested('en', 'menu', id) }))

    expect(pushState).toHaveBeenCalledTimes(1)
    expect(pushState).toHaveBeenCalledWith({ menu: id }, '')
    expect(window.location.hash).toBe(hash)
    expect(screen.getByRole('heading', { level: 1, name: nested('en', 'menu', id) })).toBeVisible()
    // 홈 카드는 더 이상 보이지 않는다(메뉴 화면 자체의 버튼은 있을 수 있다)
    for (const other of MENU_ORDER) {
      expect(
        screen.queryByRole('button', { name: nested('en', 'menu', other) }),
      ).not.toBeInTheDocument()
    }
    // 질문·복용 체크 화면이 책자 id를 구하는 비동기 작업을 끝낸다(act 경고 방지)
    await act(async () => {})
  })

  it('popstate가 오면 홈으로 돌아온다', () => {
    setHash(hashOf(payloadFor('en')))
    render(<PatientApp />)
    fireEvent.click(screen.getByRole('button', { name: nested('en', 'menu', 'callIf') }))

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })

    expect(screen.getAllByRole('button')).toHaveLength(MENU_ORDER.length)
    expect(screen.queryByRole('heading', { name: nested('en', 'menu', 'callIf') })).toBeNull()
  })

  it.each(['popstate', 'hashchange'])('언마운트하면 등록한 %s 처리 함수를 뗀다', (type) => {
    setHash(hashOf(payloadFor('en')))
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = render(<PatientApp />)
    const handlers = add.mock.calls.filter(([name]) => name === type).map(([, handler]) => handler)

    unmount()

    expect(handlers).toHaveLength(1)
    expect(remove).toHaveBeenCalledWith(type, handlers[0])
  })

  it('메뉴 화면을 열면 제목에 초점을 옮긴다', () => {
    setHash(hashOf(payloadFor('en')))
    render(<PatientApp />)

    fireEvent.click(screen.getByRole('button', { name: nested('en', 'menu', 'emergency') }))

    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('뒤로 가기로 홈에 오면 마지막으로 연 카드에 초점을 돌려준다', () => {
    setHash(hashOf(payloadFor('en')))
    render(<PatientApp />)
    fireEvent.click(screen.getByRole('button', { name: nested('en', 'menu', 'callIf') }))

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    })

    expect(screen.getByRole('button', { name: nested('en', 'menu', 'callIf') })).toHaveFocus()
  })

  it('앞으로 가기(popstate에 메뉴 상태)면 그 메뉴 화면을 보인다', () => {
    setHash(hashOf(payloadFor('en')))
    render(<PatientApp />)

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { menu: 'emergency' } }))
    })

    expect(
      screen.getByRole('heading', { level: 1, name: nested('en', 'menu', 'emergency') }),
    ).toBeVisible()
  })

  it('메뉴 상태가 아닌 popstate 값은 홈으로 본다', () => {
    setHash(hashOf(payloadFor('en')))
    render(<PatientApp />)
    fireEvent.click(screen.getByRole('button', { name: nested('en', 'menu', 'help') }))

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { menu: 'nope' } }))
    })

    expect(screen.getAllByRole('button')).toHaveLength(MENU_ORDER.length)
  })

  it('새로 고침으로 history에 메뉴 상태가 남아 있으면 그 메뉴 화면에서 시작한다', () => {
    const hash = hashOf(payloadFor('en'))
    window.history.replaceState({ menu: 'question' }, '', `/p/${hash}`)
    render(<PatientApp />)

    expect(
      screen.getByRole('heading', { level: 1, name: nested('en', 'menu', 'question') }),
    ).toBeVisible()
    expect(window.location.hash).toBe(hash)
  })
})

describe('PatientApp: 해시 바뀜', () => {
  it('같은 탭에서 해시가 다른 책자로 바뀌면 새 책자로 다시 시작해 홈을 보인다', () => {
    setHash(hashOf(payloadFor('en')))
    render(<PatientApp />)
    fireEvent.click(screen.getByRole('button', { name: nested('en', 'menu', 'help') }))

    act(() => {
      setHash(hashOf(payloadFor('vi')))
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })

    expect(document.documentElement.lang).toBe('vi')
    expect(screen.getByRole('banner')).toHaveTextContent(fixed('vi', 'langName'))
    expect(screen.getAllByRole('button')).toHaveLength(MENU_ORDER.length)
  })

  it('바뀐 해시가 깨져 있으면 오류 화면을 보인다', () => {
    setHash(hashOf(payloadFor('en')))
    const { container } = render(<PatientApp />)

    act(() => {
      setHash('#broken')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })

    expectErrorScreen(container)
  })
})
