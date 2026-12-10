import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CheckState, recheck } from '../../check/index.ts'
import type { Medication, Sentence } from '../../domain/index.ts'
import type { RetrySentenceResult } from '../../pipeline/index.ts'
import { unlockedCheckState } from '../../test/checkStateFixture.ts'
import { MedTable } from './MedTable.tsx'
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

const SOURCE = '타이레놀 1정 하루 3번 5일\n소화제 필요할 때 1포'

function med(overrides: Partial<Medication> = {}): Medication {
  return {
    productName: '타이레놀',
    dose: 1,
    unitCode: 'TAB',
    frequency: 3,
    slots: [{ slot: 'morning', mealCode: 'AFTER_MEAL' }, { slot: 'noon' }, { slot: 'evening' }],
    days: 5,
    irregular: false,
    confirmed: false,
    manualFields: [],
    source: 'krcore',
    ...overrides,
  }
}

function sentence(id: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id,
    section: 'myMeds',
    ko: '타이레놀을 1정씩 하루 3번 드세요.',
    evidence: { type: 'prescription', medIndex: 0 },
    kind: 'dose',
    code: 'dose',
    aiTranslated: false,
    status: 'phrase',
    reasons: [],
    translateState: 'notNeeded',
    confirmed: true,
    ...overrides,
  }
}

// 행 0: 정기 약(복용 문장 d0), 행 1: 자유 용법 약(free 문장 f1), 행 2: 빨강(R4) 행
function fixtureState(confirmed = false): CheckState {
  const base = unlockedCheckState()
  return {
    ...base,
    input: {
      ...base.input,
      memo: '술 금지',
      meds: [
        med({ confirmed }),
        med({
          productName: '소화제',
          dose: undefined,
          unitCode: undefined,
          frequency: undefined,
          slots: [],
          days: undefined,
          irregular: true,
          freeText: '필요할 때 1포 드세요.',
          confirmed,
        }),
        med({ productName: '항생제', source: 'pdf', confirmed }),
      ],
    },
    sentences: [
      sentence('d0'),
      sentence('f1', {
        kind: 'free',
        code: undefined,
        ko: '필요할 때 1포 드세요.',
        evidence: { type: 'prescription', medIndex: 1 },
        translated: 'Take 1 packet when needed.',
        backTranslated: '필요할 때 1포 드세요.',
        aiTranslated: true,
        status: 'pass',
        translateState: 'ok',
      }),
      sentence('m0', {
        kind: 'free',
        code: undefined,
        ko: '술을 마시지 마세요.',
        evidence: { type: 'memo', lines: [0] },
        translated: 'No alcohol.',
        backTranslated: '술 마시지 마세요.',
        status: 'pass',
        translateState: 'ok',
      }),
    ],
    results: [
      {
        target: { kind: 'med', index: 2 },
        status: 'red',
        reasons: [{ rule: 'R4', message: '원문에 없는 숫자입니다' }],
      },
    ],
  }
}

type Props = {
  retry?: RetrySentenceFn
  retranslate?: Retranslate
  initial?: CheckState
  sourceText?: string
  onState?: (state: CheckState) => void
}

// 상위(확인 화면)처럼 state를 들고 onChange로 바꾼다
function Harness({
  retry,
  retranslate,
  initial = fixtureState(),
  sourceText = SOURCE,
  onState,
}: Props) {
  const [state, setState] = useState(initial)
  return (
    <>
      <button type="button">앞 버튼</button>
      <MedTable
        state={state}
        onChange={(next) => {
          onState?.(next)
          setState(next)
        }}
        sourceText={sourceText}
        retrySentence={retry}
        retranslate={retranslate}
      />
    </>
  )
}

function rowOf(index: number): HTMLElement {
  const row = document.querySelector<HTMLElement>(`tr[data-med-index="${index}"]`)
  if (row === null) throw new Error(`row ${index} not found`)
  return row
}

function tabStops(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('tr[data-med-index][tabindex="0"]'))
}

const passRetry = (): RetrySentenceFn =>
  vi.fn(async (state: CheckState): Promise<RetrySentenceResult> => ({ state }))

function lastState(onState: ReturnType<typeof vi.fn>): CheckState {
  const state = onState.mock.calls.at(-1)?.[0]
  if (state === undefined) throw new Error('onChange not called')
  return state
}

describe('MedTable 표시', () => {
  it('처방 원문(sourceText)을 약 표 옆에 보인다', () => {
    render(<Harness />)

    const source = screen.getByRole('region', { name: '처방 원문' })
    expect(source).toHaveTextContent('타이레놀 1정 하루 3번 5일')
    expect(source).toHaveTextContent('소화제 필요할 때 1포')
    expect(screen.getByRole('table', { name: '약 표 확인' })).toBeInTheDocument()
  })

  it('처방 원문이 비었으면 없다는 안내를 보인다', () => {
    render(<Harness sourceText="  " />)

    expect(screen.getByRole('region', { name: '처방 원문' })).toHaveTextContent(
      '처방 원문이 없습니다',
    )
  })

  it('행마다 약 정보와 상태 배지를 보인다(빨강 행은 이유도)', () => {
    render(<Harness />)

    expect(within(rowOf(0)).getByText('타이레놀')).toBeInTheDocument()
    expect(within(rowOf(0)).getByText('1정')).toBeInTheDocument()
    expect(within(rowOf(1)).getByText('필요할 때 1포 드세요.')).toBeInTheDocument()
    expect(within(rowOf(2)).getByText('빨강')).toBeInTheDocument()
    expect(screen.getByText('원문에 없는 숫자입니다')).toBeInTheDocument()
  })

  it('약이 없으면 빈 안내를 보인다', () => {
    render(<Harness initial={unlockedCheckState()} />)

    expect(screen.getByText('처방 약이 없습니다')).toBeInTheDocument()
  })
})

describe('MedTable 키보드', () => {
  it('Tab으로 들어가면 첫 행, ↓·↑로 이동하고 tabIndex=0인 행은 늘 하나다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    screen.getByRole('button', { name: '앞 버튼' }).focus()
    await user.tab()
    expect(rowOf(0)).toHaveFocus()
    expect(tabStops()).toEqual([rowOf(0)])

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(rowOf(2)).toHaveFocus()
    expect(tabStops()).toEqual([rowOf(2)])

    await user.keyboard('{ArrowUp}')
    expect(rowOf(1)).toHaveFocus()
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(rowOf(0)).toHaveFocus()
  })

  it('행에서 Enter → 그 행 ✓, 포커스가 다음 행으로 간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf(0).focus()
    await user.keyboard('{Enter}')

    expect(within(rowOf(0)).getByText('확인함', { exact: false })).toBeInTheDocument()
    expect(rowOf(1)).toHaveFocus()
  })

  it('빨강 행에서 Enter → 확인되지 않고 거절 이유가 aria-live 영역에 나온다(P-7)', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf(2).focus()
    await user.keyboard('{Enter}')

    expect(within(rowOf(2)).queryByText('확인함', { exact: false })).toBeNull()
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent(
      '빨강 줄은 고치거나 빼야 확인할 수 있습니다',
    )
  })

  it('행 안 버튼에서 누른 Enter는 행 확인으로 처리하지 않는다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    rowOf(0).focus()
    await user.tab()
    expect(within(rowOf(0)).getByRole('button', { name: '고치기' })).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(within(rowOf(0)).queryByText('확인함', { exact: false })).toBeNull()
    expect(screen.getByRole('textbox', { name: '약 이름' })).toHaveFocus()
  })
})

describe('MedTable 고치기', () => {
  it('1회량을 고쳐 저장하면 그 행과 그 행 근거 문장이 확인 전이고 다른 문장은 그대로다', async () => {
    const user = userEvent.setup()
    const onState = vi.fn()
    const retry = passRetry()
    render(<Harness initial={fixtureState(true)} onState={onState} retry={retry} />)
    expect(within(rowOf(0)).getByText('확인함', { exact: false })).toBeInTheDocument()

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    const dose = screen.getByRole('textbox', { name: '1회 양' })
    await user.clear(dose)
    await user.type(dose, '2')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(expect.anything(), {
      kind: 'med',
      index: 0,
      fields: { dose: 2 },
    })
    const next = lastState(onState)
    expect(next.input.meds[0]?.dose).toBe(2)
    expect(next.input.meds[0]?.confirmed).toBe(false)
    expect(next.input.meds[1]?.confirmed).toBe(true)
    const confirmedOf = (id: string) => next.sentences.find((s) => s.id === id)?.confirmed
    expect(confirmedOf('d0')).toBe(false)
    expect(confirmedOf('f1')).toBe(true)
    expect(confirmedOf('m0')).toBe(true)
    expect(within(rowOf(0)).queryByText('확인함', { exact: false })).toBeNull()
    expect(within(rowOf(0)).getByText('2정')).toBeInTheDocument()
    // 복용 문장(dose)은 다시 번역하지 않는다
    expect(retry).not.toHaveBeenCalled()
    expect(rowOf(0)).toHaveFocus()
  })

  it('용법 문장을 고치면 P-6 조건의 문장 id로 retrySentence가 불린다', async () => {
    const user = userEvent.setup()
    const retry = passRetry()
    render(<Harness retry={retry} />)

    await user.click(within(rowOf(1)).getByRole('button', { name: '고치기' }))
    const freeText = screen.getByRole('textbox', { name: '용법 문장' })
    await user.clear(freeText)
    await user.type(freeText, '아플 때 1포 드세요.')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(expect.anything(), {
      kind: 'med',
      index: 1,
      fields: { freeText: '아플 때 1포 드세요.' },
    })
    expect(retry).toHaveBeenCalledTimes(1)
    const [passed, id] = vi.mocked(retry).mock.calls[0] ?? []
    expect(id).toBe('f1')
    // recheck 결과 state(번역이 지워진 상태)로 다시 번역한다
    expect(passed?.sentences.find((s) => s.id === 'f1')?.translateState).toBe('forwardFailed')
  })

  it('단위·시간 칸·식사·횟수·일수·제품명을 고쳐 저장한다', async () => {
    const user = userEvent.setup()
    render(<Harness retry={passRetry()} />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    const product = screen.getByRole('textbox', { name: '약 이름' })
    await user.clear(product)
    await user.type(product, '타이레놀정')
    await user.selectOptions(screen.getByRole('combobox', { name: '단위' }), '캡슐')
    await user.click(screen.getByRole('checkbox', { name: '점심' }))
    await user.click(screen.getByRole('checkbox', { name: '자기 전' }))
    await user.selectOptions(screen.getByRole('combobox', { name: '자기 전 식사' }), '공복')
    await user.selectOptions(screen.getByRole('combobox', { name: '아침 식사' }), '선택 안 함')
    const frequency = screen.getByRole('textbox', { name: '하루 횟수' })
    await user.clear(frequency)
    await user.type(frequency, '3')
    const days = screen.getByRole('textbox', { name: '일수' })
    await user.clear(days)
    await user.type(days, '7')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(expect.anything(), {
      kind: 'med',
      index: 0,
      fields: {
        productName: '타이레놀정',
        unitCode: 'CAP',
        slots: [
          { slot: 'morning' },
          { slot: 'evening' },
          { slot: 'bedtime', mealCode: 'EMPTY_STOMACH' },
        ],
        days: 7,
      },
    })
  })

  it('시간 칸을 끄면 그 칸의 식사 선택이 막힌다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    expect(screen.getByRole('combobox', { name: '자기 전 식사' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: '아침' }))
    expect(screen.getByRole('combobox', { name: '아침 식사' })).toBeDisabled()
  })

  it('바꾼 것 없이 저장하면 recheck하지 않고 편집기만 닫는다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox', { name: '약 이름' })).toBeNull()
  })

  it('잘못된 수·빈 약 이름이면 오류를 보이고 저장을 막는다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    const save = screen.getByRole('button', { name: '저장' })
    await user.clear(screen.getByRole('textbox', { name: '1회 양' }))
    await user.type(screen.getByRole('textbox', { name: '1회 양' }), 'abc')
    expect(screen.getByText('1회 양은(는) 0보다 큰 수로 넣어 주세요')).toBeInTheDocument()
    expect(save).toBeDisabled()

    await user.clear(screen.getByRole('textbox', { name: '1회 양' }))
    await user.clear(screen.getByRole('textbox', { name: '하루 횟수' }))
    await user.type(screen.getByRole('textbox', { name: '하루 횟수' }), '1.5')
    expect(screen.getByText('하루 횟수은(는) 1 이상 정수로 넣어 주세요')).toBeInTheDocument()

    await user.clear(screen.getByRole('textbox', { name: '하루 횟수' }))
    await user.clear(screen.getByRole('textbox', { name: '약 이름' }))
    expect(screen.getByText('약 이름을 넣어 주세요')).toBeInTheDocument()
    expect(save).toBeDisabled()
  })

  it('정기 약에는 용법 문장 칸이 없고, 자유 용법 약에만 있다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    expect(screen.queryByRole('textbox', { name: '용법 문장' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '취소' }))

    await user.click(within(rowOf(1)).getByRole('button', { name: '고치기' }))
    expect(screen.getByRole('textbox', { name: '용법 문장' })).toBeInTheDocument()
  })

  it('정기 약은 freeText가 있어도 fields에 freeText를 넣지 않는다', async () => {
    const user = userEvent.setup()
    const base = fixtureState()
    const meds = base.input.meds.map((m, i) => (i === 0 ? { ...m, freeText: '옛 용법' } : m))
    render(<Harness initial={{ ...base, input: { ...base.input, meds } }} />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    await user.clear(screen.getByRole('textbox', { name: '일수' }))
    await user.type(screen.getByRole('textbox', { name: '일수' }), '9')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(expect.anything(), {
      kind: 'med',
      index: 0,
      fields: { days: 9 },
    })
  })

  it.each(['0x10', '1e1', '+2', '.5.'])(
    '10진 소수가 아닌 1회 양 %s는 오류로 막는다',
    async (raw) => {
      const user = userEvent.setup()
      render(<Harness />)

      await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
      await user.clear(screen.getByRole('textbox', { name: '1회 양' }))
      await user.type(screen.getByRole('textbox', { name: '1회 양' }), raw)

      expect(screen.getByText('1회 양은(는) 0보다 큰 수로 넣어 주세요')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
    },
  )

  it.each(['1e1', '0x2'])('10진 정수가 아닌 일수 %s는 오류로 막는다', async (raw) => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    await user.clear(screen.getByRole('textbox', { name: '일수' }))
    await user.type(screen.getByRole('textbox', { name: '일수' }), raw)

    expect(screen.getByText('일수은(는) 1 이상 정수로 넣어 주세요')).toBeInTheDocument()
  })

  it('0.5 같은 10진 소수 1회 양은 받는다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    await user.clear(screen.getByRole('textbox', { name: '1회 양' }))
    await user.type(screen.getByRole('textbox', { name: '1회 양' }), '0.5')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).toHaveBeenCalledWith(expect.anything(), {
      kind: 'med',
      index: 0,
      fields: { dose: 0.5 },
    })
  })

  it('비운 수 칸은 고치지 않은 것으로 본다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    await user.clear(screen.getByRole('textbox', { name: '1회 양' }))
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(vi.mocked(recheck)).not.toHaveBeenCalled()
  })

  it('Esc·[취소]는 편집을 버리고 행으로 포커스를 돌린다', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(within(rowOf(0)).getByRole('button', { name: '고치기' }))
    await user.type(screen.getByRole('textbox', { name: '약 이름' }), '정')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('textbox', { name: '약 이름' })).toBeNull()
    expect(within(rowOf(0)).getByText('타이레놀')).toBeInTheDocument()
    expect(rowOf(0)).toHaveFocus()

    await user.click(within(rowOf(1)).getByRole('button', { name: '고치기' }))
    await user.click(screen.getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('textbox', { name: '약 이름' })).toBeNull()
    expect(rowOf(1)).toHaveFocus()
    expect(vi.mocked(recheck)).not.toHaveBeenCalled()
  })
})

describe('MedTable 다시 번역 중(P-5)', () => {
  it('다시 번역 중에는 [고치기]가 disabled이고 Enter 확인이 막히며, 끝나면 결과 state로 바뀐다', async () => {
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
    const onState = vi.fn()
    render(<Harness retry={retry} onState={onState} />)

    await user.click(within(rowOf(1)).getByRole('button', { name: '고치기' }))
    await user.type(screen.getByRole('textbox', { name: '용법 문장' }), '!')
    await user.click(screen.getByRole('button', { name: '저장' }))

    expect(within(rowOf(0)).getByRole('button', { name: '고치기' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('다시 번역 중')
    rowOf(0).focus()
    await user.keyboard('{Enter}')
    expect(within(rowOf(0)).queryByText('확인함', { exact: false })).toBeNull()
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent(
      '다시 번역 중에는 확인할 수 없습니다',
    )

    await act(async () => release())
    expect(within(rowOf(0)).getByRole('button', { name: '고치기' })).toBeEnabled()
    expect(lastState(onState).sentences.find((s) => s.id === 'f1')?.backTranslated).toBe('다시 됨')
  })

  it('밖에서 넘긴 retranslate를 쓴다(busy면 [고치기]를 막는다)', () => {
    const shared: Retranslate = { busy: true, errors: {}, run: vi.fn() }
    render(<Harness retranslate={shared} />)

    expect(within(rowOf(0)).getByRole('button', { name: '고치기' })).toBeDisabled()
  })

  it('다시 번역 오류가 있으면 그 행 근거 문장의 오류 문구를 행 아래에 보인다', () => {
    const shared: Retranslate = { busy: false, errors: { f1: 'timeout' }, run: vi.fn() }
    render(<Harness retranslate={shared} />)

    expect(screen.getByText('60초 안에 응답이 없었습니다')).toBeInTheDocument()
  })
})
