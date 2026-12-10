// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  buildPdfDocumentParams,
  defaultPdfLoader,
  extractPdfText,
  groupTextItems,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  type PdfLoader,
  type PdfTextItem,
} from './pdf.ts'

// 기본 로더가 pdfjs에 넘기는 인자를 확인하려고 pdfjs-dist를 가짜로 바꾼다(다른 테스트는 가짜 로더를 쓴다)
const pdfjsMock = vi.hoisted(() => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: '' },
}))
vi.mock('pdfjs-dist', () => pdfjsMock)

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

  it.each([
    ['type이 빈 파일(일부 OS·끌어 놓기)', ''],
    ['application/pdf 파일', 'application/pdf'],
  ])('%s이고 PDF 머리가 있으면 로더까지 간다', async (_label, type) => {
    const loader = fakeLoader([[item('가'.repeat(20), 0, 0)]])
    const file = new File(['%PDF-1.7\nbody'], 'a.pdf', { type })
    expect(await extractPdfText(file, loader)).toEqual({
      ok: true,
      text: '가'.repeat(20),
      pageCount: 1,
    })
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('type이 빈 파일이라도 %PDF- 머리가 없으면 notTextPdf', async () => {
    const loader = fakeLoader([[item('x'.repeat(50), 0, 0)]])
    const file = new File(['hello world'], 'a', { type: '' })
    expect(await extractPdfText(file, loader)).toEqual({ ok: false, reason: 'notTextPdf' })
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

// 폭·높이가 있는 조각 (pdfjs 실제 조각 모양, 글자 크기 = transform[3])
function sized(
  str: string,
  x: number,
  width: number | undefined,
  height: number | undefined,
  size = 10,
): PdfTextItem {
  return { str, transform: [size, 0, 0, size, x, 0], width, height }
}

describe('groupTextItems — 조각 간격으로 잇기 (G18)', () => {
  it.each<[string, PdfTextItem[], string]>([
    // 글자 높이 10 → 기준 1.5
    ['간격 0이면 공백 없이 붙인다', [sized('노', 0, 8, 10), sized('바', 8, 8, 10)], '노바'],
    ['간격 1.49(기준 미만)면 붙인다', [sized('노', 0, 8, 10), sized('바', 9.49, 8, 10)], '노바'],
    ['간격이 정확히 0.15배(1.5)면 공백', [sized('노', 0, 8, 10), sized('바', 9.5, 8, 10)], '노 바'],
    [
      '넓은 간격(낱말 사이 3)이면 공백',
      [sized('아침', 0, 16, 10), sized('식후', 19, 16, 10)],
      '아침 식후',
    ],
    [
      '조각이 조금 겹쳐도(음수 간격) 붙인다',
      [sized('노', 0, 8, 10), sized('바', 7.9, 8, 10)],
      '노바',
    ],
    [
      '앞 조각 width가 없으면 공백',
      [sized('노', 0, undefined, 10), sized('바', 8, 8, 10)],
      '노 바',
    ],
    [
      'height가 없으면 transform[3]을 글자 높이로 쓴다',
      [sized('노', 0, 8, undefined), sized('바', 9, 8, undefined)],
      '노바',
    ],
    [
      'height가 0(공백 조각 모양)이면 transform[3]을 쓴다',
      [sized('노', 0, 8, 0), sized('바', 9, 8, 0)],
      '노바',
    ],
    [
      '글자 높이를 알 수 없으면 공백',
      [sized('노', 0, 8, undefined, 0), sized('바', 8, 8, undefined, 0)],
      '노 바',
    ],
    [
      '두 조각 중 큰 글자 높이를 기준으로 쓴다',
      [sized('A', 0, 8, 4, 4), sized('B', 9, 8, 10)],
      'AB',
    ],
    [
      '버려진 공백 조각을 건너뛰어도 실제 간격으로 판단한다',
      [sized('아', 0, 8, 10), sized(' ', 8, 2.8, 0), sized('침', 10.8, 8, 10)],
      '아 침',
    ],
    [
      '조각이 품은 끝 공백은 간격이 좁아도 공백 한 칸으로 남긴다',
      [sized('아침  ', 0, 20, 10), sized('식후', 20, 16, 10)],
      '아침 식후',
    ],
    [
      '조각이 품은 앞 공백도 공백 한 칸으로 남긴다',
      [sized('아침', 0, 16, 10), sized(' 식후', 16, 20, 10)],
      '아침 식후',
    ],
    [
      'x 정렬 뒤에 간격을 잰다',
      [sized('바', 8, 8, 10), sized('노', 0, 8, 10), sized('스', 16, 8, 10)],
      '노바스',
    ],
    [
      'width가 숫자가 아니면(NaN) 공백',
      [sized('노', 0, Number.NaN, 10), sized('바', 8, 8, 10)],
      '노 바',
    ],
  ])('%s', (_label, page, expected) => {
    expect(groupTextItems([page])).toBe(expected)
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

describe('extractPdfText — 크기·쪽 수 상한', () => {
  it('상한은 20MB, 50쪽이다', () => {
    expect(MAX_PDF_BYTES).toBe(20 * 1024 * 1024)
    expect(MAX_PDF_PAGES).toBe(50)
  })

  it('20MB를 넘는 파일은 읽지 않고 unreadable, 로더를 부르지 않는다', async () => {
    const arrayBuffer = vi.fn()
    const huge = {
      type: 'application/pdf',
      size: MAX_PDF_BYTES + 1,
      arrayBuffer,
    } as unknown as File
    const loader = fakeLoader([[item('가'.repeat(20), 0, 0)]])
    expect(await extractPdfText(huge, loader)).toEqual({ ok: false, reason: 'unreadable' })
    expect(arrayBuffer).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
  })

  it('정확히 20MB인 파일은 받는다', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.7\nbody')
    const file = {
      type: 'application/pdf',
      size: MAX_PDF_BYTES,
      arrayBuffer: async () => bytes.buffer,
    } as unknown as File
    const loader = fakeLoader([[item('가'.repeat(20), 0, 0)]])
    expect((await extractPdfText(file, loader)).ok).toBe(true)
  })

  it('50쪽을 넘는 문서는 앞 50쪽만 읽고 pageCount는 읽은 쪽 수(50)다', async () => {
    const pages = Array.from({ length: MAX_PDF_PAGES + 5 }, (_, i) => [
      item(`${i + 1}쪽`.padEnd(20, '가'), 0, 0),
    ])
    const getPage = vi.fn(async (n: number) => ({
      getTextContent: async () => ({ items: pages[n - 1] ?? [] }),
    }))
    const loader: PdfLoader = async () => ({ numPages: pages.length, getPage })
    const result = await extractPdfText(pdfFile(), loader)
    expect(result.ok && result.pageCount).toBe(MAX_PDF_PAGES)
    expect(getPage).toHaveBeenCalledTimes(MAX_PDF_PAGES)
    expect(getPage).not.toHaveBeenCalledWith(MAX_PDF_PAGES + 1)
  })
})

describe('기본 로더 — pdfjs 인자', () => {
  it('buildPdfDocumentParams는 BASE_URL 아래 CMap·표준 글꼴 경로와 보안 옵션을 넣는다', () => {
    const data = new Uint8Array([1, 2, 3])
    expect(buildPdfDocumentParams(data, '/app/')).toEqual({
      data,
      cMapUrl: '/app/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/app/pdfjs/standard_fonts/',
      isEvalSupported: false,
      enableXfa: false,
    })
  })

  it('base를 주지 않으면 import.meta.env.BASE_URL을 쓴다', () => {
    const params = buildPdfDocumentParams(new Uint8Array())
    expect(params.cMapUrl).toBe(`${import.meta.env.BASE_URL}pdfjs/cmaps/`)
    expect(params.standardFontDataUrl).toBe(`${import.meta.env.BASE_URL}pdfjs/standard_fonts/`)
  })

  it('defaultPdfLoader는 getDocument에 위 인자를 넘기고 워커 URL을 지정한다', async () => {
    const doc = { numPages: 0, getPage: vi.fn() }
    pdfjsMock.getDocument.mockReturnValueOnce({ promise: Promise.resolve(doc), destroy: vi.fn() })
    const data = new Uint8Array([7])
    expect(await defaultPdfLoader(data)).toBe(doc)
    expect(pdfjsMock.getDocument).toHaveBeenCalledWith(buildPdfDocumentParams(data))
    expect(pdfjsMock.GlobalWorkerOptions.workerSrc).not.toBe('')
  })

  it('defaultPdfLoader는 열기에 실패하면 로딩 작업을 해제하고 예외를 다시 던진다', async () => {
    const destroy = vi.fn(async () => {
      throw new Error('destroy failed')
    })
    pdfjsMock.getDocument.mockReturnValueOnce({
      promise: Promise.reject(new Error('bad pdf')),
      destroy,
    })
    await expect(defaultPdfLoader(new Uint8Array([7]))).rejects.toThrow('bad pdf')
    expect(destroy).toHaveBeenCalledTimes(1)
  })
})
