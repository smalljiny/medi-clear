import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { lockedCheckState, unlockedCheckState } from '../test/checkStateFixture.ts'
import { App } from './App.tsx'
import { type AppState, createInitialState, type RxState } from './state.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const BUTTON = '인쇄 · QR 만들기'

const RX: RxState = {
  source: 'text',
  meds: [],
  errors: [],
  sourceText: '타이레놀 1정 아침 5일',
  removedCount: 0,
}

function confirmAt(locked: boolean, rx: RxState | null = null): AppState {
  return {
    ...createInitialState({}),
    view: 'confirm',
    rx,
    run: { state: locked ? lockedCheckState() : unlockedCheckState() },
  }
}

describe('App 확인 화면 → 출력 화면', () => {
  it('잠금이 풀렸으면 [인쇄 · QR 만들기]로 출력 화면에 가고 [확인으로 돌아가기]로 돌아온다', async () => {
    render(<App initialState={confirmAt(false)} />)

    await userEvent.click(screen.getByRole('button', { name: BUTTON }))

    expect(screen.getByRole('heading', { level: 1, name: '출력' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '확인으로 돌아가기' }))
    expect(screen.getByRole('heading', { level: 1, name: '번역 확인' })).toHaveFocus()
  })

  it('잠겨 있으면 버튼이 막혀 있다', () => {
    render(<App initialState={confirmAt(true)} />)

    expect(screen.getByRole('button', { name: BUTTON })).toBeDisabled()
  })

  it('확인 화면에서 고친 값(병동 전화)은 처리 결과에 반영되어 출력 화면으로 이어진다', async () => {
    render(<App initialState={confirmAt(true)} />)

    await userEvent.type(screen.getByRole('textbox', { name: '병동 전화' }), '02-1234-5678')
    await userEvent.click(screen.getByRole('button', { name: BUTTON }))

    expect(screen.getByRole('group', { name: '출력 도구' })).toBeInTheDocument()
    expect(screen.queryByText('아직 출력할 수 없습니다')).not.toBeInTheDocument()
  })

  it('처방 원문(rx.sourceText)을 약 표 옆에 보인다', () => {
    render(<App initialState={confirmAt(false, RX)} />)

    expect(screen.getByText('타이레놀 1정 아침 5일')).toBeInTheDocument()
  })
})
