import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CheckState, recheck } from '../../check/index.ts'
import type { Sentence } from '../../domain/index.ts'
import { unlockedCheckState } from '../../test/checkStateFixture.ts'
import { MemoPanel } from './MemoPanel.tsx'

// recheck는 실제 함수로 돌리고 호출만 본다
vi.mock('../../check/index.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../check/index.ts')>()
  return { ...actual, recheck: vi.fn(actual.recheck) }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const MEMO = '3일 동안 샤워하지 마세요.\n술 금지\n열이 나면 오세요.'

function sentence(id: string, lines: number[]): Sentence {
  return {
    id,
    section: 'dont',
    ko: '문장',
    evidence: { type: 'memo', lines },
    kind: 'free',
    translated: 'text',
    backTranslated: '문장',
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: true,
  }
}

function fixtureState(): CheckState {
  const base = unlockedCheckState()
  return {
    ...base,
    input: { ...base.input, memo: MEMO },
    sentences: [sentence('s1', [0]), sentence('s2', [1]), sentence('s3', [2])],
  }
}

// 상위(확인 화면)처럼 state를 들고 onChange로 바꾼다. 마지막 state를 밖에서 볼 수 있게 spy로 넘긴다
function Harness({
  onState,
  busy = false,
}: {
  onState?: (state: CheckState) => void
  busy?: boolean
}) {
  const [state, setState] = useState(fixtureState)
  return (
    <MemoPanel
      state={state}
      busy={busy}
      onChange={(next) => {
        onState?.(next)
        setState(next)
      }}
    />
  )
}

function lineBox(n: number): HTMLElement {
  return screen.getByRole('textbox', { name: `메모 ${n}줄` })
}

describe('MemoPanel', () => {
  it('메모 줄마다 고칠 수 있는 칸을 보인다', () => {
    render(<Harness />)

    expect(lineBox(1)).toHaveValue('3일 동안 샤워하지 마세요.')
    expect(lineBox(2)).toHaveValue('술 금지')
    expect(lineBox(3)).toHaveValue('열이 나면 오세요.')
  })

  it('2번째 줄을 고쳐 저장하면 그 줄 근거 문장만 확인 전이 되고 다른 줄 근거 문장은 그대로다', async () => {
    const user = userEvent.setup()
    const onState = vi.fn()
    render(<Harness onState={onState} />)

    await user.clear(lineBox(2))
    await user.type(lineBox(2), '술 마시지 마세요')
    await user.click(screen.getByRole('button', { name: '메모 저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(recheck)).toHaveBeenCalledWith(expect.anything(), {
      kind: 'memoLine',
      line: 1,
      text: '술 마시지 마세요',
    })
    const next: CheckState = onState.mock.calls.at(-1)?.[0]
    expect(next.input.memo).toBe('3일 동안 샤워하지 마세요.\n술 마시지 마세요\n열이 나면 오세요.')
    const confirmedOf = (id: string) => next.sentences.find((s) => s.id === id)?.confirmed
    expect(confirmedOf('s2')).toBe(false)
    expect(confirmedOf('s1')).toBe(true)
    expect(confirmedOf('s3')).toBe(true)
  })

  it('바뀐 줄마다 차례로 recheck하고, 새 줄은 끝 번호로 더한다', async () => {
    const user = userEvent.setup()
    const onState = vi.fn()
    render(<Harness onState={onState} />)

    await user.type(lineBox(1), '!')
    await user.type(lineBox(3), '!')
    await user.click(screen.getByRole('button', { name: '줄 추가' }))
    await user.type(lineBox(4), '약은 식후에')
    await user.click(screen.getByRole('button', { name: '메모 저장' }))

    const lines = vi.mocked(recheck).mock.calls.map(([, change]) => change)
    expect(lines).toEqual([
      { kind: 'memoLine', line: 0, text: '3일 동안 샤워하지 마세요.!' },
      { kind: 'memoLine', line: 2, text: '열이 나면 오세요.!' },
      { kind: 'memoLine', line: 3, text: '약은 식후에' },
    ])
    expect(onState).toHaveBeenCalledTimes(1)
    expect(onState.mock.calls[0]?.[0].input.memo.split('\n')).toHaveLength(4)
    // 저장 뒤 칸은 새 메모를 보인다
    expect(lineBox(4)).toHaveValue('약은 식후에')
  })

  it('비어 있는 새 줄은 더하지 않는다', async () => {
    const user = userEvent.setup()
    const onState = vi.fn()
    render(<Harness onState={onState} />)

    await user.type(lineBox(2), '!')
    await user.click(screen.getByRole('button', { name: '줄 추가' }))
    await user.click(screen.getByRole('button', { name: '메모 저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledTimes(1)
    expect(onState.mock.calls[0]?.[0].input.memo.split('\n')).toHaveLength(3)
  })

  it('바뀐 것이 없으면 [메모 저장]이 disabled다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    const save = screen.getByRole('button', { name: '메모 저장' })
    expect(save).toBeDisabled()
    await user.type(lineBox(1), '!')
    expect(save).toBeEnabled()
  })

  it('[되돌리기]는 고친 글자를 버리고 원래 메모로 돌아간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.type(lineBox(1), '!')
    await user.click(screen.getByRole('button', { name: '줄 추가' }))
    await user.click(screen.getByRole('button', { name: '메모 되돌리기' }))

    expect(lineBox(1)).toHaveValue('3일 동안 샤워하지 마세요.')
    expect(screen.queryByRole('textbox', { name: '메모 4줄' })).toBeNull()
  })

  it('다시 번역 중(busy)에는 저장·줄 추가를 막는다(P-5)', async () => {
    const user = userEvent.setup()
    render(<Harness busy />)

    await user.type(lineBox(1), '!')

    expect(screen.getByRole('button', { name: '메모 저장' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '줄 추가' })).toBeDisabled()
  })

  it('밖에서 메모가 바뀌면 칸을 새 메모로 맞춘다', () => {
    const { rerender } = render(
      <MemoPanel state={fixtureState()} onChange={vi.fn()} busy={false} />,
    )
    const base = fixtureState()
    rerender(
      <MemoPanel
        state={{ ...base, input: { ...base.input, memo: '한 줄' } }}
        onChange={vi.fn()}
        busy={false}
      />,
    )

    expect(lineBox(1)).toHaveValue('한 줄')
    expect(screen.queryByRole('textbox', { name: '메모 2줄' })).toBeNull()
  })

  it('저장 뒤 포커스를 첫 저장 줄 칸으로 옮긴다(저장 버튼이 막혀도 포커스를 잃지 않게)', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.type(lineBox(2), '!')
    await user.click(screen.getByRole('button', { name: '메모 저장' }))

    expect(document.activeElement).toBe(lineBox(2))
  })
})
