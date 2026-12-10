import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type CheckState, computeLock } from '../../check/index.ts'
import type { Medication, Sentence } from '../../domain/index.ts'
import type { LoadPhrasesResult } from '../../phrases/index.ts'
import type { RetrySentenceResult } from '../../pipeline/index.ts'
import { unlockedCheckState } from '../../test/checkStateFixture.ts'
import { PREFS_KEY } from '../usePrefs.ts'
import { ConfirmScreen } from './ConfirmScreen.tsx'
import { summarize } from './model.ts'
import type { RetrySentenceFn } from './useRetranslate.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

const MEMO = '3일 동안 샤워하지 마세요.\n술 금지'
const BUTTON = '인쇄 · QR 만들기'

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
    confirmed: true,
    ...overrides,
  }
}

function med(overrides: Partial<Medication> = {}): Medication {
  return {
    productName: '타이레놀',
    dose: 1,
    unitCode: 'TAB',
    frequency: 1,
    slots: [{ slot: 'morning' }],
    days: 5,
    irregular: false,
    confirmed: true,
    manualFields: [],
    source: 'text',
    ...overrides,
  }
}

/** 둘째 메모 줄 문장(확인함) */
function sentenceB(): Sentence {
  return sentence('b', {
    section: 'todo',
    ko: '술을 마시지 마세요.',
    evidence: { type: 'memo', lines: [1] },
  })
}

/** 문장 두 개가 모두 확인된 잠금 풀린 상태(약 없음). 첫 문장 a는 바꿔 넣을 수 있다 */
function confirmedState(first: Sentence = sentence('a')): CheckState {
  const base = unlockedCheckState()
  return { ...base, input: { ...base.input, memo: MEMO }, sentences: [first, sentenceB()] }
}

/** 약 한 행과 번역 실패 문장, 뺀 문장이 있는 상태(다시 번역 busy 공유 시험용) */
function busyFixture(): CheckState {
  const state = confirmedState()
  return {
    ...state,
    input: { ...state.input, meds: [med({ confirmed: false })] },
    sentences: [
      ...state.sentences,
      sentence('ff', {
        section: 'callIf',
        ko: '열이 나면 오세요.',
        translated: undefined,
        backTranslated: undefined,
        translateState: 'forwardFailed',
        confirmed: false,
      }),
    ],
    removed: [{ id: 'b' }],
  }
}

interface HarnessProps {
  readonly initial?: CheckState
  readonly phrases?: LoadPhrasesResult
  readonly retry?: RetrySentenceFn
  readonly onOutput?: () => void
  readonly sourceText?: string
}

// 상위(App)처럼 state를 들고 onChange로 바꾼다
function Harness({
  initial = confirmedState(),
  phrases,
  retry,
  onOutput,
  sourceText,
}: HarnessProps) {
  const [state, setState] = useState(initial)
  return (
    <>
      <ConfirmScreen
        state={state}
        onChange={setState}
        onOutput={onOutput ?? (() => {})}
        sourceText={sourceText}
        retrySentence={retry}
        phrases={phrases}
      />
      <span data-testid="ward-phone">{state.input.wardPhone}</span>
      <span data-testid="confirmed">{state.sentences.filter((item) => item.confirmed).length}</span>
    </>
  )
}

function outputButton(): HTMLElement {
  return screen.getByRole('button', { name: BUTTON })
}

/** 버튼 aria-describedby가 가리키는 남은 조건 영역 */
function lockArea(): HTMLElement {
  const id = outputButton().getAttribute('aria-describedby')
  const area = id === null ? null : document.getElementById(id)
  if (area === null) throw new Error('lock area not found')
  return area
}

const passRetry = (): RetrySentenceFn =>
  vi.fn(async (state: CheckState): Promise<RetrySentenceResult> => ({ state }))

describe('ConfirmScreen 요약과 제목', () => {
  it('제목 "번역 확인"에 들어오면 포커스를 둔다', () => {
    render(<Harness />)

    expect(screen.getByRole('heading', { level: 1, name: '번역 확인' })).toHaveFocus()
  })

  it('상단 요약이 summarize 결과와 같은 "확인 n/m · 빨강 k · 노랑 j"이다', () => {
    const base = confirmedState()
    const initial: CheckState = {
      ...base,
      sentences: [
        sentence('a'),
        sentence('r', {
          confirmed: false,
          status: 'red',
          reasons: [{ rule: 'R1', message: '숫자가 다릅니다' }],
        }),
        sentence('y', {
          confirmed: false,
          status: 'yellow',
          reasons: [{ rule: 'Y2', message: '확인이 필요합니다' }],
        }),
      ],
    }
    const { confirmed, total, red, yellow } = summarize(initial)
    render(<Harness initial={initial} />)

    expect(
      screen.getByText(`확인 ${confirmed}/${total} · 빨강 ${red} · 노랑 ${yellow}`),
    ).toHaveClass('confirm-screen__summary')
    expect(screen.getByText('확인 1/3 · 빨강 1 · 노랑 1')).toBeInTheDocument()
  })

  it('메모 칸·문장 표·약 표·뺀 문장 목록과 처방 원문을 함께 보인다', () => {
    render(<Harness initial={busyFixture()} sourceText="타이레놀 1정 아침 5일" />)

    expect(screen.getByRole('region', { name: '교육 메모' })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: '문장 확인 표' })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: '약 표 확인' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '뺀 문장 1개' })).toBeInTheDocument()
    expect(screen.getByText('타이레놀 1정 아침 5일')).toBeInTheDocument()
  })
})

describe('ConfirmScreen 출력 잠금', () => {
  it('한 줄만 확인 안 했으면 버튼이 막히고 옆에 "확인 안 한 줄 1개"를 보인다', () => {
    render(<Harness initial={confirmedState(sentence('a', { confirmed: false }))} />)

    expect(outputButton()).toBeDisabled()
    expect(within(lockArea()).getByText('확인 안 한 줄 1개')).toBeInTheDocument()
  })

  it('빨강 줄이 있으면 버튼이 막히고 옆에 "빨강 1개"를 보인다', () => {
    const red = sentence('a', {
      status: 'red',
      reasons: [{ rule: 'R1', message: '숫자가 다릅니다' }],
    })
    render(<Harness initial={confirmedState(red)} />)

    expect(outputButton()).toBeDisabled()
    expect(within(lockArea()).getByText('빨강 1개')).toBeInTheDocument()
  })

  it('병동 전화가 없으면 버튼이 막히고 옆에 "병동 전화 없음"을 보인다', () => {
    const base = confirmedState()
    render(<Harness initial={{ ...base, input: { ...base.input, wardPhone: '' } }} />)

    expect(outputButton()).toBeDisabled()
    expect(within(lockArea()).getByText('병동 전화 없음')).toBeInTheDocument()
  })

  it('문장 틀이 없으면(loadPhrases 결과 주입) 맨 위 경고와 버튼 옆에 데이터 오류 안내를 보인다', () => {
    const phrases: LoadPhrasesResult = {
      ok: false,
      errors: [{ lang: 'en', path: 'education.NO_ALCOHOL', message: '키 없음' }],
    }
    const line = '영어 문장 틀 없음: en:education.NO_ALCOHOL — 관리자에게 알려 주세요'
    render(<Harness phrases={phrases} />)

    expect(outputButton()).toBeDisabled()
    expect(within(lockArea()).getByText('문장 틀 없음')).toBeInTheDocument()
    expect(within(lockArea()).getByText(line)).toBeInTheDocument()
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText(line)).toBeInTheDocument()
    // 경고는 화면 맨 위(제목 앞)에 둔다
    const heading = screen.getByRole('heading', { level: 1 })
    expect(alert.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('데이터가 정상이면 데이터 오류 경고를 두지 않는다', () => {
    render(<Harness />)

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('모두 풀리면 버튼이 활성이고 남은 조건이 없으며 누르면 onOutput을 부른다', async () => {
    const onOutput = vi.fn()
    render(<Harness onOutput={onOutput} />)

    expect(computeLock(confirmedState()).outputLocked).toBe(false)
    expect(outputButton()).toBeEnabled()
    expect(outputButton()).not.toHaveAttribute('aria-describedby')

    await userEvent.click(outputButton())

    expect(onOutput).toHaveBeenCalledTimes(1)
  })

  it('확인을 마친 뒤 한 줄을 [고치기]로 저장하면 버튼이 다시 막힌다', async () => {
    render(<Harness retry={passRetry()} />)
    expect(outputButton()).toBeEnabled()

    const row = document.querySelector<HTMLElement>('tr[data-sentence-id="a"]')
    if (row === null) throw new Error('row a not found')
    await userEvent.click(within(row).getByRole('button', { name: '고치기' }))
    const ko = screen.getByRole('textbox', { name: '문장' })
    await userEvent.clear(ko)
    await userEvent.type(ko, '4일 동안 샤워하지 마세요.')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))

    expect(outputButton()).toBeDisabled()
    expect(within(lockArea()).getByText('확인 안 한 줄 1개')).toBeInTheDocument()
  })
})

describe('ConfirmScreen 병동 전화(P-10)', () => {
  it('맞는 번호로 고치면 state와 이 PC 기억을 바꾸고 줄 확인 상태는 그대로 둔다', async () => {
    render(<Harness />)
    const field = screen.getByRole('textbox', { name: '병동 전화' })
    expect(field).toHaveValue('02-000-0000')

    await userEvent.clear(field)
    await userEvent.type(field, '02-1234-5678')

    expect(screen.getByTestId('ward-phone')).toHaveTextContent('02-1234-5678')
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')).toMatchObject({
      wardPhone: '02-1234-5678',
    })
    expect(screen.getByTestId('confirmed')).toHaveTextContent('2')
    expect(outputButton()).toBeEnabled()
  })

  it('비우면 병동 전화 없음으로 잠근다', async () => {
    render(<Harness />)

    await userEvent.clear(screen.getByRole('textbox', { name: '병동 전화' }))

    expect(screen.getByTestId('ward-phone')).toBeEmptyDOMElement()
    expect(outputButton()).toBeDisabled()
    expect(within(lockArea()).getByText('병동 전화 없음')).toBeInTheDocument()
  })

  it('형식이 틀리면 칸 아래 오류를 보이고 출력에 쓰지 않도록 비운다(기억도 하지 않는다)', async () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ wardPhone: '02-000-0000' }))
    render(<Harness />)
    const field = screen.getByRole('textbox', { name: '병동 전화' })

    await userEvent.clear(field)
    await userEvent.type(field, '02-12')

    expect(field).toHaveValue('02-12')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription('병동 전화는 숫자와 -로 9~13자를 넣어 주세요')
    expect(screen.getByTestId('ward-phone')).toBeEmptyDOMElement()
    expect(outputButton()).toBeDisabled()
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')).toMatchObject({ wardPhone: '' })
  })

  it('형식이 틀리면 버튼 옆 남은 조건도 "없음" 대신 형식 오류 문구다', async () => {
    render(<Harness />)
    const field = screen.getByRole('textbox', { name: '병동 전화' })

    await userEvent.clear(field)
    await userEvent.type(field, '02-12')

    const area = within(lockArea())
    expect(area.getByText('병동 전화는 숫자와 -로 9~13자를 넣어 주세요')).toBeInTheDocument()
    expect(area.queryByText('병동 전화 없음')).toBeNull()
  })
})

describe('ConfirmScreen 다시 번역 busy 공유(P-5)', () => {
  it('문장 표 [다시 시도]가 도는 동안 약 표·메모 칸·뺀 문장·병동 전화·출력을 막고 상태 영역은 하나다', async () => {
    let resolve: (result: RetrySentenceResult) => void = () => {}
    const retry: RetrySentenceFn = vi.fn(
      () =>
        new Promise<RetrySentenceResult>((done) => {
          resolve = done
        }),
    )
    const initial = busyFixture()
    render(<Harness initial={initial} retry={retry} />)
    await userEvent.click(screen.getByRole('button', { name: '뺀 문장 1개' }))
    await userEvent.type(screen.getByRole('textbox', { name: '메모 1줄' }), '!')

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))

    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('다시 번역 중')
    const medTable = screen.getByRole('table', { name: '약 표 확인' })
    expect(within(medTable).getByRole('button', { name: '고치기' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '메모 저장' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '되돌리기' })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: '병동 전화' })).toBeDisabled()
    expect(outputButton()).toBeDisabled()

    await act(async () => resolve({ state: initial }))

    expect(screen.getByRole('status')).not.toHaveTextContent('다시 번역 중')
    expect(within(medTable).getByRole('button', { name: '고치기' })).toBeEnabled()
    expect(screen.getByRole('textbox', { name: '병동 전화' })).toBeEnabled()
  })

  it('약 표 [고치기] 저장으로 도는 다시 번역도 문장 표·병동 전화·출력을 막는다', async () => {
    let resolve: () => void = () => {}
    const retry: RetrySentenceFn = vi.fn(
      (state: CheckState) =>
        new Promise<RetrySentenceResult>((done) => {
          resolve = () => done({ state })
        }),
    )
    const base = confirmedState()
    const initial: CheckState = {
      ...base,
      input: {
        ...base.input,
        meds: [
          med({
            productName: '소화제',
            dose: undefined,
            unitCode: undefined,
            frequency: undefined,
            slots: [],
            days: undefined,
            irregular: true,
            freeText: '필요할 때 1포 드세요.',
          }),
        ],
      },
      sentences: [
        ...base.sentences,
        sentence('f0', {
          section: 'myMeds',
          ko: '필요할 때 1포 드세요.',
          evidence: { type: 'prescription', medIndex: 0 },
        }),
      ],
    }
    render(<Harness initial={initial} retry={retry} />)
    const medTable = screen.getByRole('table', { name: '약 표 확인' })

    await userEvent.click(within(medTable).getByRole('button', { name: '고치기' }))
    await userEvent.type(screen.getByRole('textbox', { name: '용법 문장' }), '!')
    await userEvent.click(screen.getByRole('button', { name: '저장' }))

    expect(retry).toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('다시 번역 중')
    const sentenceTable = screen.getByRole('table', { name: '문장 확인 표' })
    for (const button of within(sentenceTable).getAllByRole('button', { name: '고치기' })) {
      expect(button).toBeDisabled()
    }
    expect(screen.getByRole('textbox', { name: '병동 전화' })).toBeDisabled()
    expect(outputButton()).toBeDisabled()

    await act(async () => resolve())

    expect(screen.getByRole('textbox', { name: '병동 전화' })).toBeEnabled()
  })
})
