import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lockedCheckState, unlockedCheckState } from '../test/checkStateFixture.ts'
import { OutputScreen } from './OutputScreen.tsx'

afterEach(cleanup)

describe('OutputScreen (임시 화면)', () => {
  it('잠금이 풀린 상태면 "출력 잠금 풀림"을 보인다', () => {
    render(<OutputScreen state={unlockedCheckState()} onBack={() => {}} />)

    expect(screen.getByText('출력 잠금 풀림')).toBeInTheDocument()
    expect(screen.queryByText(/^출력 잠금:/)).not.toBeInTheDocument()
  })

  it('잠긴 상태면 남은 조건을 보인다', () => {
    render(<OutputScreen state={lockedCheckState()} onBack={() => {}} />)

    expect(screen.getByText('출력 잠금: 병동 전화 없음')).toBeInTheDocument()
    expect(screen.queryByText('출력 잠금 풀림')).not.toBeInTheDocument()
  })

  it('남은 조건이 여럿이면 쉼표로 이어 보인다', () => {
    const state = lockedCheckState()
    const unconfirmed = {
      ...state,
      input: {
        ...state.input,
        meds: [
          {
            productName: '노바스크정',
            slots: [],
            irregular: false,
            confirmed: false,
            manualFields: [],
            source: 'krcore' as const,
          },
        ],
      },
    }

    render(<OutputScreen state={unconfirmed} onBack={() => {}} />)

    expect(screen.getByText('출력 잠금: 확인 안 된 줄, 병동 전화 없음')).toBeInTheDocument()
  })

  it('[확인으로 돌아가기]가 onBack을 부른다', async () => {
    const onBack = vi.fn()
    render(<OutputScreen state={unlockedCheckState()} onBack={onBack} />)

    await userEvent.click(screen.getByRole('button', { name: '확인으로 돌아가기' }))

    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
