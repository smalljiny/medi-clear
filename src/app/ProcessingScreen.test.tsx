import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ProcessingScreen } from './ProcessingScreen.tsx'

afterEach(cleanup)

function liveRegion(): HTMLElement {
  const region = document.querySelector<HTMLElement>('[aria-live="polite"]')
  if (region === null) throw new Error('aria-live 영역이 없다')
  return region
}

describe('ProcessingScreen', () => {
  it('"안내책자 만드는 중" 제목과 단계 4개를 차례로 보인다', () => {
    render(<ProcessingScreen progress={{ stage: 'organize' }} />)

    expect(
      screen.getByRole('heading', { level: 1, name: '안내책자 만드는 중' }),
    ).toBeInTheDocument()
    const items = screen.getAllByRole('listitem').map((item) => item.textContent)
    expect(items).toEqual(['정리', '검사', '번역', '역번역'])
  })

  it('번역 단계면 "번역"과 "3/7 문장"을 aria-live 영역에 보인다', () => {
    render(<ProcessingScreen progress={{ stage: 'translate', done: 3, total: 7 }} />)

    const region = liveRegion()
    expect(region).toHaveTextContent('번역')
    expect(region).toHaveTextContent('3/7 문장')
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('번역')
  })

  it('역번역 단계도 완료 문장 수를 보인다', () => {
    render(<ProcessingScreen progress={{ stage: 'back', done: 0, total: 5 }} />)

    expect(liveRegion()).toHaveTextContent('역번역')
    expect(liveRegion()).toHaveTextContent('0/5 문장')
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('역번역')
  })

  it.each([
    [{ stage: 'organize' } as const, '정리'],
    [{ stage: 'check' } as const, '검사'],
  ])('%o 단계는 이름만 보이고 문장 수는 없다', (progress, name) => {
    render(<ProcessingScreen progress={progress} />)

    expect(liveRegion()).toHaveTextContent(name)
    expect(liveRegion()).not.toHaveTextContent('문장')
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent(name)
  })

  it('처음 보일 때 제목에 포커스를 옮긴다', () => {
    render(<ProcessingScreen progress={null} />)

    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('진행 영역은 단계 이름과 문장 수를 함께 읽도록 aria-atomic이다', () => {
    render(<ProcessingScreen progress={null} />)

    expect(liveRegion()).toHaveAttribute('aria-atomic', 'true')
  })

  it('진행 알림 전(null)이면 정리 단계로 보인다', () => {
    render(<ProcessingScreen progress={null} />)

    expect(liveRegion()).toHaveTextContent('정리')
  })

  it('끝남(done)이면 마지막 단계인 역번역으로 보인다', () => {
    render(<ProcessingScreen progress={{ stage: 'done' }} />)

    expect(liveRegion()).toHaveTextContent('역번역')
    expect(liveRegion()).not.toHaveTextContent('문장')
  })
})
