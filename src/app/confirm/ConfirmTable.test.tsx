import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CheckState, recheck } from '../../check/index.ts'
import type { Sentence } from '../../domain/index.ts'
import type { RetrySentenceResult } from '../../pipeline/index.ts'
import { unlockedCheckState } from '../../test/checkStateFixture.ts'
import { ConfirmTable } from './ConfirmTable.tsx'
import type { Retranslate, RetrySentenceFn } from './useRetranslate.ts'

// recheck는 실제 함수로 돌리고 호출만 본다
vi.mock('../../check/index.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../check/index.ts')>()
  return { ...actual, recheck: vi.fn(actual.recheck) }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const MEMO = '3일 동안 샤워하지 마세요.\n술 금지'

function sentence(id: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'dont',
    ko: '3일 동안 샤워하지 마세요.',
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    translated: 'Do not shower for 3 days.',
    backTranslated: '3일 동안 샤워하지 마세요.',
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: false,
    ...overrides,
  }
}

// 표 순서(SectionSchema): p1(myMeds) · red1(todo) · free1(dont) · ff1(callIf)
function fixtureState(): CheckState {
  const base = unlockedCheckState()
  return {
    ...base,
    input: { ...base.input, memo: MEMO },
    sentences: [
      sentence('free1'),
      sentence('ff1', {
        section: 'callIf',
        ko: '열이 나면 병원에 오세요.',
        translated: undefined,
        backTranslated: undefined,
        translateState: 'forwardFailed',
      }),
      sentence('red1', {
        section: 'todo',
        status: 'red',
        reasons: [{ rule: 'R1', message: '숫자가 다릅니다' }],
      }),
      sentence('p1', {
        section: 'myMeds',
        kind: 'phrase',
        code: 'NO_ALCOHOL',
        ko: '술을 마시지 마세요.',
        evidence: { type: 'memo', lines: [1] },
        translated: undefined,
        backTranslated: undefined,
        aiTranslated: false,
        status: 'phrase',
        translateState: 'notNeeded',
      }),
    ],
  }
}

type Props = { retry?: RetrySentenceFn; retranslate?: Retranslate; initial?: CheckState }

// 상위(확인 화면)처럼 state를 들고 onChange로 바꾼다
function Harness({ retry, retranslate, initial = fixtureState() }: Props) {
  const [state, setState] = useState(initial)
  return (
    <>
      <button type="button">앞 버튼</button>
      <ConfirmTable
        state={state}
        onChange={setState}
        retrySentence={retry}
        retranslate={retranslate}
      />
    </>
  )
}

function rowOf(id: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(`tr[data-sentence-id="${id}"]`)
  if (row === null) throw new Error(`row ${id} not found`)
  return row
}

function rowIds(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('tr[data-sentence-id]')).map(
    (row) => row.dataset.sentenceId ?? '',
  )
}

function tabStops(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('tr[data-sentence-id][tabindex="0"]'))
}

const passRetry = (): RetrySentenceFn =>
  vi.fn(async (state: CheckState): Promise<RetrySentenceResult> => ({ state }))

describe('ConfirmTable 표시', () => {
  it('머리 4열과 빼지 않은 문장을 SectionSchema 순서로 보인다', () => {
    const initial = { ...fixtureState(), removed: [{ id: 'free1' }] }
    render(<Harness initial={initial} />)

    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(['메모 원문', '정리된 한국어', '역번역', '상태'])
    expect(rowIds()).toEqual(['p1', 'red1', 'ff1'])
  })

  it('메모 원문 칸에 근거 줄, 빨강 줄 아래에 이유 목록을 보인다', () => {
    render(<Harness />)

    expect(within(rowOf('free1')).getByText('1줄: 3일 동안 샤워하지 마세요.')).toBeInTheDocument()
    expect(within(rowOf('red1')).getByText('빨강')).toBeInTheDocument()
    expect(screen.getByText('숫자가 다릅니다')).toBeInTheDocument()
  })

  it('검수 문장 줄의 역번역 칸에 코드, 번역 실패 줄에 실패 표시를 보인다', () => {
    render(<Harness />)

    expect(within(rowOf('p1')).getByText('NO_ALCOHOL')).toBeInTheDocument()
    expect(within(rowOf('ff1')).getByText('번역하지 못했습니다')).toBeInTheDocument()
  })

  it('역번역 실패 줄에 역번역 실패 표시를 보인다', () => {
    const base = fixtureState()
    const initial = {
      ...base,
      sentences: [sentence('b1', { translateState: 'backFailed', backTranslated: undefined })],
    }
    render(<Harness initial={initial} />)

    expect(within(rowOf('b1')).getByText('역번역하지 못했습니다')).toBeInTheDocument()
  })

  it('체크한 교육과 합쳐진 메모 문장은 "체크한 교육" 표시를 함께 단다', () => {
    const base = fixtureState()
    const initial = { ...base, input: { ...base.input, checkedCodes: ['NO_ALCOHOL'] } }
    render(<Harness initial={initial} />)

    expect(within(rowOf('p1')).getByText('체크한 교육')).toBeInTheDocument()
  })

  it('문장이 없으면 빈 안내를 보인다', () => {
    render(<Harness initial={unlockedCheckState()} />)

    expect(screen.getByText('확인할 문장이 없습니다')).toBeInTheDocument()
  })

  it('[다시 시도]는 번역 실패 줄에만 있다', () => {
    render(<Harness />)

    expect(within(rowOf('ff1')).getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
    expect(within(rowOf('free1')).queryByRole('button', { name: '다시 시도' })).toBeNull()
  })
})

describe('ConfirmTable 키보드', () => {
  it('Tab으로 표에 들어가면 첫 줄에 포커스, ↓·↑로 이동하고 tabIndex=0인 줄은 늘 하나다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    screen.getByRole('button', { name: '앞 버튼' }).focus()
    await user.tab()
    expect(rowOf('p1')).toHaveFocus()
    expect(tabStops()).toEqual([rowOf('p1')])

    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(rowOf('free1')).toHaveFocus()
    expect(tabStops()).toEqual([rowOf('free1')])

    await user.keyboard('{ArrowUp}')
    expect(rowOf('red1')).toHaveFocus()
    expect(tabStops()).toEqual([rowOf('red1')])
  })

  it('끝 줄에서 ↓, 첫 줄에서 ↑는 그 자리에 머문다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf('p1').focus()
    await user.keyboard('{ArrowUp}')
    expect(rowOf('p1')).toHaveFocus()
    rowOf('ff1').focus()
    await user.keyboard('{ArrowDown}')
    expect(rowOf('ff1')).toHaveFocus()
    expect(tabStops()).toEqual([rowOf('ff1')])
  })

  it('Tab은 지금 줄의 [고치기]로 간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf('free1').focus()
    await user.tab()
    expect(within(rowOf('free1')).getByRole('button', { name: '고치기' })).toHaveFocus()
  })

  it('통과 줄에서 Enter → 그 줄 ✓, 포커스가 다음 줄로 간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf('free1').focus()
    await user.keyboard('{Enter}')

    expect(within(rowOf('free1')).getByText('확인함', { exact: false })).toBeInTheDocument()
    expect(rowOf('ff1')).toHaveFocus()
  })

  it('빨강 줄에서 Enter → 확인되지 않고 거절 이유가 aria-live 영역에 나온다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf('red1').focus()
    await user.keyboard('{Enter}')

    expect(within(rowOf('red1')).queryByText('확인함', { exact: false })).toBeNull()
    const live = document.querySelector('[aria-live="polite"]')
    expect(live).toHaveTextContent('빨강 줄은 고치거나 빼야 확인할 수 있습니다')
    expect(rowOf('red1')).toHaveFocus()
  })

  it('번역 실패 줄에서 Enter → 확인되지 않고 거절 이유가 aria-live 영역에 나온다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf('ff1').focus()
    await user.keyboard('{Enter}')

    expect(within(rowOf('ff1')).queryByText('확인함', { exact: false })).toBeNull()
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent(
      '번역하지 못한 줄은 다시 시도하거나 고쳐야 확인할 수 있습니다',
    )
  })

  it('줄 안 버튼에서 누른 Enter는 줄 확인으로 처리하지 않는다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    within(rowOf('free1')).getByRole('button', { name: '고치기' }).focus()
    await user.keyboard('{Enter}')

    expect(within(rowOf('free1')).queryByText('확인함', { exact: false })).toBeNull()
    expect(screen.getByRole('textbox', { name: '문장' })).toBeInTheDocument()
  })
})

describe('ConfirmTable 고치기', () => {
  it('저장하면 recheck(sentence)를 부르고 free 문장이면 그 id로 retrySentence를 부르며 줄은 확인 전이다', async () => {
    const user = userEvent.setup()
    const retry = passRetry()
    const base = fixtureState()
    const initial = {
      ...base,
      sentences: base.sentences.map((s) => (s.id === 'free1' ? { ...s, confirmed: true } : s)),
    }
    render(<Harness retry={retry} initial={initial} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    const box = screen.getByRole('textbox', { name: '문장' })
    await user.clear(box)
    await user.type(box, '5일 동안 샤워하지 마세요.')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'sentence', id: 'free1', ko: '5일 동안 샤워하지 마세요.' }),
    )
    expect(retry).toHaveBeenCalledTimes(1)
    const [passed, id] = vi.mocked(retry).mock.calls[0] ?? []
    expect(id).toBe('free1')
    expect(passed?.sentences.find((s) => s.id === 'free1')?.ko).toBe('5일 동안 샤워하지 마세요.')
    expect(within(rowOf('free1')).getByText('5일 동안 샤워하지 마세요.')).toBeInTheDocument()
    expect(within(rowOf('free1')).queryByText('확인함', { exact: false })).toBeNull()
    expect(screen.queryByRole('textbox', { name: '문장' })).toBeNull()
  })

  it('근거 줄 체크박스를 바꾸면 evidenceLines로 넘긴다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    expect(screen.getByRole('checkbox', { name: '1줄: 3일 동안 샤워하지 마세요.' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: '2줄: 술 금지' }))
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'sentence', id: 'free1', evidenceLines: [0, 1] }),
    )
  })

  it('근거 줄 체크를 끄면 빈 evidenceLines로 넘기고, 다시 켜서 처음과 같으면 넘기지 않는다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    const first = screen.getByRole('checkbox', { name: '1줄: 3일 동안 샤워하지 마세요.' })
    await user.click(first)
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(vi.mocked(recheck)).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'sentence', id: 'free1', evidenceLines: [] }),
    )

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    await user.click(screen.getByRole('checkbox', { name: '1줄: 3일 동안 샤워하지 마세요.' }))
    await user.click(screen.getByRole('checkbox', { name: '1줄: 3일 동안 샤워하지 마세요.' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(vi.mocked(recheck).mock.lastCall?.[1]).not.toHaveProperty('evidenceLines')
  })

  it('검수 문장을 글자 그대로 저장하면 다시 번역하지 않는다', async () => {
    const user = userEvent.setup()
    const retry = passRetry()
    render(<Harness retry={retry} />)

    await user.click(within(rowOf('p1')).getByRole('button', { name: '고치기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ kind: 'sentence', id: 'p1' }),
    )
    expect(retry).not.toHaveBeenCalled()
  })

  it('Esc는 편집을 취소하고 문장 글자를 바꾸지 않으며 줄로 포커스를 돌린다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    const box = screen.getByRole('textbox', { name: '문장' })
    await user.clear(box)
    await user.type(box, '바뀐 글자')
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('textbox', { name: '문장' })).toBeNull()
    expect((rowOf('free1') as HTMLTableRowElement).cells[1]).toHaveTextContent(
      '3일 동안 샤워하지 마세요.',
    )
    expect(vi.mocked(recheck)).not.toHaveBeenCalled()
    expect(rowOf('free1')).toHaveFocus()
  })

  it('[취소] 버튼도 편집을 닫고 줄로 포커스를 돌린다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    await user.click(within(rowOf('red1')).getByRole('button', { name: '고치기' }))
    await user.click(screen.getByRole('button', { name: '취소' }))

    expect(screen.queryByRole('textbox', { name: '문장' })).toBeNull()
    expect(rowOf('red1')).toHaveFocus()
  })
})

describe('ConfirmTable 빼기·다시 시도', () => {
  it('[빼기] → 그 줄이 표에서 사라지고 다음 줄에 포커스가 간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf('red1')).getByRole('button', { name: '빼기' }))

    expect(rowIds()).toEqual(['p1', 'free1', 'ff1'])
    expect(rowOf('free1')).toHaveFocus()
    expect(tabStops()).toEqual([rowOf('free1')])
  })

  it('마지막 줄을 빼면 앞 줄에 포커스가 간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf('ff1')).getByRole('button', { name: '빼기' }))

    expect(rowOf('free1')).toHaveFocus()
  })

  it('[다시 시도] → retrySentence가 불리고, 진행 중에는 다른 줄의 [고치기]가 disabled이며 Enter 확인이 막힌다', async () => {
    const user = userEvent.setup()
    let release: () => void = () => {}
    const retry = vi.fn(
      (state: CheckState, id: string) =>
        new Promise<RetrySentenceResult>((resolve) => {
          const sentences = state.sentences.map((s) =>
            s.id === id ? { ...s, translateState: 'ok' as const, backTranslated: '다시 됨' } : s,
          )
          release = () => resolve({ state: { ...state, sentences } })
        }),
    )
    render(<Harness retry={retry} />)

    await user.click(within(rowOf('ff1')).getByRole('button', { name: '다시 시도' }))

    expect(retry).toHaveBeenCalledWith(expect.anything(), 'ff1')
    expect(within(rowOf('free1')).getByRole('button', { name: '고치기' })).toBeDisabled()
    expect(within(rowOf('free1')).getByRole('button', { name: '빼기' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('다시 번역 중')

    rowOf('free1').focus()
    await user.keyboard('{Enter}')
    expect(within(rowOf('free1')).queryByText('확인함', { exact: false })).toBeNull()
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent(
      '다시 번역 중에는 확인할 수 없습니다',
    )

    await act(async () => release())
    expect(within(rowOf('free1')).getByRole('button', { name: '고치기' })).toBeEnabled()
    expect(within(rowOf('ff1')).getByText('다시 됨')).toBeInTheDocument()
    expect(screen.getByRole('status')).not.toHaveTextContent('다시 번역 중')
  })

  it('retrySentence 오류가 있으면 apiErrorMessage 문구를 그 줄 아래에 보인다', async () => {
    const user = userEvent.setup()
    const retry: RetrySentenceFn = vi.fn(async (state: CheckState) => ({
      state,
      error: { kind: 'network' as const },
    }))
    render(<Harness retry={retry} />)

    await user.click(within(rowOf('ff1')).getByRole('button', { name: '다시 시도' }))

    expect(await screen.findByText('인터넷 연결을 확인해 주세요')).toBeInTheDocument()
  })

  it('밖에서 넘긴 retranslate를 쓴다(busy면 편집 동작을 막는다)', () => {
    const shared: Retranslate = { busy: true, errors: { free1: 'timeout' }, run: vi.fn() }
    render(<Harness retranslate={shared} />)

    expect(within(rowOf('p1')).getByRole('button', { name: '고치기' })).toBeDisabled()
    expect(screen.getByText('60초 안에 응답이 없었습니다')).toBeInTheDocument()
  })
})

// 표 밖 [되돌리기] 버튼으로 free1을 되돌릴 수 있는 상위
function Restorable() {
  const [state, setState] = useState(fixtureState)
  return (
    <>
      <ConfirmTable state={state} onChange={setState} retrySentence={passRetry()} />
      <button
        type="button"
        onClick={() => setState(recheck(state, { kind: 'restore', id: 'free1' }).state)}
      >
        되돌리기
      </button>
    </>
  )
}

describe('ConfirmTable 리뷰 보강', () => {
  it('키보드 Enter로 [고치기]를 열면 편집기 글자 칸에 포커스가 간다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    within(rowOf('free1')).getByRole('button', { name: '고치기' }).focus()
    await user.keyboard('{Enter}')

    expect(screen.getByRole('textbox', { name: '문장' })).toHaveFocus()
  })

  it('편집 중 그 줄의 버튼에서 Esc → 편집기가 닫히고 줄로 포커스가 간다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    within(rowOf('free1')).getByRole('button', { name: '빼기' }).focus()
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('textbox', { name: '문장' })).toBeNull()
    expect(rowOf('free1')).toHaveFocus()
  })

  it('편집 중 줄 자체에서 Esc → 편집기가 닫힌다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    rowOf('free1').focus()
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('textbox', { name: '문장' })).toBeNull()
    expect(rowOf('free1')).toHaveFocus()
  })

  it('편집 중인 줄을 [빼기]하면 편집 상태가 풀린다(되돌려도 편집기가 다시 열리지 않는다)', async () => {
    const user = userEvent.setup()
    render(<Restorable />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    await user.click(within(rowOf('free1')).getByRole('button', { name: '빼기' }))
    expect(screen.queryByRole('textbox', { name: '문장' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '되돌리기' }))

    expect(rowIds()).toContain('free1')
    expect(screen.queryByRole('textbox', { name: '문장' })).toBeNull()
  })

  it('같은 거절 문구를 다시 낼 때 알림 요소를 새로 그려 다시 읽히게 한다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf('red1').focus()
    await user.keyboard('{Enter}')
    const live = document.querySelector('[aria-live="polite"]')
    const first = live?.firstElementChild
    await user.keyboard('{Enter}')

    expect(live?.firstElementChild).not.toBe(first)
    expect(live).toHaveTextContent('빨강 줄은 고치거나 빼야 확인할 수 있습니다')
  })

  it('이유 목록과 오류 문구를 줄의 aria-describedby로 잇는다', async () => {
    const user = userEvent.setup()
    const retry: RetrySentenceFn = vi.fn(async (state: CheckState) => ({
      state,
      error: { kind: 'network' as const },
    }))
    render(<Harness retry={retry} />)

    const reasons = screen.getByText('숫자가 다릅니다').closest('ul')
    expect(rowOf('red1').getAttribute('aria-describedby')).toBe(reasons?.id)
    expect(reasons?.id).not.toBe('')

    await user.click(within(rowOf('ff1')).getByRole('button', { name: '다시 시도' }))
    const error = await screen.findByText('인터넷 연결을 확인해 주세요')
    expect(rowOf('ff1').getAttribute('aria-describedby')).toBe(error.id)
    expect(rowOf('free1')).not.toHaveAttribute('aria-describedby')
  })

  it('근거 줄만 고친 free 문장은 다시 번역하지 않는다', async () => {
    const user = userEvent.setup()
    const retry = passRetry()
    render(<Harness retry={retry} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    await user.click(screen.getByRole('checkbox', { name: '2줄: 술 금지' }))
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalled()
    expect(retry).not.toHaveBeenCalled()
  })

  it('검수 문장의 글자를 고치면 free가 되어 다시 번역한다', async () => {
    const user = userEvent.setup()
    const retry = passRetry()
    render(<Harness retry={retry} />)

    await user.click(within(rowOf('p1')).getByRole('button', { name: '고치기' }))
    const box = screen.getByRole('textbox', { name: '문장' })
    await user.clear(box)
    await user.type(box, '술은 한 달 동안 마시지 마세요.')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(retry).toHaveBeenCalledWith(expect.anything(), 'p1')
  })

  it('[고치기] 저장 뒤 다시 번역하는 동안 다른 줄 [고치기]가 막히고 Enter가 거절된다', async () => {
    const user = userEvent.setup()
    let release: () => void = () => {}
    const retry = vi.fn(
      (state: CheckState) =>
        new Promise<RetrySentenceResult>((resolve) => {
          release = () => resolve({ state })
        }),
    )
    render(<Harness retry={retry} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    const box = screen.getByRole('textbox', { name: '문장' })
    await user.clear(box)
    await user.type(box, '5일 동안 샤워하지 마세요.')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(within(rowOf('p1')).getByRole('button', { name: '고치기' })).toBeDisabled()
    rowOf('p1').focus()
    await user.keyboard('{Enter}')
    expect(within(rowOf('p1')).queryByText('확인함', { exact: false })).toBeNull()
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent(
      '다시 번역 중에는 확인할 수 없습니다',
    )

    await act(async () => release())
    expect(within(rowOf('p1')).getByRole('button', { name: '고치기' })).toBeEnabled()
  })

  it('[고치기] 저장 뒤 다시 번역이 실패하면 오류 문구를 그 줄 아래에 보인다', async () => {
    const user = userEvent.setup()
    const retry: RetrySentenceFn = vi.fn(async (state: CheckState) => ({
      state,
      error: { kind: 'timeout' as const },
    }))
    render(<Harness retry={retry} />)

    await user.click(within(rowOf('free1')).getByRole('button', { name: '고치기' }))
    const box = screen.getByRole('textbox', { name: '문장' })
    await user.clear(box)
    await user.type(box, '5일 동안 샤워하지 마세요.')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(await screen.findByText('60초 안에 응답이 없었습니다')).toBeInTheDocument()
  })

  it('다시 번역 도중 표가 사라지면 끝난 뒤 onChange를 부르지 않는다', async () => {
    const user = userEvent.setup()
    let release: () => void = () => {}
    const retry = vi.fn(
      (state: CheckState) =>
        new Promise<RetrySentenceResult>((resolve) => {
          release = () => resolve({ state })
        }),
    )
    const onChange = vi.fn()
    const { unmount } = render(
      <ConfirmTable state={fixtureState()} onChange={onChange} retrySentence={retry} />,
    )

    await user.click(within(rowOf('ff1')).getByRole('button', { name: '다시 시도' }))
    unmount()
    await act(async () => release())

    expect(onChange).not.toHaveBeenCalled()
  })
})
