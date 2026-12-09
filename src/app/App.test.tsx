import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { App } from './App.tsx'

const SAMPLES = {
  ko: '하루 3번 식후에 드세요',
  zh: '每日三次，饭后服用',
  vi: 'Mỗi lần 1 viên, ngày 3 lần. Giữ thuốc nơi khô ráo — ữ ặ ỗ ẫ'.normalize('NFC'),
  th: 'วันละ 3 ครั้ง หลังอาหาร',
} as const

// 베트남어 성조 조합 글자(NFC 단일 코드 포인트)
const VI_DIACRITICS = ['ữ', 'ặ', 'ỗ', 'ẫ'] as const

function elementsWithLang(container: HTMLElement, lang: string): Element[] {
  return [...container.querySelectorAll(`[lang="${lang}"]`)]
}

describe('App', () => {
  it('앱 제목을 렌더한다', () => {
    render(<App />)

    expect(screen.getByRole('heading', { level: 1, name: 'MediClear' })).toBeInTheDocument()
  })

  it.each(Object.entries(SAMPLES))('lang="%s" 예문 요소를 정확히 1개 렌더한다', (lang, text) => {
    const { container } = render(<App />)

    const elements = elementsWithLang(container, lang)
    expect(elements).toHaveLength(1)
    expect(elements[0]?.textContent).toBe(text)
  })

  it('베트남어 예문에 성조 조합 글자 ữ·ặ·ỗ·ẫ가 모두 들어 있다', () => {
    const { container } = render(<App />)

    const viText = (elementsWithLang(container, 'vi')[0]?.textContent ?? '').normalize('NFC')
    for (const letter of VI_DIACRITICS) {
      expect(viText).toContain(letter)
    }
  })

  it('루트 요소가 font-family로 --font-sans 토큰을 쓴다', () => {
    const { container } = render(<App />)

    expect(within(container).getByRole('main').style.fontFamily).toBe('var(--font-sans)')
  })
})
