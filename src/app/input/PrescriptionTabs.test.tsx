import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Medication } from '../../domain/index.ts'
import type { ParseTextResult } from '../../prescription/fromText.ts'
import type { ExtractPdfTextResult } from '../../prescription/pdf.ts'
import type { RxState } from '../state.ts'
import { PrescriptionTabs, type PrescriptionTabsProps } from './PrescriptionTabs.tsx'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const KRCORE_DIR = join(import.meta.dirname, '../../../fixtures/krcore')
const singleCodeable = readFileSync(join(KRCORE_DIR, 'single-codeable.json'), 'utf8')

function jsonFile(content: string, name = 'rx.json'): File {
  return new File([content], name, { type: 'application/json' })
}

function med(productName: string, source: Medication['source']): Medication {
  return {
    productName,
    dose: 1,
    unitCode: 'TAB',
    frequency: 2,
    slots: [],
    days: 7,
    irregular: false,
    confirmed: false,
    manualFields: [],
    source,
  }
}

type HarnessProps = Omit<PrescriptionTabsProps, 'rx'>

// 실제 사용처처럼 rx를 상태로 들고 onRx로 바꾼다
function Harness({ onRx, ...rest }: HarnessProps) {
  const [rx, setRx] = useState<RxState | null>(null)
  return (
    <PrescriptionTabs
      {...rest}
      rx={rx}
      onRx={(next) => {
        onRx(next)
        setRx(next)
      }}
    />
  )
}

async function openTab(name: RegExp) {
  await userEvent.click(screen.getByRole('tab', { name }))
}

async function pasteAndRead(text: string) {
  await userEvent.type(screen.getByRole('textbox', { name: '처방 글자' }), text)
  await userEvent.click(screen.getByRole('button', { name: '읽기' }))
}

describe('PrescriptionTabs 탭', () => {
  it('tablist 안에 KR Core·PDF·글자 탭 3개가 있고 처음은 KR Core 탭이 선택된다', () => {
    render(<PrescriptionTabs rx={null} onRx={vi.fn()} />)

    const tabs = within(screen.getByRole('tablist')).getAllByRole('tab')
    expect(tabs).toHaveLength(3)
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(tabs[0]).toHaveAttribute('tabindex', '0')
    expect(tabs[1]).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tabs[0]?.id)
  })

  it('화살표·Home·End 키로 탭을 옮기고 포커스도 따라간다', async () => {
    render(<PrescriptionTabs rx={null} onRx={vi.fn()} />)
    const tabs = screen.getAllByRole('tab')
    act(() => tabs[0]?.focus())

    await userEvent.keyboard('{ArrowRight}')
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true')
    expect(tabs[1]).toHaveFocus()

    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true')

    await userEvent.keyboard('{ArrowRight}')
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')

    await userEvent.keyboard('{End}')
    expect(tabs[2]).toHaveFocus()
    await userEvent.keyboard('{Home}')
    expect(tabs[0]).toHaveFocus()
    await userEvent.keyboard('a')
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
  })
})

describe('PrescriptionTabs KR Core 탭', () => {
  it('single-codeable.json을 올리면 약 표에 행이 보이고 onRx가 krcore로 불린다', async () => {
    const onRx = vi.fn()
    render(<Harness onRx={onRx} />)

    await userEvent.upload(screen.getByLabelText(/KR Core 처방 파일/), jsonFile(singleCodeable))

    expect(await screen.findByRole('cell', { name: '리피토정10밀리그램' })).toBeInTheDocument()
    expect(onRx).toHaveBeenCalledTimes(1)
    expect(onRx).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'krcore', removedCount: 0, errors: [] }),
    )
    expect(onRx.mock.calls[0]?.[0].meds).toHaveLength(1)
  })

  it('\'not json\' 파일이면 "KR Core 처방 파일이 아닙니다"와 이유가 보이고 onRx는 불리지 않는다', async () => {
    const onRx = vi.fn()
    render(<Harness onRx={onRx} />)

    await userEvent.upload(screen.getByLabelText(/KR Core 처방 파일/), jsonFile('not json'))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('KR Core 처방 파일이 아닙니다')
    expect(alert).toHaveTextContent('JSON 형식이 아닙니다')
    expect(onRx).not.toHaveBeenCalled()
  })

  it('MedicationRequest가 없으면 그 이유 문구를 보인다', async () => {
    render(<Harness onRx={vi.fn()} />)

    await userEvent.upload(
      screen.getByLabelText(/KR Core 처방 파일/),
      jsonFile(JSON.stringify({ resourceType: 'Bundle', entry: [] })),
    )

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('KR Core 처방 파일이 아닙니다')
    expect(alert).toHaveTextContent('처방(MedicationRequest)이 없습니다')
  })

  it('끌어 놓은 파일도 읽고, 항목 오류는 "n번째 처방: 이유" 목록으로 보인다', async () => {
    const parseKrCore = vi.fn().mockReturnValue({
      ok: true,
      meds: [med('아스피린', 'krcore')],
      errors: [
        { index: 1, reason: 'invalidStructure' },
        { index: 2, reason: 'invalidMedication' },
      ],
      sourceText: '{}',
    })
    render(<Harness onRx={vi.fn()} parseKrCore={parseKrCore} />)

    fireEvent.drop(screen.getByTestId('krcore-drop'), {
      dataTransfer: { files: [jsonFile('{"a":1}')] },
    })

    expect(await screen.findByText('2번째 처방: 형식이 맞지 않아 읽지 못했습니다')).toBeVisible()
    expect(screen.getByText('3번째 처방: 약 정보가 맞지 않아 읽지 못했습니다')).toBeVisible()
    expect(parseKrCore).toHaveBeenCalledWith('{"a":1}')
  })

  it('끌어 놓기 중에는 기본 동작을 막고, 파일 없이 놓으면 아무것도 하지 않는다', () => {
    const onRx = vi.fn()
    render(<Harness onRx={onRx} />)
    const zone = screen.getByTestId('krcore-drop')

    const notCancelled = fireEvent.dragOver(zone)
    fireEvent.drop(zone, { dataTransfer: { files: [] } })

    expect(notCancelled).toBe(false)
    expect(onRx).not.toHaveBeenCalled()
  })
})

describe('PrescriptionTabs PDF 탭', () => {
  const pdfFile = () => new File(['%PDF-'], 'rx.pdf', { type: 'application/pdf' })

  it.each<[ExtractPdfTextResult & { ok: false }, string]>([
    [{ ok: false, reason: 'notTextPdf' }, '전산에서 PDF로 저장해 주세요'],
    [{ ok: false, reason: 'unreadable' }, 'PDF를 열 수 없습니다'],
  ])('extractPdfText가 %o면 "%s"가 보이고 onRx는 불리지 않는다', async (result, message) => {
    const onRx = vi.fn()
    const parsePrescriptionText = vi.fn()
    render(
      <Harness
        onRx={onRx}
        extractPdfText={vi.fn().mockResolvedValue(result)}
        parsePrescriptionText={parsePrescriptionText}
      />,
    )
    await openTab(/PDF/)

    await userEvent.upload(screen.getByLabelText(/처방전 PDF/), pdfFile())

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(onRx).not.toHaveBeenCalled()
    expect(parsePrescriptionText).not.toHaveBeenCalled()
  })

  it('읽는 함수가 예외를 던지면 공통 실패 문구를 보이고 다시 읽을 수 있다', async () => {
    const onRx = vi.fn()
    render(<Harness onRx={onRx} extractPdfText={vi.fn().mockRejectedValue(new Error('boom'))} />)
    await openTab(/PDF/)

    await userEvent.upload(screen.getByLabelText(/처방전 PDF/), pdfFile())

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '처방을 읽지 못했습니다. 다시 시도해 주세요',
    )
    expect(onRx).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/처방전 PDF/)).toBeEnabled()
  })

  it('글자를 꺼내면 pdf 출처와 환자 이름으로 parsePrescriptionText를 부르고 결과를 넘긴다', async () => {
    const onRx = vi.fn()
    const parsePrescriptionText = vi.fn().mockResolvedValue({
      ok: true,
      meds: [med('아스피린', 'pdf')],
      sourceText: '아스피린 1정',
      removedCount: 1,
    } satisfies ParseTextResult)
    render(
      <Harness
        onRx={onRx}
        patientName="홍길동"
        extractPdfText={vi.fn().mockResolvedValue({ ok: true, text: 'PDF 글자', pageCount: 1 })}
        parsePrescriptionText={parsePrescriptionText}
      />,
    )
    await openTab(/PDF/)

    await userEvent.upload(screen.getByLabelText(/처방전 PDF/), pdfFile())

    expect(await screen.findByText('이름·주민번호 1줄을 지우고 보냈습니다')).toBeVisible()
    expect(parsePrescriptionText).toHaveBeenCalledWith('PDF 글자', 'pdf', '홍길동')
    expect(onRx).toHaveBeenCalledWith({
      source: 'pdf',
      meds: [med('아스피린', 'pdf')],
      errors: [],
      sourceText: '아스피린 1정',
      removedCount: 1,
    })
    expect(screen.getByRole('cell', { name: '아스피린' })).toBeInTheDocument()
  })

  it('PDF 글자를 AI가 읽지 못하면 오류 종류 문구를 보인다', async () => {
    render(
      <Harness
        onRx={vi.fn()}
        extractPdfText={vi.fn().mockResolvedValue({ ok: true, text: 'x', pageCount: 1 })}
        parsePrescriptionText={vi.fn().mockResolvedValue({ ok: false, reason: 'timeout' })}
      />,
    )
    await openTab(/PDF/)

    await userEvent.upload(screen.getByLabelText(/처방전 PDF/), pdfFile())

    expect(await screen.findByRole('alert')).toHaveTextContent('60초 안에 응답이 없었습니다')
  })
})

describe('PrescriptionTabs 글자 탭', () => {
  it('removedCount 2로 성공하면 "이름·주민번호 2줄을 지우고 보냈습니다"가 보인다', async () => {
    const onRx = vi.fn()
    const parsePrescriptionText = vi.fn().mockResolvedValue({
      ok: true,
      meds: [med('아스피린', 'text')],
      sourceText: '아스피린',
      removedCount: 2,
    } satisfies ParseTextResult)
    render(
      <Harness onRx={onRx} patientName="김환자" parsePrescriptionText={parsePrescriptionText} />,
    )
    await openTab(/글자/)

    await pasteAndRead('아스피린 1정')

    expect(await screen.findByText('이름·주민번호 2줄을 지우고 보냈습니다')).toBeVisible()
    expect(parsePrescriptionText).toHaveBeenCalledWith('아스피린 1정', 'text', '김환자')
    expect(onRx).toHaveBeenCalledWith(expect.objectContaining({ source: 'text', removedCount: 2 }))
  })

  it('rateLimited로 실패하면 "잠시 후 다시 시도해 주세요"가 보이고 onRx는 불리지 않는다', async () => {
    const onRx = vi.fn()
    render(
      <Harness
        onRx={onRx}
        parsePrescriptionText={vi.fn().mockResolvedValue({ ok: false, reason: 'rateLimited' })}
      />,
    )
    await openTab(/글자/)

    await pasteAndRead('아스피린')

    expect(await screen.findByRole('alert')).toHaveTextContent('잠시 후 다시 시도해 주세요')
    expect(onRx).not.toHaveBeenCalled()
  })

  it('글자가 비어 있으면 [읽기]가 비활성이다', async () => {
    render(<Harness onRx={vi.fn()} />)
    await openTab(/글자/)

    expect(screen.getByRole('button', { name: '읽기' })).toBeDisabled()
  })

  it('읽는 동안 바쁨 표시를 하고 [읽기]를 막는다', async () => {
    let resolve: (value: ParseTextResult) => void = () => undefined
    const pending = new Promise<ParseTextResult>((r) => {
      resolve = r
    })
    render(<Harness onRx={vi.fn()} parsePrescriptionText={vi.fn().mockReturnValue(pending)} />)
    await openTab(/글자/)

    await pasteAndRead('아스피린')

    expect(screen.getByRole('status')).toHaveTextContent('처방을 읽는 중')
    expect(screen.getByRole('button', { name: '읽기' })).toBeDisabled()
    await act(async () => resolve({ ok: false, reason: 'network' }))
    expect(screen.getByRole('alert')).toHaveTextContent('인터넷 연결을 확인해 주세요')
    expect(screen.queryByText('처방을 읽는 중…')).toBeNull()
  })
})

describe('PrescriptionTabs 읽는 중 상태', () => {
  it('읽기를 시작하면 onBusyChange(true), 끝나면 onBusyChange(false)를 부른다', async () => {
    let resolve: (value: ParseTextResult) => void = () => undefined
    const pending = new Promise<ParseTextResult>((r) => {
      resolve = r
    })
    const onBusyChange = vi.fn()
    render(
      <Harness
        onRx={vi.fn()}
        onBusyChange={onBusyChange}
        parsePrescriptionText={vi.fn().mockReturnValue(pending)}
      />,
    )
    await openTab(/글자/)

    await pasteAndRead('아스피린')
    expect(onBusyChange).toHaveBeenLastCalledWith(true)

    await act(async () => resolve({ ok: false, reason: 'network' }))
    expect(onBusyChange).toHaveBeenLastCalledWith(false)
  })

  it('읽는 중에 화면에서 사라지면 나중에 끝난 결과로 onRx를 부르지 않는다', async () => {
    let resolve: (value: ParseTextResult) => void = () => undefined
    const pending = new Promise<ParseTextResult>((r) => {
      resolve = r
    })
    const onRx = vi.fn()
    const { unmount } = render(
      <Harness onRx={onRx} parsePrescriptionText={vi.fn().mockReturnValue(pending)} />,
    )
    await openTab(/글자/)
    await pasteAndRead('아스피린')

    unmount()
    await act(async () =>
      resolve({
        ok: true,
        meds: [med('아스피린', 'text')],
        sourceText: '아스피린',
        removedCount: 0,
      }),
    )

    expect(onRx).not.toHaveBeenCalled()
  })
})

describe('PrescriptionTabs 처방 교체', () => {
  it('두 번째로 처방을 넣으면 onRx가 새 값으로 다시 불리고 표가 바뀐다', async () => {
    const onRx = vi.fn()
    const parsePrescriptionText = vi.fn().mockResolvedValue({
      ok: true,
      meds: [med('타이레놀', 'text')],
      sourceText: '타이레놀',
      removedCount: 0,
    } satisfies ParseTextResult)
    render(<Harness onRx={onRx} parsePrescriptionText={parsePrescriptionText} />)

    await userEvent.upload(screen.getByLabelText(/KR Core 처방 파일/), jsonFile(singleCodeable))
    await screen.findByRole('cell', { name: '리피토정10밀리그램' })
    await openTab(/글자/)
    await pasteAndRead('타이레놀')

    expect(await screen.findByRole('cell', { name: '타이레놀' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: '리피토정10밀리그램' })).toBeNull()
    expect(onRx).toHaveBeenCalledTimes(2)
    expect(onRx.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ source: 'text', meds: [med('타이레놀', 'text')] }),
    )
  })
})
