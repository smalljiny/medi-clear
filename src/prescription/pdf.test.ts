// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { extractPdfText, groupTextItems, type PdfLoader, type PdfTextItem } from './pdf.ts'

// 글자 조각 하나를 만든다 (x = transform[4], y = transform[5])
function item(str: string, x: number, y: number): PdfTextItem {
  return { str, transform: [1, 0, 0, 1, x, y] }
}

function pdfFile(body = 'body'): File {
  return new File([`%PDF-1.7\n${body}`], 'a.pdf', { type: 'application/pdf' })
}

interface FakeLoaderOptions {
  // true면 getTextContent가 예외를 던진다
  readonly failPage?: boolean
  readonly destroy?: () => Promise<void>
}

// 쪽마다 조각 배열을 받는 가짜 로더
function fakeLoader(pages: readonly unknown[][], options: FakeLoaderOptions = {}): PdfLoader {
  return vi.fn(async () => ({
    numPages: pages.length,
    getPage: async (n: number) => ({
      getTextContent: async () => {
        if (options.failPage) throw new Error('broken page')
        return { items: pages[n - 1] ?? [] }
      },
    }),
    ...(options.destroy ? { destroy: options.destroy } : {}),
  }))
}

describe('extractPdfText — 파일 형식 확인', () => {
  it.each([
    [
      'image/png 파일',
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a.png', { type: 'image/png' }),
    ],
    ['text/plain 파일', new File(['%PDF-1.7 hello'], 'a.txt', { type: 'text/plain' })],
    [
      '%PDF- 머리가 없는 application/pdf 파일',
      new File(['hello world'], 'a.pdf', { type: 'application/pdf' }),
    ],
    ['3바이트짜리 application/pdf 파일', new File(['%PD'], 'a.pdf', { type: 'application/pdf' })],
  ])('%s → notTextPdf, 로더를 부르지 않는다', async (_label, file) => {
    const loader = fakeLoader([[item('x'.repeat(50), 0, 0)]])
    const result = await extractPdfText(file, loader)
    expect(result).toEqual({ ok: false, reason: 'notTextPdf' })
    expect(loader).not.toHaveBeenCalled()
  })

  it('PDF 파일이면 바이트 전체를 로더에 넘긴다', async () => {
    const loader = fakeLoader([[item('가'.repeat(20), 0, 0)]])
    await extractPdfText(pdfFile('xyz'), loader)
    const data = vi.mocked(loader).mock.calls[0]?.[0]
    expect(new TextDecoder().decode(data)).toBe('%PDF-1.7\nxyz')
  })
})

describe('groupTextItems', () => {
  it.each<[string, PdfTextItem[][], string]>([
    ['y 차이 2.0pt는 한 줄', [[item('A', 0, 100), item('B', 10, 98)]], 'A B'],
    ['y 차이 2.1pt는 다른 줄', [[item('A', 0, 100), item('B', 10, 97.9)]], 'A\nB'],
    ['줄 안은 x 오름차순', [[item('C', 30, 50), item('A', 0, 50), item('B', 15, 51)]], 'A B C'],
    [
      '줄은 위(큰 y)에서 아래로',
      [[item('아래', 0, 10), item('위', 0, 700), item('가운데', 0, 300)]],
      '위\n가운데\n아래',
    ],
    [
      '빈 조각·공백 조각은 무시',
      [[item('A', 0, 50), item('', 5, 50), item('  ', 8, 50), item('B', 10, 50)]],
      'A B',
    ],
    [
      '공백 조각만 있는 줄은 줄을 만들지 않는다',
      [[item('A', 0, 100), item(' ', 0, 50), item('B', 0, 10)]],
      'A\nB',
    ],
    ['여러 쪽은 \\n으로 잇는다', [[item('1쪽', 0, 100)], [item('2쪽', 0, 100)]], '1쪽\n2쪽'],
    ['빈 쪽은 빈 줄이 된다', [[item('1쪽', 0, 100)], [], [item('3쪽', 0, 100)]], '1쪽\n\n3쪽'],
    ['쪽이 없으면 빈 문자열', [], ''],
  ])('%s', (_label, pages, expected) => {
    expect(groupTextItems(pages)).toBe(expected)
  })

  it('입력 배열을 바꾸지 않는다', () => {
    const page = [item('B', 10, 0), item('A', 0, 0)]
    const snapshot = structuredClone(page)
    groupTextItems([page])
    expect(page).toEqual(snapshot)
  })

  it('조각 앞뒤 공백은 보존하지 않고 잘라 잇는다', () => {
    expect(groupTextItems([[item(' A ', 0, 0), item('B ', 10, 0)]])).toBe('A B')
  })
})

describe('extractPdfText — 스캔 판정과 읽기 실패', () => {
  it('2쪽 문서에 공백 아닌 글자 39자 → notTextPdf', async () => {
    const loader = fakeLoader([[item('가'.repeat(20), 0, 0)], [item('나 '.repeat(19), 0, 0)]])
    expect(await extractPdfText(pdfFile(), loader)).toEqual({ ok: false, reason: 'notTextPdf' })
  })

  it('2쪽 문서에 공백 아닌 글자 40자 → ok, pageCount 2', async () => {
    const loader = fakeLoader([[item('가'.repeat(20), 0, 0)], [item('나 '.repeat(20), 0, 0)]])
    const result = await extractPdfText(pdfFile(), loader)
    expect(result).toEqual({
      ok: true,
      text: `${'가'.repeat(20)}\n${'나 '.repeat(20).trim()}`,
      pageCount: 2,
    })
  })

  it('글자 조각이 없는 문서(스캔 PDF) → notTextPdf', async () => {
    expect(await extractPdfText(pdfFile(), fakeLoader([[], []]))).toEqual({
      ok: false,
      reason: 'notTextPdf',
    })
  })

  it('str이 없는 조각(표시 전용 항목)은 건너뛴다', async () => {
    const markedContent = { type: 'beginMarkedContent' }
    const loader = fakeLoader([[markedContent, item('가'.repeat(20), 0, 0)]])
    expect(await extractPdfText(pdfFile(), loader)).toEqual({
      ok: true,
      text: '가'.repeat(20),
      pageCount: 1,
    })
  })

  it('로더가 예외를 던지면 unreadable', async () => {
    const loader: PdfLoader = async () => {
      throw new Error('Invalid PDF structure')
    }
    expect(await extractPdfText(pdfFile(), loader)).toEqual({ ok: false, reason: 'unreadable' })
  })

  it('getTextContent가 예외를 던지면 unreadable', async () => {
    const loader = fakeLoader([[]], { failPage: true })
    expect(await extractPdfText(pdfFile(), loader)).toEqual({ ok: false, reason: 'unreadable' })
  })

  it('쪽이 0개인 문서는 notTextPdf', async () => {
    expect(await extractPdfText(pdfFile(), fakeLoader([]))).toEqual({
      ok: false,
      reason: 'notTextPdf',
    })
  })

  it('성공·실패 모두 문서를 해제하고, 해제 실패는 결과를 바꾸지 않는다', async () => {
    const okDestroy = vi.fn(async () => undefined)
    const okLoader = fakeLoader([[item('가'.repeat(20), 0, 0)]], { destroy: okDestroy })
    expect((await extractPdfText(pdfFile(), okLoader)).ok).toBe(true)
    expect(okDestroy).toHaveBeenCalledTimes(1)

    const failDestroy = vi.fn(async () => {
      throw new Error('destroy failed')
    })
    const failLoader = fakeLoader([[]], { failPage: true, destroy: failDestroy })
    expect(await extractPdfText(pdfFile(), failLoader)).toEqual({
      ok: false,
      reason: 'unreadable',
    })
    expect(failDestroy).toHaveBeenCalledTimes(1)
  })

  it('파일 읽기가 실패하면 unreadable', async () => {
    // 읽기 도중 실패하는 파일 (File 일부 모양만 흉내 낸다)
    const broken = {
      type: 'application/pdf',
      arrayBuffer: () => Promise.reject(new Error('read failed')),
    } as unknown as File
    expect(await extractPdfText(broken, fakeLoader([]))).toEqual({
      ok: false,
      reason: 'unreadable',
    })
  })
})
