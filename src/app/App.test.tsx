import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { lockedCheckState, unlockedCheckState } from '../test/checkStateFixture.ts'
import { App } from './App.tsx'
import { type AppState, createInitialState, type View } from './state.ts'
import { PREFS_KEY } from './usePrefs.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

function stateAt(view: View): AppState {
  return { ...createInitialState({}), view, run: { state: unlockedCheckState() } }
}

function currentStep(): string | null | undefined {
  return document.querySelector('[aria-current="step"]')?.textContent
}

describe('App', () => {
  it('상단 바에 앱 이름과 단계 표시를 두고 입력 화면으로 시작한다', () => {
    render(<App />)

    expect(screen.getByRole('banner')).toHaveTextContent('MediClear')
    expect(screen.getByRole('heading', { level: 1, name: '교육 메모 입력' })).toBeInTheDocument()
    expect(currentStep()).toBe('입력')
  })

  it.each([
    ['processing', '안내책자 만드는 중', '입력'],
    ['confirm', '번역 확인', '확인'],
  ] as const)('%s 화면은 "%s" 제목과 "%s" 단계를 보인다', (view, heading, step) => {
    render(<App initialState={stateAt(view)} />)

    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
    expect(currentStep()).toBe(step)
  })

  it('출력 화면은 "출력" 제목에 초점을 두고 출력 도구를 보이며 [확인으로 돌아가기]로 확인 화면에 간다', async () => {
    render(<App initialState={stateAt('output')} />)
    expect(currentStep()).toBe('출력')
    expect(screen.getByRole('heading', { level: 1, name: '출력' })).toHaveFocus()
    // 잠금이 풀린 상태라 출력 도구(장 넘김·인쇄)가 보인다
    expect(screen.getByRole('group', { name: '출력 도구' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '확인으로 돌아가기' }))

    expect(screen.getByRole('heading', { level: 1, name: '번역 확인' })).toBeInTheDocument()
    expect(currentStep()).toBe('확인')
  })

  it('잠긴 상태로 출력 화면이면 "출력" 제목에 초점을 두고 남은 조건을 보인다', () => {
    render(
      <App
        initialState={{
          ...createInitialState({}),
          view: 'output',
          run: { state: lockedCheckState() },
        }}
      />,
    )

    expect(screen.getByRole('heading', { level: 1, name: '출력' })).toHaveFocus()
    expect(screen.getByRole('list', { name: '남은 조건' })).toBeInTheDocument()
  })

  it('처리 결과 없이 출력 화면이면 확인 화면을 보인다', () => {
    render(<App initialState={{ ...createInitialState({}), view: 'output' }} />)

    expect(screen.getByRole('heading', { level: 1, name: '번역 확인' })).toBeInTheDocument()
    expect(currentStep()).toBe('확인')
  })

  it('처리 결과가 있으면 페이지를 떠날 때 경고한다', () => {
    render(<App initialState={stateAt('confirm')} />)

    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
  })

  it('입력이 없으면 페이지를 떠날 때 경고하지 않는다', () => {
    render(<App />)

    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
  })

  it('이 PC에 기억한 병동 전화·언어로 처음 상태를 만든다', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ wardPhone: '02-123-4567', lang: 'vi' }))

    render(<App />)

    expect(screen.getByLabelText('병동 전화')).toHaveValue('02-123-4567')
    expect(screen.getByRole('radio', { name: '베트남어 (vi)' })).toBeChecked()
  })

  it('입력 화면에서 [책자 만들기]를 누르면 처리 화면으로 넘어간다', async () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ lang: 'en' }))
    // 실제 API를 부르지 않도록 끝나지 않는 처리 실행 함수를 끼운다
    render(<App runPipeline={() => new Promise(() => {})} />)

    await userEvent.type(screen.getByRole('textbox', { name: '교육 메모' }), '메모')
    await userEvent.click(screen.getByRole('button', { name: '책자 만들기' }))

    expect(
      screen.getByRole('heading', { level: 1, name: '안내책자 만드는 중' }),
    ).toBeInTheDocument()
    expect(currentStep()).toBe('입력')
  })
})
