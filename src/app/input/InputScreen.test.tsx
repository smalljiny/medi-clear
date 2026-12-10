import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useReducer } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BookletInput } from '../../domain/index.ts'
import { type AppState, appReducer, createInitialState, type Prefs } from '../state.ts'
import { PREFS_KEY } from '../usePrefs.ts'
import { InputScreen } from './InputScreen.tsx'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const KRCORE_DIR = join(import.meta.dirname, '../../../fixtures/krcore')

// 실제 리듀서로 상태를 돌려 InputScreen을 부모(App)처럼 감싼다
// App처럼 onBuild가 처리 시작을 알린다. 받은 입력은 onBuilt로 넘긴다
function Harness({
  initial,
  onBuilt = () => {},
}: {
  initial: AppState
  onBuilt?: (input: BookletInput) => void
}) {
  const [state, dispatch] = useReducer(appReducer, initial)
  const onBuild = (input: BookletInput) => {
    onBuilt(input)
    dispatch({ type: 'startProcessing' })
  }
  return (
    <>
      <InputScreen state={state} dispatch={dispatch} onBuild={onBuild} />
      <output data-testid="view">{state.view}</output>
      <output data-testid="dismissed">{state.dismissedCodes.join(',')}</output>
    </>
  )
}

function renderScreen(prefs: Prefs = { lang: 'en' }, onBuilt?: (input: BookletInput) => void) {
  render(<Harness initial={createInitialState(prefs, '2026-12-10')} onBuilt={onBuilt} />)
}

function buildButton() {
  return screen.getByRole('button', { name: '책자 만들기' })
}

function memo() {
  return screen.getByRole('textbox', { name: '교육 메모' })
}

function storedPrefs(): unknown {
  return JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null')
}

describe('InputScreen', () => {
  it('"교육 메모 입력" 제목을 보인다', () => {
    renderScreen()

    expect(screen.getByRole('heading', { level: 1, name: '교육 메모 입력' })).toBeInTheDocument()
  })

  it('메모가 비면 [책자 만들기]가 잠기고 이유를 버튼 설명으로 잇는다', () => {
    renderScreen()

    expect(buildButton()).toBeDisabled()
    expect(screen.getByText('교육 메모를 입력해 주세요')).toBeInTheDocument()
    expect(buildButton()).toHaveAccessibleDescription(
      expect.stringContaining('교육 메모를 입력해 주세요'),
    )
  })

  it('메모만 넣고 병동 전화가 비면 버튼은 열리고 경고를 보인다', async () => {
    renderScreen()

    await userEvent.type(memo(), '술을 드시지 마세요')

    expect(buildButton()).toBeEnabled()
    expect(screen.queryByText('교육 메모를 입력해 주세요')).not.toBeInTheDocument()
    expect(screen.getByText('병동 전화가 없으면 인쇄·QR이 잠깁니다')).toBeInTheDocument()
  })

  it('이유·경고 영역은 잠김 여부와 상관없이 aria-live="polite"로 늘 있다', async () => {
    renderScreen({ lang: 'en', wardPhone: '02-123-4567' })
    const region = document.querySelector('.input-screen__status')
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toHaveTextContent('교육 메모를 입력해 주세요')

    await userEvent.type(memo(), '메모')

    expect(document.querySelector('.input-screen__status')).toBe(region)
    expect(region).toBeEmptyDOMElement()
    expect(buildButton()).not.toHaveAttribute('aria-describedby')
  })

  it('병동 전화가 있으면 경고가 없다', async () => {
    renderScreen({ lang: 'en', wardPhone: '02-123-4567' })

    await userEvent.type(memo(), '메모')

    expect(buildButton()).toBeEnabled()
    expect(screen.queryByText('병동 전화가 없으면 인쇄·QR이 잠깁니다')).not.toBeInTheDocument()
  })

  it('언어를 고르지 않으면 잠기고, 고르면 열린다', async () => {
    renderScreen({})
    await userEvent.type(memo(), '메모')

    expect(buildButton()).toBeDisabled()
    expect(screen.getByText('안내책자 언어를 골라 주세요')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: '베트남어 (vi)' }))

    expect(buildButton()).toBeEnabled()
  })

  it('다음 진료 시간만 넣으면 잠기고 날짜 칸에 오류를 붙인다', async () => {
    renderScreen()
    await userEvent.type(memo(), '메모')

    fireEvent.change(screen.getByLabelText('다음 진료 시간'), { target: { value: '10:30' } })

    const reason = '다음 진료 날짜를 넣거나 시간·과를 지워 주세요'
    expect(buildButton()).toBeDisabled()
    expect(buildButton()).toHaveAccessibleDescription(expect.stringContaining(reason))
    const dateInput = screen.getByLabelText('다음 진료 날짜')
    expect(dateInput).toHaveAttribute('aria-invalid', 'true')
    expect(dateInput).toHaveAccessibleDescription(reason)
  })

  it('병동 전화·언어를 바꾸면 이 PC에 기억한다', async () => {
    renderScreen({})

    await userEvent.type(screen.getByLabelText('병동 전화'), '02-1')
    await userEvent.click(screen.getByRole('radio', { name: '태국어 (th)' }))

    expect(storedPrefs()).toEqual({ wardPhone: '02-1', lang: 'th' })
  })

  it('다른 칸을 바꾸면 기억한 값을 건드리지 않는다', async () => {
    renderScreen({})

    await userEvent.type(screen.getByLabelText('알레르기'), '땅콩')

    expect(storedPrefs()).toBeNull()
    expect(screen.getByLabelText('알레르기')).toHaveValue('땅콩')
  })

  it('메모 키워드로 교육 코드를 추천해 체크하고, 해제하면 해제 기록을 남긴다', async () => {
    renderScreen()

    await userEvent.type(memo(), '술 금지')
    const alcohol = await screen.findByRole('checkbox', { checked: true })
    expect(alcohol).toHaveAccessibleDescription('추천')

    await userEvent.click(alcohol)

    expect(alcohol).not.toBeChecked()
    expect(screen.getByTestId('dismissed')).toHaveTextContent('NO_ALCOHOL')
  })

  it('KR Core 처방 파일을 읽으면 약 표 미리보기를 보인다', async () => {
    renderScreen()
    const content = readFileSync(join(KRCORE_DIR, 'single-codeable.json'), 'utf8')

    await userEvent.upload(
      screen.getByLabelText('KR Core 처방 파일(JSON)'),
      new File([content], 'rx.json', { type: 'application/json' }),
    )

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument())
  })

  it('처방을 읽는 동안 [책자 만들기]를 잠그고 이유를 보이며, 끝나면 연다', async () => {
    renderScreen()
    await userEvent.type(memo(), '메모')
    expect(buildButton()).toBeEnabled()
    const content = readFileSync(join(KRCORE_DIR, 'single-codeable.json'), 'utf8')
    let finish: (text: string) => void = () => undefined
    const file = new File([content], 'rx.json', { type: 'application/json' })
    Object.defineProperty(file, 'text', {
      value: () =>
        new Promise<string>((r) => {
          finish = r
        }),
    })

    await userEvent.upload(screen.getByLabelText('KR Core 처방 파일(JSON)'), file)

    expect(buildButton()).toBeDisabled()
    const reasons = document.getElementById(buildButton().getAttribute('aria-describedby') ?? '')
    expect(reasons).toHaveTextContent('처방을 읽는 중…')
    await act(async () => finish(content))
    await waitFor(() => expect(buildButton()).toBeEnabled())
  })

  it('[책자 만들기]를 누르면 검증한 BookletInput으로 onBuild를 부른다', async () => {
    const onBuilt = vi.fn()
    renderScreen({ lang: 'en' }, onBuilt)
    await userEvent.type(memo(), '메모')

    await userEvent.click(buildButton())

    expect(onBuilt).toHaveBeenCalledTimes(1)
    expect(onBuilt).toHaveBeenCalledWith(
      expect.objectContaining({ memo: '메모', lang: 'en', dischargeDate: '2026-12-10' }),
    )
    expect(screen.getByTestId('view')).toHaveTextContent('processing')
  })

  it('처리 실패로 돌아오면 오류 문구와 함께 [다시 시도]에 포커스가 간다', () => {
    const initial = createInitialState({ lang: 'en' }, '2026-12-10')
    render(
      <Harness
        initial={{ ...initial, draft: { ...initial.draft, memo: '메모' }, error: 'timeout' }}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('60초 안에 응답이 없었습니다')
    expect(screen.getByRole('button', { name: '다시 시도' })).toHaveFocus()
  })
})
