// A4 인쇄 책자 쪽별 e2e(O2): 인쇄 하네스 페이지를 PDF로 찍고 pdfjs로 쪽마다 글자를 뽑아 검사한다.
// CID 글꼴의 한글·태국어는 띄어쓰기·결합 문자로 갈라질 수 있어 공백을 지운 글자로 비교한다(R6)
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { z } from 'zod'
import { type BookletExpect, BookletExpectSchema } from './harness/expect.ts'

const HARNESS = '/e2e/booklet/harness/booklet.html'
const PATIENT_NAME = '홍길동'
const HANGUL = /[가-힣]/

const EXAMPLE_IDS: readonly string[] = z
  .array(z.object({ id: z.string() }))
  .parse(
    JSON.parse(
      readFileSync(join(import.meta.dirname, '../../fixtures/examples/index.json'), 'utf8'),
    ),
  )
  .map((example) => example.id)

const PDFJS_DIR = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))

const squash = (text: string): string => text.replace(/\s+/g, '')

function countOf(haystack: string, needle: string): number {
  return needle === '' ? 0 : haystack.split(needle).length - 1
}

/**
 * 하네스를 인쇄 미디어로 열고 준비 완료(QR 처리)와 글꼴 적재를 기다린 뒤 기대값을 돌려준다.
 * 하네스가 오류를 그리면 그 이유로 실패한다
 */
async function openHarness(page: Page, id: string, name?: string): Promise<BookletExpect> {
  const query = new URLSearchParams({ ex: id, ...(name === undefined ? {} : { name }) })
  await page.emulateMedia({ media: 'print' })
  await page.goto(`${HARNESS}?${query.toString()}`)
  const settled = page.locator('[data-ready], [data-harness-error]')
  await expect(settled).toBeAttached()
  const error = await settled.getAttribute('data-harness-error')
  if (error !== null) throw new Error(`harness error (${id}): ${error}`)
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  const raw = await settled.getAttribute('data-booklet-expect')
  return BookletExpectSchema.parse(JSON.parse(raw ?? 'null'))
}

/** PDF 쪽마다 글자를 뽑아 공백을 지운 문자열 목록으로 돌려준다 */
async function pageTexts(pdf: Uint8Array): Promise<string[]> {
  const task = getDocument({
    data: pdf,
    cMapUrl: `${PDFJS_DIR}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS_DIR}/standard_fonts/`,
  })
  try {
    const doc = await task.promise
    const texts: string[] = []
    for (let n = 1; n <= doc.numPages; n += 1) {
      const content = await (await doc.getPage(n)).getTextContent()
      texts.push(squash(content.items.map((item) => ('str' in item ? item.str : '')).join('')))
    }
    return texts
  } finally {
    await task.destroy()
  }
}

/** 이어 붙인 글자의 위치가 몇 번째 쪽(0부터)에 있는지. 없으면 -1 */
function pageOf(pages: readonly string[], position: number): number {
  if (position < 0) return -1
  let end = 0
  return pages.findIndex((text) => {
    end += text.length
    return position < end
  })
}

/**
 * 장이 가장 많은 예시를 고른다. 장 수가 같으면(현재 예시는 모두 10장) 인쇄 미디어에서
 * 책자 높이가 가장 큰(가장 긴) 예시, 그것도 같으면 앞 예시를 고른다
 */
async function pickLongest(page: Page): Promise<string> {
  let best = { id: '', chapters: -1, height: -1 }
  for (const id of EXAMPLE_IDS) {
    const expected = await openHarness(page, id)
    const chapters = expected.chapterTitles.length
    const height = await page.locator('.booklet').evaluate((element) => element.scrollHeight)
    if (chapters > best.chapters || (chapters === best.chapters && height > best.height)) {
      best = { id, chapters, height }
    }
  }
  return best.id
}

test('A4 PDF: 쪽마다 고지문·119·병동 전화, 장 순서, AI 표시, 한국어 병기, 이름은 1쪽에만', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const id = await pickLongest(page)
  const expected = await openHarness(page, id, PATIENT_NAME)
  expect(expected.qr, 'QR made for the cover').toBe('ok')
  const pdf = await page.pdf({ format: 'A4', printBackground: true })
  await testInfo.attach(`booklet-${id}.pdf`, { body: pdf, contentType: 'application/pdf' })
  const pages = await pageTexts(new Uint8Array(pdf))

  expect(pages.length).toBeGreaterThanOrEqual(3)

  const disclaimer = squash(expected.disclaimer)
  const wardPhone = squash(expected.wardPhone)
  expect(wardPhone).not.toBe('')
  pages.forEach((text, index) => {
    expect(text, `page ${index + 1} disclaimer`).toContain(disclaimer)
    expect(text, `page ${index + 1} 119`).toContain('119')
    expect(text, `page ${index + 1} ward phone`).toContain(wardPhone)
  })

  // 장 제목은 spec §3.2 순서로 나온다. 앞 제목을 찾은 자리 뒤에서 다음 제목을 찾고,
  // 장마다 새 쪽에서 시작하므로(break-before: page) 제목이 나온 쪽 번호가 엄격히 늘어난다
  const all = pages.join('')
  const positions: number[] = []
  for (const title of expected.chapterTitles) {
    const previous = positions.at(-1)
    positions.push(all.indexOf(squash(title), previous === undefined ? 0 : previous + 1))
  }
  const titlePages = positions.map((position) => pageOf(pages, position))
  titlePages.forEach((pageIndex, index) => {
    const chapter = expected.chapterIds[index]
    expect(pageIndex, `chapter ${chapter} found`).toBeGreaterThanOrEqual(0)
    if (index > 0) {
      expect(pageIndex, `chapter ${chapter} on a later page`).toBeGreaterThan(
        titlePages[index - 1] ?? -1,
      )
    }
  })

  // AI 번역 문장마다 배지가 붙는다. 안내문(aiNote)에도 배지 문구가 들어 있어 그 몫을 뺀다
  const badge = squash(expected.aiBadge)
  const note = squash(expected.aiNote)
  const noteHits = countOf(all, note) * countOf(note, badge)
  expect(expected.aiSentenceCount).toBeGreaterThan(0)
  expect(expected.aiSentenceCount).toBeLessThanOrEqual(countOf(all, badge) - noteHits)

  // 질문 쪽·응급 카드 쪽(그 장이 시작하는 쪽)에 한국어 병기가 있다
  for (const chapterId of ['questions', 'emergency']) {
    const startPage = titlePages[expected.chapterIds.indexOf(chapterId)] ?? -1
    expect(startPage, `${chapterId} page`).toBeGreaterThanOrEqual(0)
    expect(pages[startPage] ?? '', `${chapterId} page has Korean`).toMatch(HANGUL)
  }

  // 환자 이름은 1쪽(표지)에만 적힌다
  const namePages = pages.flatMap((text, index) => (text.includes(PATIENT_NAME) ? [index] : []))
  expect(namePages).toEqual([0])
})
