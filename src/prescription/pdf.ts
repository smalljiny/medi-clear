import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// pdfjs-dist 글자 조각 중 이 모듈이 쓰는 부분 (x = transform[4], y = transform[5])
export interface PdfTextItem {
  readonly str: string
  readonly transform: readonly number[]
}

// 로더가 돌려줄 문서의 최소 모양. 조각 배열에는 표시 전용 항목(str 없음)도 섞일 수 있다
export interface PdfDocumentLike {
  readonly numPages: number
  getPage(pageNumber: number): Promise<{
    getTextContent(): Promise<{ readonly items: readonly unknown[] }>
  }>
  // pdfjs 문서는 워커·메모리를 잡고 있으므로 다 쓰면 해제한다
  destroy?(): Promise<void>
}

export type PdfLoader = (data: Uint8Array) => Promise<PdfDocumentLike>

export type ExtractPdfTextResult =
  | { ok: true; text: string; pageCount: number }
  | { ok: false; reason: 'notTextPdf' | 'unreadable' }

// 같은 줄로 볼 y 차이 (pt, 경계 포함)
const LINE_TOLERANCE_PT = 2
// 쪽마다 평균 이 글자 수 미만이면 스캔 PDF로 본다
const MIN_CHARS_PER_PAGE = 20
const PDF_HEADER = '%PDF-'

// 기본 로더: pdfjs-dist를 처음 쓸 때만 불러오고 워커는 Vite가 만든 URL로 지정한다
export const defaultPdfLoader: PdfLoader = async (data) => {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const loadingTask = pdfjs.getDocument({ data })
  try {
    return await loadingTask.promise
  } catch (error) {
    // 열기에 실패하면 문서가 없으므로 로딩 작업(워커)을 여기서 해제한다
    await loadingTask.destroy().catch(() => undefined)
    throw error
  }
}

function isTextItem(value: unknown): value is PdfTextItem {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PdfTextItem>
  return typeof candidate.str === 'string' && Array.isArray(candidate.transform)
}

const xOf = (textItem: PdfTextItem): number => textItem.transform[4] ?? 0
const yOf = (textItem: PdfTextItem): number => textItem.transform[5] ?? 0

// 한 쪽의 조각을 y(위→아래)로 줄을 묶고 줄 안은 x 오름차순으로 잇는다
function groupPage(items: readonly PdfTextItem[]): string {
  const visible = items.filter((textItem) => textItem.str.trim() !== '')
  // filter가 새 배열을 돌려주므로 입력을 바꾸지 않고 정렬한다
  const byY = visible.sort((a, b) => yOf(b) - yOf(a))
  const lines: PdfTextItem[][] = []
  for (const textItem of byY) {
    const current = lines.at(-1)
    const anchor = current?.[0]
    if (current && anchor && yOf(anchor) - yOf(textItem) <= LINE_TOLERANCE_PT) {
      current.push(textItem)
    } else {
      lines.push([textItem])
    }
  }
  return lines
    .map((line) =>
      line
        .sort((a, b) => xOf(a) - xOf(b))
        .map((textItem) => textItem.str.trim())
        .join(' '),
    )
    .join('\n')
}

// 쪽마다 조각 배열을 받아 줄 텍스트를 만든다. 쪽 사이는 \n으로 잇는다
export function groupTextItems(pages: readonly (readonly PdfTextItem[])[]): string {
  return pages.map(groupPage).join('\n')
}

function countNonWhitespace(pages: readonly (readonly PdfTextItem[])[]): number {
  return pages.flat().reduce((sum, textItem) => sum + textItem.str.replace(/\s/g, '').length, 0)
}

function hasPdfHeader(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, PDF_HEADER.length))
  return head === PDF_HEADER
}

async function readPages(doc: PdfDocumentLike): Promise<PdfTextItem[][]> {
  const pages: PdfTextItem[][] = []
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber)
    const content = await page.getTextContent()
    pages.push(content.items.filter(isTextItem))
  }
  return pages
}

// 처방전 PDF에서 글자를 꺼낸다. 예외를 던지지 않고 결과 객체로 돌려준다
export async function extractPdfText(
  file: File,
  loader: PdfLoader = defaultPdfLoader,
): Promise<ExtractPdfTextResult> {
  if (file.type !== 'application/pdf') return { ok: false, reason: 'notTextPdf' }
  let doc: PdfDocumentLike | undefined
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!hasPdfHeader(bytes)) return { ok: false, reason: 'notTextPdf' }
    doc = await loader(bytes)
    const pages = await readPages(doc)
    // 쪽이 없는 문서도 1쪽 기준을 적용해 스캔 PDF와 같이 거절한다
    if (countNonWhitespace(pages) < Math.max(pages.length, 1) * MIN_CHARS_PER_PAGE) {
      return { ok: false, reason: 'notTextPdf' }
    }
    return { ok: true, text: groupTextItems(pages), pageCount: pages.length }
  } catch {
    return { ok: false, reason: 'unreadable' }
  } finally {
    // 해제 실패는 결과에 영향을 주지 않는다
    await doc?.destroy?.().catch(() => undefined)
  }
}
