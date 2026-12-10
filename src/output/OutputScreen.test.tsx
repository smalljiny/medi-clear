// 의료진 출력 화면 C(OutputScreen) 테스트: 확인을 마친 예시 상태로 잠김·풀림, 장 넘김, QR 패널, 인쇄를 본다
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmAll } from '../../fixtures/booklet/confirmAll.ts'
import { loadClean } from '../../fixtures/examples/checkFixtures.ts'
import { toPayload } from '../booklet/payload.ts'
import { encodeQr } from '../booklet/qr.ts'
import { buildView } from '../booklet/view.ts'
import type { BookletView } from '../booklet/viewTypes.ts'
import type { CheckState } from '../check/index.ts'
import { loadPhrases } from '../phrases/load.ts'
import { OutputScreen } from './OutputScreen.tsx'

// encodeQr는 기본으로 실제 구현을 쓰고, 실패 경우만 테스트마다 바꾼다
vi.mock('../booklet/qr.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../booklet/qr.ts')>()
  return { ...actual, encodeQr: vi.fn(actual.encodeQr) }
})

// buildView도 기본은 실제 구현이고, 뷰를 못 만드는 경우만 바꾼다
vi.mock('../booklet/view.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../booklet/view.ts')>()
  return { ...actual, buildView: vi.fn(actual.buildView) }
})

const actualQr = await vi.importActual<typeof import('../booklet/qr.ts')>('../booklet/qr.ts')
const actualView = await vi.importActual<typeof import('../booklet/view.ts')>('../booklet/view.ts')

const CONFIRMED: CheckState = confirmAll(loadClean('ex01'))

function viewOf(state: CheckState): BookletView {
  const phrases = loadPhrases()
  if (!phrases.ok) throw new Error('번들 문장 데이터가 깨졌다')
  const result = buildView(toPayload(state), phrases.data)
  if (!result.ok) throw new Error(`missing: ${result.missing.join(', ')}`)
  return result.view
}

const VIEW = viewOf(CONFIRMED)
const TOTAL = VIEW.chapters.length

beforeEach(() => {
  vi.mocked(encodeQr).mockClear()
  vi.mocked(encodeQr).mockImplementation(actualQr.encodeQr)
  vi.mocked(buildView).mockImplementation(actualView.buildView)
})

// 전역 자동 정리(globals)를 켜지 않았으므로 렌더 결과를 테스트마다 지운다
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(document, 'fonts')
})

/** QR 패널이 결과(성공·실패)를 받을 때까지 기다린다 */
async function waitQrSettled(): Promise<HTMLElement> {
  const panel = screen.getByRole('complementary', { name: 'QR' })
  await waitFor(() => expect(panel).not.toHaveAttribute('data-qr-status', 'pending'))
  return panel
}

async function renderUnlocked(state: CheckState = CONFIRMED, onBack = vi.fn()) {
  const utils = render(<OutputScreen state={state} onBack={onBack} />)
  const panel = await waitQrSettled()
  return { ...utils, panel, onBack }
}

/** 잠김 화면을 그린다. 잠김이면 QR을 만들지 않는다 */
function renderLocked(state: CheckState, onBack = vi.fn()) {
  const utils = render(<OutputScreen state={state} onBack={onBack} />)
  expect(vi.mocked(encodeQr)).not.toHaveBeenCalled()
  return utils
}

/** 남은 조건 목록의 항목 문구 */
function lockedItems(): (string | null)[] {
  const list = screen.getByRole('list', { name: '남은 조건' })
  return within(list)
    .getAllByRole('listitem')
    .map((li) => li.textContent)
}

/** 표지 QR 자리가 비어 있다(빈 자리 요소만 있고 QR 이미지는 없다) */
function expectQrSlotEmpty(container: HTMLElement): void {
  expect(container.querySelector('.booklet [data-qr-placeholder]')).not.toBeNull()
  expect(container.querySelector('img[data-qr-image]')).toBeNull()
}

type QrResolver = (value: Awaited<ReturnType<typeof encodeQr>>) => void

/** encodeQr를 직접 풀 때까지 기다리게 하고, 호출마다 resolver를 순서대로 모은다 */
function deferQr(): QrResolver[] {
  const resolvers: QrResolver[] = []
  vi.mocked(encodeQr).mockImplementation(
    () =>
      new Promise((r) => {
        resolvers.push(r)
      }),
  )
  return resolvers
}

/** document.fonts.ready를 직접 풀 때까지 기다리게 하고, window.print를 mock한다 */
function deferFonts() {
  let resolve: () => void = () => {}
  const ready = new Promise<void>((r) => {
    resolve = r
  })
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } })
  const print = vi.spyOn(window, 'print').mockImplementation(() => {})
  const release = () =>
    act(async () => {
      resolve()
      await ready
    })
  return { release, print }
}

function withSentence(state: CheckState, patch: Partial<CheckState['sentences'][number]>) {
  const [first, ...rest] = state.sentences
  if (first === undefined) throw new Error('문장이 없다')
  return { ...state, sentences: [{ ...first, ...patch }, ...rest] }
}

function currentChapterId(container: HTMLElement): string | null {
  const visible = container.querySelectorAll('[data-chapter]:not([data-screen-hidden])')
  expect(visible).toHaveLength(1)
  return visible[0]?.getAttribute('data-chapter') ?? null
}

describe('잠김·풀림 진입', () => {
  it('풀리면 미리보기·QR 패널·[인쇄]·[확인으로 돌아가기]를 보인다', async () => {
    const { container, panel } = await renderUnlocked()
    expect(container.querySelector('.booklet')).not.toBeNull()
    expect(panel).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '인쇄' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '확인으로 돌아가기' })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '남은 조건' })).toBeNull()
  })

  it('확인 안 한 문장·약 표 행이 있으면 "확인 안 한 줄 n개"로 잠긴다', () => {
    const base = withSentence(CONFIRMED, { confirmed: false })
    const state: CheckState = {
      ...base,
      input: {
        ...base.input,
        meds: base.input.meds.map((med, index) =>
          index === 0 ? { ...med, confirmed: false } : med,
        ),
      },
    }
    const { container } = renderLocked(state)
    expect(lockedItems()).toEqual(['확인 안 한 줄 2개'])
    expect(container.querySelector('.booklet')).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'QR' })).toBeNull()
    expect(screen.queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(screen.getByRole('button', { name: '확인으로 돌아가기' })).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('뺀 문장의 미확인은 세지 않는다', () => {
    const [first, second] = CONFIRMED.sentences
    if (first === undefined || second === undefined) throw new Error('문장이 부족하다')
    const state: CheckState = {
      ...CONFIRMED,
      sentences: CONFIRMED.sentences.map((s) =>
        s.id === first.id || s.id === second.id ? { ...s, confirmed: false } : s,
      ),
      removed: [...CONFIRMED.removed, { id: first.id }],
    }
    renderLocked(state)
    expect(screen.getByText('확인 안 한 줄 1개')).toBeInTheDocument()
  })

  it('빨강 사유가 있으면 "빨강 n개"로 잠긴다(대상 수)', () => {
    const red = { rule: 'R1' as const, message: '숫자 다름' }
    const base = withSentence(CONFIRMED, { reasons: [red, { rule: 'R4', message: '부정 뒤집힘' }] })
    // 문장 하나(자체 사유 두 개) + 약 표 1행(결과 사유) = 대상 2개
    const state: CheckState = {
      ...base,
      results: [
        ...base.results.filter((r) => !(r.target.kind === 'med' && r.target.index === 0)),
        { target: { kind: 'med', index: 0 }, status: 'red', reasons: [red] },
      ],
    }
    renderLocked(state)
    expect(lockedItems()).toEqual(['빨강 2개'])
  })

  it('병동 전화가 비면 "병동 전화 없음"으로 잠긴다', () => {
    const state: CheckState = { ...CONFIRMED, input: { ...CONFIRMED.input, wardPhone: '  ' } }
    renderLocked(state)
    expect(lockedItems()).toEqual(['병동 전화 없음'])
  })

  it('문장 틀이 없으면 "문장 틀 없음"으로 잠긴다', () => {
    const phraseIndex = CONFIRMED.sentences.findIndex((s) => s.kind === 'phrase')
    expect(phraseIndex).toBeGreaterThanOrEqual(0)
    const state: CheckState = {
      ...CONFIRMED,
      sentences: CONFIRMED.sentences.map((s, i) =>
        i === phraseIndex ? { ...s, code: 'NO_SUCH_CODE' } : s,
      ),
    }
    renderLocked(state)
    expect(lockedItems()).toEqual(['문장 틀 없음'])
  })

  it('조건이 여러 개면 잠금 순서대로 모두 보인다', () => {
    const base = withSentence(CONFIRMED, { confirmed: false })
    const state: CheckState = { ...base, input: { ...base.input, wardPhone: '' } }
    renderLocked(state)
    expect(lockedItems()).toEqual(['확인 안 한 줄 1개', '병동 전화 없음'])
  })

  it('잠김 화면의 [확인으로 돌아가기]도 onBack을 부른다', async () => {
    const onBack = vi.fn()
    const state = withSentence(CONFIRMED, { confirmed: false })
    renderLocked(state, onBack)
    await userEvent.click(screen.getByRole('button', { name: '확인으로 돌아가기' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('잠금이 풀렸어도 뷰를 만들 수 없으면 "문장 틀 없음"으로 잠근다', () => {
    vi.mocked(buildView).mockReturnValue({ ok: false, missing: ['en:education.X'] })
    const { container } = renderLocked(CONFIRMED)
    expect(lockedItems()).toEqual(['문장 틀 없음'])
    expect(container.querySelector('.booklet')).toBeNull()
  })

  it('루트 요소에 인쇄 규칙이 찾는 data-output-screen 속성이 있다', () => {
    const { container } = renderLocked(withSentence(CONFIRMED, { confirmed: false }))
    expect(container.firstElementChild).toHaveAttribute('data-output-screen')
  })

  it('뺀 문장의 빨강과 DATA 사유는 빨강 개수에 세지 않는다', () => {
    const [first, second, third] = CONFIRMED.sentences
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('문장이 부족하다')
    }
    const state: CheckState = {
      ...CONFIRMED,
      sentences: CONFIRMED.sentences.map((s) => {
        if (s.id === first.id || s.id === third.id) {
          return { ...s, reasons: [{ rule: 'R1' as const, message: '숫자 다름' }] }
        }
        if (s.id === second.id) return { ...s, reasons: [{ rule: 'DATA' as const, message: '틀' }] }
        return s
      }),
      removed: [...CONFIRMED.removed, { id: first.id }],
    }
    renderLocked(state)
    expect(screen.getByText('빨강 1개')).toBeInTheDocument()
  })
})

describe('장 넘김', () => {
  it('처음에는 1장(표지)을 보이고 [이전 장]이 비활성이다', async () => {
    const { container } = await renderUnlocked()
    expect(screen.getByText(`장 1/${TOTAL}`)).toBeInTheDocument()
    expect(currentChapterId(container)).toBe('cover')
    expect(screen.getByRole('button', { name: '이전 장' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '다음 장' })).toBeEnabled()
  })

  it('[다음 장]·[이전 장] 버튼으로 장을 옮기고 N장에서 [다음 장]이 비활성이다', async () => {
    const user = userEvent.setup()
    const { container } = await renderUnlocked()
    const next = screen.getByRole('button', { name: '다음 장' })
    await user.click(next)
    expect(screen.getByText(`장 2/${TOTAL}`)).toBeInTheDocument()
    expect(currentChapterId(container)).toBe(VIEW.chapters[1]?.id)
    for (let i = 2; i < TOTAL; i += 1) await user.click(next)
    expect(screen.getByText(`장 ${TOTAL}/${TOTAL}`)).toBeInTheDocument()
    expect(currentChapterId(container)).toBe(VIEW.chapters[TOTAL - 1]?.id)
    expect(next).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '이전 장' }))
    expect(screen.getByText(`장 ${TOTAL - 1}/${TOTAL}`)).toBeInTheDocument()
  })

  it('PageDown·PageUp이 버튼과 같이 움직이고 경계를 넘지 않는다', async () => {
    const user = userEvent.setup()
    const { container } = await renderUnlocked()
    await user.keyboard('{PageUp}')
    expect(screen.getByText(`장 1/${TOTAL}`)).toBeInTheDocument()
    await user.keyboard('{PageDown}')
    expect(screen.getByText(`장 2/${TOTAL}`)).toBeInTheDocument()
    expect(currentChapterId(container)).toBe(VIEW.chapters[1]?.id)
    for (let i = 0; i < TOTAL + 2; i += 1) await user.keyboard('{PageDown}')
    expect(screen.getByText(`장 ${TOTAL}/${TOTAL}`)).toBeInTheDocument()
    await user.keyboard('{PageUp}')
    expect(screen.getByText(`장 ${TOTAL - 1}/${TOTAL}`)).toBeInTheDocument()
  })

  it('다른 키는 장을 바꾸지 않는다', async () => {
    await renderUnlocked()
    fireEvent.keyDown(window, { key: 'ArrowDown' })
    expect(screen.getByText(`장 1/${TOTAL}`)).toBeInTheDocument()
  })

  it('언마운트 뒤에는 키 듣기를 그만둔다', async () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = await renderUnlocked()
    unmount()
    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function))
  })

  it('[다음 장]을 눌러 마지막 장에 닿으면 포커스가 [이전 장]으로 옮겨 간다', async () => {
    const user = userEvent.setup()
    await renderUnlocked()
    const next = screen.getByRole('button', { name: '다음 장' })
    for (let i = 1; i < TOTAL; i += 1) await user.click(next)
    expect(next).toBeDisabled()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '이전 장' }))
  })

  it('[이전 장]을 눌러 1장에 닿으면 포커스가 [다음 장]으로 옮겨 간다', async () => {
    const user = userEvent.setup()
    await renderUnlocked()
    await user.click(screen.getByRole('button', { name: '다음 장' }))
    const prev = screen.getByRole('button', { name: '이전 장' })
    await user.click(prev)
    expect(prev).toBeDisabled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '다음 장' }))
  })

  it('보조 키와 함께 누르거나 입력 칸에서 누른 PageDown은 장을 바꾸지 않는다', async () => {
    const user = userEvent.setup()
    await renderUnlocked()
    await user.keyboard('{Shift>}{PageDown}{/Shift}')
    fireEvent.keyDown(window, { key: 'PageDown', ctrlKey: true })
    const input = document.createElement('input')
    document.body.append(input)
    fireEvent.keyDown(input, { key: 'PageDown' })
    input.remove()
    expect(screen.getByText(`장 1/${TOTAL}`)).toBeInTheDocument()
  })

  it('장이 바뀌면 미리보기를 맨 위로 올린다', async () => {
    const user = userEvent.setup()
    const { container } = await renderUnlocked()
    const preview = container.querySelector('.output-preview')
    if (!(preview instanceof HTMLElement)) throw new Error('미리보기가 없다')
    preview.scrollTop = 120
    await user.keyboard('{PageDown}')
    expect(preview.scrollTop).toBe(0)
  })
})

describe('QR 패널', () => {
  it('성공하면 패널과 표지에 QR SVG를 보인다', async () => {
    const { container, panel } = await renderUnlocked()
    expect(panel).toHaveAttribute('data-qr-status', 'ready')
    const image = panel.querySelector('img[data-qr-panel-image]')
    expect(image?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    expect(container.querySelector('.booklet img[data-qr-image]')).not.toBeNull()
    expect(vi.mocked(encodeQr)).toHaveBeenCalledWith(toPayload(CONFIRMED), window.location.origin)
  })

  it('QR이 풀리기 전에는 표지 QR 자리가 비어 있다', async () => {
    deferQr()
    const { container } = render(<OutputScreen state={CONFIRMED} onBack={vi.fn()} />)
    const panel = screen.getByRole('complementary', { name: 'QR' })
    expect(panel).toHaveAttribute('data-qr-status', 'pending')
    expectQrSlotEmpty(container)
  })

  it('약이 8개면 "약이 7개를 넘어 ..." 문구를 보이고 표지 QR 자리를 비운다', async () => {
    const [med] = CONFIRMED.input.meds
    if (med === undefined) throw new Error('약이 없다')
    const state: CheckState = {
      ...CONFIRMED,
      input: { ...CONFIRMED.input, meds: Array.from({ length: 8 }, () => ({ ...med })) },
    }
    const { container, panel } = await renderUnlocked(state)
    expect(panel).toHaveAttribute('data-qr-status', 'failed')
    expect(
      within(panel).getByText('약이 7개를 넘어 QR을 만들지 않습니다. 인쇄 책자만 드리세요'),
    ).toBeInTheDocument()
    expectQrSlotEmpty(container)
  })

  it.each(['tooLong', 'qrError'] as const)(
    '%s면 "내용이 길어 ..." 문구를 보이고 표지 QR 자리를 비운다',
    async (reason) => {
      vi.mocked(encodeQr).mockResolvedValue({ ok: false, reason })
      const { container, panel } = await renderUnlocked()
      expect(
        within(panel).getByText('내용이 길어 QR을 만들 수 없습니다. 인쇄 책자만 드리세요'),
      ).toBeInTheDocument()
      expectQrSlotEmpty(container)
    },
  )

  it('언마운트 뒤에 풀린 QR 결과는 버린다', async () => {
    const resolvers = deferQr()
    const error = vi.spyOn(console, 'error')
    const { unmount } = render(<OutputScreen state={CONFIRMED} onBack={vi.fn()} />)
    unmount()
    await act(async () => {
      resolvers[0]?.({ ok: false, reason: 'tooLong' })
    })
    expect(error).not.toHaveBeenCalled()
  })

  it('상태가 바뀐 뒤 늦게 풀린 이전 QR 결과는 버린다', async () => {
    const resolvers = deferQr()
    const stateB: CheckState = {
      ...CONFIRMED,
      input: { ...CONFIRMED.input, wardPhone: '02-9999-0000' },
    }
    const { rerender } = render(<OutputScreen state={CONFIRMED} onBack={vi.fn()} />)
    rerender(<OutputScreen state={stateB} onBack={vi.fn()} />)
    expect(resolvers).toHaveLength(2)
    const [resolveA, resolveB] = resolvers
    await act(async () => {
      resolveB?.({ ok: true, url: 'http://x/p/#b', svg: '<svg></svg>' })
    })
    await act(async () => {
      resolveA?.({ ok: false, reason: 'tooLong' })
    })
    const panel = screen.getByRole('complementary', { name: 'QR' })
    expect(panel).toHaveAttribute('data-qr-status', 'ready')
    expect(within(panel).queryByText(/인쇄 책자만 드리세요/)).toBeNull()
  })
})

describe('인쇄·돌아가기·Tab 순서', () => {
  it('document.fonts.ready가 풀린 뒤에만 window.print를 1번 부른다', async () => {
    const { release, print } = deferFonts()
    const user = userEvent.setup()
    await renderUnlocked()
    await user.click(screen.getByRole('button', { name: '인쇄' }))
    expect(print).not.toHaveBeenCalled()
    await release()
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  })

  it('document.fonts가 없으면 바로 인쇄한다', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await renderUnlocked()
    await userEvent.click(screen.getByRole('button', { name: '인쇄' }))
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  })

  it('QR을 만드는 동안 [인쇄]는 비활성이고 눌러도 인쇄하지 않으며, QR이 만들어지면 활성이 된다', async () => {
    const resolvers = deferQr()
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    render(<OutputScreen state={CONFIRMED} onBack={vi.fn()} />)
    const button = screen.getByRole('button', { name: '인쇄' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    await act(async () => {})
    expect(print).not.toHaveBeenCalled()
    await act(async () => {
      resolvers[0]?.({ ok: true, url: 'http://x/p/#a', svg: '<svg></svg>' })
    })
    expect(screen.getByRole('button', { name: '인쇄' })).toBeEnabled()
  })

  it('QR을 만들지 못해도 결과가 정해지면 [인쇄]가 활성이 된다(QR 없이 인쇄)', async () => {
    const resolvers = deferQr()
    render(<OutputScreen state={CONFIRMED} onBack={vi.fn()} />)
    expect(screen.getByRole('button', { name: '인쇄' })).toBeDisabled()
    await act(async () => {
      resolvers[0]?.({ ok: false, reason: 'tooLong' })
    })
    expect(screen.getByRole('button', { name: '인쇄' })).toBeEnabled()
  })

  it('[확인으로 돌아가기]는 onBack을 1번 부른다', async () => {
    const { onBack } = await renderUnlocked()
    await userEvent.click(screen.getByRole('button', { name: '확인으로 돌아가기' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('Tab 순서는 [확인으로 돌아가기] → [이전 장] → [다음 장] → [인쇄]다', async () => {
    const user = userEvent.setup()
    await renderUnlocked()
    // 1장에서는 [이전 장]이 비활성이라 Tab이 건너뛰므로 2장으로 옮긴 뒤 본다
    await user.keyboard('{PageDown}')
    const order = ['확인으로 돌아가기', '이전 장', '다음 장', '인쇄']
    for (const name of order) {
      await user.tab()
      expect(document.activeElement).toBe(screen.getByRole('button', { name }))
    }
  })

  it('글꼴을 기다리는 동안 [인쇄]를 두 번 눌러도 window.print는 1번이다', async () => {
    const { release, print } = deferFonts()
    const user = userEvent.setup()
    await renderUnlocked()
    const button = screen.getByRole('button', { name: '인쇄' })
    await user.click(button)
    await user.click(button)
    await release()
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
    // 끝난 뒤에는 다시 인쇄할 수 있다
    await user.click(button)
    await waitFor(() => expect(print).toHaveBeenCalledTimes(2))
  })

  it('document.fonts.ready가 거부돼도 인쇄한다', async () => {
    // 읽을 때 거부되는 Promise를 만들어, 컴포넌트가 처리하지 않으면 처리되지 않은 거부가 남게 한다
    const fonts = {
      get ready() {
        return Promise.reject(new Error('fonts'))
      },
    }
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await renderUnlocked()
    await userEvent.click(screen.getByRole('button', { name: '인쇄' }))
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  })
})
