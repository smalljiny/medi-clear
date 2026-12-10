import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CheckState, recheck } from '../../check/index.ts'
import type { Sentence } from '../../domain/index.ts'
import { unlockedCheckState } from '../../test/checkStateFixture.ts'
import { ConfirmTable } from './ConfirmTable.tsx'
import { RemovedList } from './RemovedList.tsx'

// recheck는 실제 함수로 돌리고 호출만 본다
vi.mock('../../check/index.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../check/index.ts')>()
  return { ...actual, recheck: vi.fn(actual.recheck) }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function sentence(id: string, ko: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'dont',
    ko,
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    translated: 'text',
    backTranslated: ko,
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: false,
    ...overrides,
  }
}

// s1은 표에, s2·s3은 뺀 문장(s3은 체크 코드를 해제하며 뺐다)
function fixtureState(): CheckState {
  const base = unlockedCheckState()
  return {
    ...base,
    input: { ...base.input, memo: '샤워 금지\n술 금지' },
    sentences: [
      sentence('s1', '샤워하지 마세요.'),
      sentence('s2', '술을 마시지 마세요.', { evidence: { type: 'memo', lines: [1] } }),
      sentence('s3', '무거운 것을 들지 마세요.', {
        kind: 'phrase',
        code: 'NO_LIFTING',
        evidence: { type: 'checked', code: 'NO_LIFTING' },
        status: 'phrase',
        translateState: 'notNeeded',
      }),
    ],
    removed: [{ id: 's2' }, { id: 's3', uncheckedCode: 'NO_LIFTING' }],
  }
}

// 확인 화면처럼 문장 표와 뺀 문장 목록이 state를 함께 쓴다
function Harness({
  onState,
  busy = false,
  initial = fixtureState(),
}: {
  onState?: (state: CheckState) => void
  busy?: boolean
  initial?: CheckState
}) {
  const [state, setState] = useState(initial)
  const onChange = (next: CheckState) => {
    onState?.(next)
    setState(next)
  }
  return (
    <>
      <ConfirmTable state={state} onChange={onChange} />
      <RemovedList state={state} onChange={onChange} busy={busy} />
    </>
  )
}

function tableIds(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('tr[data-sentence-id]')).map(
    (row) => row.dataset.sentenceId ?? '',
  )
}

describe('RemovedList', () => {
  it('접힌 상태가 기본이고 뺀 문장 수를 보인다', () => {
    render(<Harness />)

    const toggle = screen.getByRole('button', { name: '뺀 문장 2개' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('술을 마시지 마세요.')).toBeNull()
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
  })

  it('펼치면 뺀 문장과 [되돌리기]를 보이고, 다시 누르면 접는다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    const toggle = screen.getByRole('button', { name: '뺀 문장 2개' })
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByRole('list', { name: '뺀 문장 2개' })
    expect(within(list).getByText('술을 마시지 마세요.')).toBeInTheDocument()
    expect(within(list).getByText('2줄: 술 금지')).toBeInTheDocument()
    expect(within(list).getAllByRole('button', { name: '되돌리기' })).toHaveLength(2)

    await user.click(toggle)
    expect(screen.queryByRole('list', { name: '뺀 문장 2개' })).toBeNull()
  })

  it('[되돌리기] → 그 문장이 state.removed에서 빠지고 표에 다시 나온다', async () => {
    const user = userEvent.setup()
    const onState = vi.fn()
    render(<Harness onState={onState} />)
    expect(tableIds()).toEqual(['s1'])

    await user.click(screen.getByRole('button', { name: '뺀 문장 2개' }))
    const item = screen.getByText('무거운 것을 들지 마세요.').closest('li')
    if (item === null) throw new Error('item not found')
    await user.click(within(item).getByRole('button', { name: '되돌리기' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(expect.anything(), {
      kind: 'restore',
      id: 's3',
    })
    const next: CheckState = onState.mock.calls.at(-1)?.[0]
    expect(next.removed).toEqual([{ id: 's2' }])
    expect(next.input.checkedCodes).toEqual(['NO_LIFTING'])
    expect(tableIds()).toContain('s3')
    expect(screen.getByRole('button', { name: '뺀 문장 1개' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  it('뺀 문장이 없으면 펼쳤을 때 빈 안내를 보인다', async () => {
    const user = userEvent.setup()
    render(<RemovedList state={unlockedCheckState()} onChange={vi.fn()} busy={false} />)

    await user.click(screen.getByRole('button', { name: '뺀 문장 0개' }))

    expect(screen.getByText('뺀 문장이 없습니다')).toBeInTheDocument()
  })

  it('removed에 있지만 문장 목록에 없는 id는 보이지 않는다', async () => {
    const user = userEvent.setup()
    const base = fixtureState()
    render(
      <RemovedList
        state={{ ...base, removed: [...base.removed, { id: 'ghost' }] }}
        onChange={vi.fn()}
        busy={false}
      />,
    )

    await user.click(screen.getByRole('button', { name: '뺀 문장 2개' }))

    expect(screen.getAllByRole('button', { name: '되돌리기' })).toHaveLength(2)
  })

  it('다시 번역 중(busy)에는 [되돌리기]를 막는다(P-5)', async () => {
    const user = userEvent.setup()
    render(<Harness busy />)

    await user.click(screen.getByRole('button', { name: '뺀 문장 2개' }))

    for (const button of screen.getAllByRole('button', { name: '되돌리기' })) {
      expect(button).toBeDisabled()
    }
  })

  it('[되돌리기] 뒤 포커스는 다음 항목 버튼, 없으면 앞 항목 버튼, 없으면 펼침 버튼으로 간다', async () => {
    const user = userEvent.setup()
    const base = fixtureState()
    const initial = {
      ...base,
      sentences: [...base.sentences, sentence('s4', '뛰지 마세요.')],
      removed: [...base.removed, { id: 's4' }],
    }
    render(<Harness initial={initial} />)
    await user.click(screen.getByRole('button', { name: '뺀 문장 3개' }))
    const restoreOf = (ko: string) => {
      const item = screen.getByText(ko).closest('li')
      if (item === null) throw new Error(`item ${ko} not found`)
      return within(item).getByRole('button', { name: '되돌리기' })
    }

    // 가운데(s3) → 다음(s4)
    await user.click(restoreOf('무거운 것을 들지 마세요.'))
    expect(document.activeElement).toBe(restoreOf('뛰지 마세요.'))
    // 마지막(s4) → 앞(s2)
    await user.click(restoreOf('뛰지 마세요.'))
    expect(document.activeElement).toBe(restoreOf('술을 마시지 마세요.'))
    // 하나 남은 것(s2) → 펼침 버튼
    await user.click(restoreOf('술을 마시지 마세요.'))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '뺀 문장 0개' }))
  })

  it('각 [되돌리기]는 그 문장 글자로 설명된다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(screen.getByRole('button', { name: '뺀 문장 2개' }))

    const descriptions = screen
      .getAllByRole('button', { name: '되돌리기' })
      .map((button) => button.getAttribute('aria-describedby'))
      .map((ids) =>
        (ids ?? '')
          .split(' ')
          .map((id) => document.getElementById(id)?.textContent)
          .join(' '),
      )
    expect(descriptions[0]).toContain('술을 마시지 마세요.')
    expect(descriptions[1]).toContain('무거운 것을 들지 마세요.')
  })

  it('aria-controls는 펼쳤을 때 늘 있는 요소를 가리킨다(빈 목록 포함)', async () => {
    const user = userEvent.setup()
    render(<RemovedList state={unlockedCheckState()} onChange={vi.fn()} busy={false} />)
    const toggle = screen.getByRole('button', { name: '뺀 문장 0개' })
    expect(toggle).not.toHaveAttribute('aria-controls')

    await user.click(toggle)

    const target = document.getElementById(toggle.getAttribute('aria-controls') ?? '')
    expect(target).not.toBeNull()
    expect(target).toHaveTextContent('뺀 문장이 없습니다')
  })
})
