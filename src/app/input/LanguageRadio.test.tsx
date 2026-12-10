import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Lang } from '../../domain/index.ts'
import type { LoadPhrasesResult } from '../../phrases/index.ts'
import { LanguageRadio } from './LanguageRadio.tsx'

afterEach(cleanup)

const VI_ERROR: LoadPhrasesResult = {
  ok: false,
  errors: [
    { lang: 'vi', path: 'education.NO_ALCOHOL', message: '문장이 없습니다' },
    { lang: 'ko', path: 'education.WITH_WATER', message: '문장이 없습니다' },
    { lang: 'th', path: 'education.STORE_ROOM', message: '문장이 없습니다' },
    { lang: 'ingredients', path: 'aspirin', message: '형식 오류' },
  ],
}

function Stateful({ load }: { load: () => LoadPhrasesResult }) {
  const [lang, setLang] = useState<Lang | null>(null)
  return <LanguageRadio value={lang} onChange={setLang} loadPhrases={load} />
}

describe('LanguageRadio', () => {
  it('언어 네 개(en·zh·vi·th)를 라디오 그룹으로 보인다', () => {
    render(<LanguageRadio value={null} onChange={() => {}} loadPhrases={() => VI_ERROR} />)

    const group = screen.getByRole('group', { name: '안내책자 언어' })
    expect(group).toBeInTheDocument()
    const radios = screen.getAllByRole('radio')
    expect(radios.map((radio) => (radio as HTMLInputElement).value)).toEqual([
      'en',
      'zh',
      'vi',
      'th',
    ])
    expect(radios.every((radio) => !(radio as HTMLInputElement).checked)).toBe(true)
  })

  it('고르기 전에는 오류 문구를 보이지 않는다', () => {
    const load = vi.fn(() => VI_ERROR)
    render(<LanguageRadio value={null} onChange={() => {}} loadPhrases={load} />)

    expect(screen.queryByText(/문장 틀 없음/)).not.toBeInTheDocument()
  })

  it('vi를 고르면 vi·ko 데이터 오류 문구를 오류마다 한 줄 보이고, en을 고르면 ko 오류만 남는다', () => {
    render(<Stateful load={() => VI_ERROR} />)

    fireEvent.click(screen.getByRole('radio', { name: /vi/ }))
    expect(screen.getByRole('radio', { name: /vi/ })).toBeChecked()
    expect(
      screen.getByText('vi 문장 틀 없음: education.NO_ALCOHOL — 관리자에게 알려 주세요'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('ko 문장 틀 없음: education.WITH_WATER — 관리자에게 알려 주세요'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^th 문장 틀 없음/)).not.toBeInTheDocument()
    expect(screen.queryByText(/aspirin/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: /en/ }))
    expect(screen.queryByText(/^vi 문장 틀 없음/)).not.toBeInTheDocument()
    // 잠그지 않는다: 다른 언어도 여전히 고를 수 있다
    expect(screen.getByRole('radio', { name: /en/ })).toBeChecked()
  })

  it('vi 오류만 있을 때 en을 고르면 오류 문구가 없다', () => {
    const load = (): LoadPhrasesResult => ({
      ok: false,
      errors: [{ lang: 'vi', path: 'education.NO_ALCOHOL', message: '없음' }],
    })
    render(<LanguageRadio value="en" onChange={() => {}} loadPhrases={load} />)

    expect(screen.queryByText(/문장 틀 없음/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('라디오를 고르면 onChange로 언어 코드를 알린다', () => {
    const onChange = vi.fn()
    render(<LanguageRadio value={null} onChange={onChange} loadPhrases={() => VI_ERROR} />)

    fireEvent.click(screen.getByRole('radio', { name: /th/ }))

    expect(onChange).toHaveBeenCalledWith('th')
  })

  it('loadPhrases를 주지 않으면 실제 데이터를 쓴다(정상 데이터라 오류 문구 없음)', () => {
    render(<LanguageRadio value="zh" onChange={() => {}} />)

    expect(screen.getByRole('radio', { name: /zh/ })).toBeChecked()
    expect(screen.queryByText(/문장 틀 없음/)).not.toBeInTheDocument()
  })
})
