import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// pdfjs-dist 글자 조각 중 이 모듈이 쓰는 부분 (x = transform[4], y = transform[5]).
// width·height는 pdfjs가 주는 조각 폭·글자 높이(쪽 좌표 단위). 없으면 조각 사이를 공백으로 잇는다
export interface PdfTextItem {
  readonly str: string
  readonly transform: readonly number[]
  readonly width?: number
  readonly height?: number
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
// 앞 조각 끝과 다음 조각 시작의 간격이 글자 높이의 이 배수 미만이면 한 낱말로 붙인다(G18).
// 예시 PDF(9pt)에서 낱말 안 간격은 0, 공백 글자 폭은 약 0.31배라 그 사이 값을 쓴다
const JOIN_GAP_RATIO = 0.15
const PDF_HEADER = '%PDF-'
// 이보다 큰 파일은 읽지 않고 unreadable로 거절한다 (처방전은 보통 1~2쪽, 수백 KB)
export const MAX_PDF_BYTES = 20 * 1024 * 1024
// 이 쪽 수까지만 글자를 읽는다. 넘는 쪽은 무시하고 pageCount는 읽은 쪽 수다
export const MAX_PDF_PAGES = 50
// type이 비어 있는 파일(일부 OS·끌어 놓기)도 %PDF- 머리 검사로 넘긴다
const ACCEPTED_TYPES: readonly string[] = ['', 'application/pdf']

// pdfjs getDocument 인자. CMap·표준 글꼴은 빌드 때 vite.config.ts 플러그인이 `<base>pdfjs/` 아래로 복사한다.
// 없으면 글꼴을 품지 않은 한글 CID 글꼴(Adobe-Korea1·UniKS-UCS2-H)을 글자로 옮기지 못한다
export function buildPdfDocumentParams(
  data: Uint8Array,
  baseUrl: string = import.meta.env.BASE_URL,
) {
  return {
    data,
    cMapUrl: `${baseUrl}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${baseUrl}pdfjs/standard_fonts/`,
    isEvalSupported: false,
    enableXfa: false,
  }
}

// 기본 로더: pdfjs-dist를 처음 쓸 때만 불러오고 워커는 Vite가 만든 URL로 지정한다
export const defaultPdfLoader: PdfLoader = async (data) => {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const loadingTask = pdfjs.getDocument(buildPdfDocumentParams(data))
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

const isPositiveFinite = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

// 조각의 글자 높이: height가 양의 유한수면 그 값, 아니면 글자 크기(|transform[3]|). 모르면 0
function glyphHeightOf(textItem: PdfTextItem): number {
  if (isPositiveFinite(textItem.height)) return textItem.height
  const scale = Math.abs(textItem.transform[3] ?? 0)
  return isPositiveFinite(scale) ? scale : 0
}

// 이웃한 두 조각 사이에 넣을 글자. 조각 글꼴 때문에 한 낱말이 여러 조각으로 쪼개지므로(G18)
// 간격이 좁으면 붙이고, 폭·높이를 몰라 간격을 잴 수 없으면 예전처럼 공백을 넣는다.
// 조각이 맞닿은 쪽에 공백을 품고 있으면(폭에 공백이 들어 있음) 자른 뒤에도 공백 한 칸을 남긴다.
// 기준 높이는 두 조각 중 큰 값을 쓴다(작은 첨자 옆 본문 글자처럼 크기가 섞여도 본문 기준으로 판단)
function separatorBetween(previous: PdfTextItem, next: PdfTextItem): '' | ' ' {
  if (/\s$/.test(previous.str) || /^\s/.test(next.str)) return ' '
  const { width } = previous
  if (width === undefined || !Number.isFinite(width)) return ' '
  const height = Math.max(glyphHeightOf(previous), glyphHeightOf(next))
  if (height === 0) return ' '
  const gap = xOf(next) - (xOf(previous) + width)
  return gap < height * JOIN_GAP_RATIO ? '' : ' '
}

// x 오름차순으로 정렬된 한 줄의 조각을 잇는다. 조각 앞뒤 공백은 잘라 낸다
function joinLine(line: readonly PdfTextItem[]): string {
  return line.reduce((text, textItem, index) => {
    const previous = line[index - 1]
    const separator = previous === undefined ? '' : separatorBetween(previous, textItem)
    return `${text}${separator}${textItem.str.trim()}`
  }, '')
}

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
  return lines.map((line) => joinLine(line.sort((a, b) => xOf(a) - xOf(b)))).join('\n')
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
  const lastPage = Math.min(doc.numPages, MAX_PDF_PAGES)
  for (let pageNumber = 1; pageNumber <= lastPage; pageNumber += 1) {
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
  if (!ACCEPTED_TYPES.includes(file.type)) return { ok: false, reason: 'notTextPdf' }
  if (file.size > MAX_PDF_BYTES) return { ok: false, reason: 'unreadable' }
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
