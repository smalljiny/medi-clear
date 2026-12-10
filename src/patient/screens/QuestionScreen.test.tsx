// 질문 만들기 화면 테스트: 추천 질문 3개, [한국어로] 요청(재시도 없음)과 결과 표시,
// 휴대폰 저장(20개 상한·다시 열면 복원), 오프라인·오류 5종에서 입력 유지와 안내·1345 전화
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmAll } from '../../../fixtures/booklet/confirmAll.ts'
import { loadClean } from '../../../fixtures/examples/checkFixtures.ts'
import { type BookletPayload, toPayload } from '../../booklet/payload.ts'
import { buildView } from '../../booklet/view.ts'
import { fixedText } from '../../booklet/viewLookup.ts'
import type { BookletView } from '../../booklet/viewTypes.ts'
import type { Lang } from '../../domain/index.ts'
import { loadPhrases, type PhraseData } from '../../phrases/load.ts'
import { type ApiErrorKind, callApi } from '../../pipeline/aiClient.ts'
import { QuestionResponseSchema } from '../questionContract.ts'
import { bookletIdOf, questionsStorageKey } from '../storage.ts'
import { QuestionScreen } from './QuestionScreen.tsx'

vi.mock('../../pipeline/aiClient.ts', () => ({ callApi: vi.fn() }))

const callApiMock = vi.mocked(callApi)

function realPhrases(): PhraseData {
  const loaded = loadPhrases()
  if (!loaded.ok) throw new Error('번들 문장 데이터가 깨졌다')
  return loaded.data
}

const PHRASES = realPhrases()
const HASH = '#question-test-hash'
const HEADING = 'Write a question'

function viewFor(lang: Lang): BookletView {
  const source: BookletPayload = { ...toPayload(confirmAll(loadClean('ex01'))), lang }
  const built = buildView(source, PHRASES)
  if (!built.ok) throw new Error(`뷰를 만들 수 없다: ${built.missing.join(',')}`)
  return built.view
}

const VIEW = viewFor('en')

function fixed(path: string, lang: Lang = 'en'): string {
  const value = fixedText(PHRASES.languages[lang], path)
  if (value === undefined) throw new Error(`fixed.${path} 없음`)
  return value
}

function renderScreen(view: BookletView = VIEW, hash: string = HASH) {
  return render(<QuestionScreen view={view} phrases={PHRASES} hash={hash} heading={HEADING} />)
}

const input = (): HTMLTextAreaElement => screen.getByRole('textbox', { name: HEADING })
const toKoreanButton = (): HTMLElement =>
  screen.getByRole('button', { name: fixed('patient.toKorean') })

function typeQuestion(text: string): void {
  fireEvent.change(input(), { target: { value: text } })
}

function succeedWith(ko: string): void {
  callApiMock.mockResolvedValueOnce({ ok: true, data: { ko } })
}

// 방금 옮긴 결과 영역(저장 목록에도 같은 질문이 보이므로 결과는 이 영역 안에서 찾는다)
const resultRegion = (): Promise<HTMLElement> =>
  screen.findByRole('region', { name: fixed('patient.toKorean') })

async function translate(text: string, ko: string): Promise<void> {
  succeedWith(ko)
  typeQuestion(text)
  fireEvent.click(toKoreanButton())
  await within(await resultRegion()).findByText(ko)
}

function storedQuestions(id: string): unknown {
  const raw = localStorage.getItem(questionsStorageKey(id))
  return raw === null ? null : JSON.parse(raw)
}

beforeEach(() => {
  callApiMock.mockReset()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('QuestionScreen 제목', () => {
  it('main 안 h1에 메뉴 문구를 보이고 열릴 때 초점을 옮긴다', () => {
    renderScreen()
    const heading = screen.getByRole('heading', { level: 1, name: HEADING })
    expect(heading.closest('main')).toHaveClass('patient-screen')
    expect(heading).toHaveFocus()
  })
})

describe('QuestionScreen 추천 질문', () => {
  it('책자 언어의 추천 질문 3개를 버튼으로 보인다', () => {
    renderScreen()
    for (const key of ['q1', 'q2', 'q3']) {
      expect(screen.getByRole('button', { name: fixed(`questions.${key}`) })).toBeInTheDocument()
    }
  })

  it('추천 질문을 누르면 입력 칸에 그 문장이 채워진다', () => {
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: fixed('questions.q2') }))
    expect(input()).toHaveValue(fixed('questions.q2'))
  })

  it('다른 책자 언어(vi)에서는 그 언어의 추천 질문과 버튼 문구를 쓴다', () => {
    renderScreen(viewFor('vi'))
    expect(screen.getByRole('button', { name: fixed('questions.q1', 'vi') })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: fixed('patient.toKorean', 'vi') })).toBeVisible()
  })
})

describe('QuestionScreen 한국어로 옮기기', () => {
  it('[한국어로]는 책자 언어와 입력 글로 /api/question을 재시도 없이 한 번 부른다', async () => {
    succeedWith('제 주된 문제는 무엇인가요?')
    renderScreen()
    typeQuestion('What is my main problem?')
    fireEvent.click(toKoreanButton())

    await within(await resultRegion()).findByText('제 주된 문제는 무엇인가요?')
    expect(callApiMock).toHaveBeenCalledTimes(1)
    expect(callApiMock).toHaveBeenCalledWith(
      '/api/question',
      { lang: 'en', text: 'What is my main problem?' },
      QuestionResponseSchema,
      { retries: 0 },
    )
  })

  it('결과 한국어를 큰 글자 요소(lang=ko)로 보이고 그 아래에 원문과 AI 번역 표시를 둔다', async () => {
    renderScreen()
    await translate('Can I take a shower?', '샤워해도 되나요?')

    const result = await resultRegion()
    const ko = within(result).getByText('샤워해도 되나요?')
    expect(ko).toHaveClass('patient-question__ko')
    expect(ko).toHaveAttribute('lang', 'ko')
    const original = within(result).getByText('Can I take a shower?')
    // 원문은 한국어 다음(아래)에 온다
    expect(ko.compareDocumentPosition(original) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(result).getByText(fixed('aiBadge'))).toBeInTheDocument()
  })

  it('한국어 결과 클래스의 글자 크기는 28px 이상이다', () => {
    // jsdom 환경의 URL은 fs가 받지 않아 디렉터리 경로로 읽는다
    const css = readFileSync(join(import.meta.dirname, '../patient.css'), 'utf8')
    const rule = /\.patient-question__ko\s*\{([^}]*)\}/.exec(css)
    const size = /font-size:\s*(\d+)px/.exec(rule?.[1] ?? '')
    expect(Number(size?.[1])).toBeGreaterThanOrEqual(28)
  })

  it.each([
    ['빈 글', ''],
    ['공백뿐인 글', '   \n '],
  ])('%s이면 요청하지 않는다', (_label, text) => {
    renderScreen()
    typeQuestion(text)
    fireEvent.click(toKoreanButton())
    expect(callApiMock).not.toHaveBeenCalled()
  })

  it('500자를 넘는 글이면 요청하지 않는다', () => {
    renderScreen()
    typeQuestion('a'.repeat(501))
    fireEvent.click(toKoreanButton())
    expect(callApiMock).not.toHaveBeenCalled()
  })

  it('응답을 기다리는 동안 버튼을 다시 눌러도 두 번 요청하지 않는다', async () => {
    renderScreen()
    succeedWith('질문')
    typeQuestion('Question?')
    fireEvent.click(toKoreanButton())
    fireEvent.click(toKoreanButton())
    await within(await resultRegion()).findByText('질문')
    expect(callApiMock).toHaveBeenCalledTimes(1)
  })
})

describe('QuestionScreen 휴대폰 저장', () => {
  it('성공한 질문을 mediclear.questions.<id>에 원문과 한국어로 저장한다', async () => {
    const id = await bookletIdOf(HASH)
    renderScreen()
    await translate('Can I eat?', '먹어도 되나요?')

    await waitFor(() =>
      expect(storedQuestions(id)).toEqual([{ text: 'Can I eat?', ko: '먹어도 되나요?' }]),
    )
  })

  it('저장 목록은 20개까지이고 21번째를 저장하면 가장 오래된 것을 지운다', async () => {
    const id = await bookletIdOf(HASH)
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      text: `Old ${index}`,
      ko: `예전 ${index}`,
    }))
    localStorage.setItem(questionsStorageKey(id), JSON.stringify(twenty))
    renderScreen()
    await screen.findByText('예전 19')
    await translate('New question', '새 질문')

    await waitFor(() => {
      const stored = storedQuestions(id) as { text: string }[]
      expect(stored).toHaveLength(20)
      expect(stored[0]?.text).toBe('Old 1')
      expect(stored[19]?.text).toBe('New question')
    })
    expect(screen.queryByText('예전 0')).not.toBeInTheDocument()
  })

  it('화면을 새로 열면 저장한 질문 목록을 다시 보인다', async () => {
    const { unmount } = renderScreen()
    await translate('Can I walk?', '걸어도 되나요?')
    unmount()

    renderScreen()
    const list = await screen.findByRole('region', { name: fixed('chapters.questions') })
    expect(within(list).getByText('걸어도 되나요?')).toBeInTheDocument()
    expect(within(list).getByText('Can I walk?')).toBeInTheDocument()
  })

  it('저장 목록은 최근 질문을 위에 보인다', async () => {
    const id = await bookletIdOf(HASH)
    const saved = [
      { text: 'First', ko: '첫째' },
      { text: 'Second', ko: '둘째' },
    ]
    localStorage.setItem(questionsStorageKey(id), JSON.stringify(saved))
    renderScreen()
    const list = await screen.findByRole('region', { name: fixed('chapters.questions') })
    const items = within(list).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('둘째')
    expect(items[1]).toHaveTextContent('첫째')
  })

  it('저장 목록이 비면 목록 영역을 보이지 않는다', async () => {
    renderScreen()
    await waitFor(() => expect(callApiMock).not.toHaveBeenCalled())
    expect(
      screen.queryByRole('region', { name: fixed('chapters.questions') }),
    ).not.toBeInTheDocument()
  })

  it('책자 id를 구할 수 없으면 저장 없이 화면에서만 결과를 보인다', async () => {
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('no subtle'))
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    renderScreen()
    await translate('Can I run?', '뛰어도 되나요?')

    expect(setItem).not.toHaveBeenCalled()
    const list = screen.getByRole('region', { name: fixed('chapters.questions') })
    expect(within(list).getByText('뛰어도 되나요?')).toBeInTheDocument()
  })

  it('localStorage 쓰기가 실패해도 결과와 목록은 화면에 보인다', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    renderScreen()
    await translate('Can I swim?', '수영해도 되나요?')

    const list = screen.getByRole('region', { name: fixed('chapters.questions') })
    expect(within(list).getByText('수영해도 되나요?')).toBeInTheDocument()
  })
})

describe('QuestionScreen 실패·오프라인', () => {
  function expectFailureNotice(): void {
    expect(screen.getByRole('alert')).toHaveTextContent(fixed('patient.offline'))
    const tel = screen.getAllByRole('link').find((link) => link.getAttribute('href') === 'tel:1345')
    expect(tel).toBeDefined()
  }

  it('navigator.onLine이 false면 요청하지 않고 입력을 지키며 안내와 1345 전화를 보인다', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    renderScreen()
    typeQuestion('Is this okay?')
    fireEvent.click(toKoreanButton())

    expect(callApiMock).not.toHaveBeenCalled()
    expect(input()).toHaveValue('Is this okay?')
    expectFailureNotice()
  })

  const KINDS: readonly ApiErrorKind[] = [
    'badRequest',
    'rateLimited',
    'aiFailed',
    'timeout',
    'network',
  ]

  it.each(KINDS)(
    '%s 오류면 입력을 지키고 안내와 1345 전화를 보이며 다시 요청하지 않는다',
    async (kind) => {
      callApiMock.mockResolvedValue({ ok: false, error: { kind } })
      renderScreen()
      typeQuestion('Is this okay?')
      fireEvent.click(toKoreanButton())

      await screen.findByRole('alert')
      expect(input()).toHaveValue('Is this okay?')
      expectFailureNotice()
      expect(callApiMock).toHaveBeenCalledTimes(1)
      expect(document.querySelector('.patient-question__ko')).toBeNull()
    },
  )

  it('응답의 한국어가 비어 있으면 실패로 보고 저장하지 않는다', async () => {
    succeedWith('  ')
    renderScreen()
    typeQuestion('Blank?')
    fireEvent.click(toKoreanButton())

    await screen.findByRole('alert')
    expect(input()).toHaveValue('Blank?')
    expect(
      screen.queryByRole('region', { name: fixed('chapters.questions') }),
    ).not.toBeInTheDocument()
  })

  it('응답 전에 화면을 닫으면 결과를 저장하지 않는다', async () => {
    let resolve: (value: Awaited<ReturnType<typeof callApi>>) => void = () => undefined
    callApiMock.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done
      }),
    )
    // 책자 id를 먼저 구해 두어야 aliveRef 검사가 없을 때 실제로 저장이 일어난다
    const id = await bookletIdOf(HASH)
    localStorage.setItem(questionsStorageKey(id), JSON.stringify([{ text: 'Old?', ko: '예전?' }]))
    const { unmount } = renderScreen()
    await screen.findByText('예전?')
    typeQuestion('Closing?')
    fireEvent.click(toKoreanButton())
    await waitFor(() => expect(callApiMock).toHaveBeenCalledTimes(1))
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    unmount()

    resolve({ ok: true, data: { ko: '닫나요?' } })
    // 응답 뒤 처리(마이크로태스크)를 모두 흘려보낸 뒤 확인한다
    await new Promise((done) => setTimeout(done, 0))
    expect(setItem).not.toHaveBeenCalled()
  })

  it('실패 뒤 다시 성공하면 안내를 지운다', async () => {
    callApiMock.mockResolvedValueOnce({ ok: false, error: { kind: 'network' } })
    renderScreen()
    typeQuestion('Again?')
    fireEvent.click(toKoreanButton())
    await screen.findByRole('alert')

    succeedWith('다시요?')
    fireEvent.click(toKoreanButton())
    await within(await resultRegion()).findByText('다시요?')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
