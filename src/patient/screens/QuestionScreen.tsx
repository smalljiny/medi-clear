// 질문 만들기 화면(spec §3.5-2, FR-15): 책자 언어로 쓴 질문을 /api/question으로 한국어로 옮겨
// 큰 글자로 보이고(원문은 그 아래), 휴대폰(localStorage)에만 최근 20개를 저장한다.
// 오프라인이면 요청하지 않고, 실패하면 다시 요청하지 않는다. 두 경우 모두 입력을 지키고 안내와 1345 전화를 보인다
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { fixedText } from '../../booklet/viewLookup.ts'
import type { BookletView } from '../../booklet/viewTypes.ts'
import type { PhraseData } from '../../phrases/load.ts'
import type { LanguageFile } from '../../phrases/schema.ts'
import { callApi } from '../../pipeline/aiClient.ts'
import {
  type QuestionRequest,
  QuestionRequestSchema,
  QuestionResponseSchema,
} from '../questionContract.ts'
import {
  addQuestion,
  bookletIdOf,
  loadQuestions,
  type SavedQuestion,
  saveQuestions,
} from '../storage.ts'
import { findChapter } from './chapters.ts'
import { ScreenFrame } from './ScreenFrame.tsx'
import { TelLink } from './TelLink.tsx'

export interface QuestionScreenProps {
  readonly view: BookletView
  readonly phrases: PhraseData
  /** 책자 id(SHA-256 앞 8자리)를 만들 주소 해시 */
  readonly hash: string
  /** 메뉴 문구(h1, 입력 칸 이름) */
  readonly heading: string
}

const QUESTION_PATH = '/api/question'
const SUGGESTION_KEYS = ['q1', 'q2', 'q3'] as const
// 도움 전화 장에 1345 줄이 없을 때도 외국인종합안내센터 버튼은 남긴다
const FALLBACK_HELP_TEL = '1345'

type Outcome =
  | { readonly kind: 'idle' }
  | { readonly kind: 'pending' }
  | { readonly kind: 'done'; readonly question: SavedQuestion }
  | { readonly kind: 'failed' }

// 저장 상태. id가 undefined면 구하는 중, null이면 구할 수 없음(이때는 저장 없이 화면에서만 보인다)
interface QuestionStore {
  readonly id: string | null | undefined
  readonly list: readonly SavedQuestion[]
}

// 해시로 책자 id를 구해 저장된 목록을 읽는다. id를 구하기 전에 더한 질문은 읽은 목록 뒤에 붙여 저장한다
function useSavedQuestions(hash: string) {
  const [store, setStore] = useState<QuestionStore>({ id: undefined, list: [] })
  // 같은 틱에 두 변경이 와도 앞 변경을 잃지 않도록 최신 상태를 ref로도 둔다
  const storeRef = useRef(store)

  const replaceStore = useCallback((next: QuestionStore) => {
    storeRef.current = next
    setStore(next)
  }, [])

  useEffect(() => {
    let alive = true
    // 해시가 바뀌면 이전 책자의 목록·id를 버린다(다른 책자 키에 섞여 저장되지 않게)
    replaceStore({ id: undefined, list: [] })
    bookletIdOf(hash).then(
      (id) => {
        if (!alive) return
        const added = storeRef.current.list
        const list = added.reduce(addQuestion, loadQuestions(id))
        replaceStore({ id, list })
        if (added.length > 0) saveQuestions(id, list)
      },
      () => {
        // 보안 컨텍스트가 아니어서 crypto.subtle이 없는 경우 등
        if (alive) replaceStore({ ...storeRef.current, id: null })
      },
    )
    return () => {
      alive = false
    }
  }, [hash, replaceStore])

  const add = useCallback(
    (question: SavedQuestion) => {
      const current = storeRef.current
      const next = { ...current, list: addQuestion(current.list, question) }
      replaceStore(next)
      // 저장에 실패해도 화면의 목록은 유지한다
      if (typeof current.id === 'string') saveQuestions(current.id, next.list)
    },
    [replaceStore],
  )

  return { list: store.list, add }
}

// 검증한 질문 하나를 한국어로 옮긴다. 재시도하지 않고, 실패나 빈 번역이면 undefined
async function requestKorean(request: QuestionRequest): Promise<SavedQuestion | undefined> {
  const result = await callApi(QUESTION_PATH, request, QuestionResponseSchema, { retries: 0 })
  if (!result.ok || result.data.ko.trim() === '') return undefined
  return { text: request.text, ko: result.data.ko }
}

// 책자 언어 문구(필수 fixed 키라 문장 데이터 검증에서 빠질 수 없다)
const label = (file: LanguageFile, path: string): string => fixedText(file, path) ?? ''

export function QuestionScreen({ view, phrases, hash, heading }: QuestionScreenProps) {
  const file = phrases.languages[view.lang]
  const [text, setText] = useState('')
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' })
  const saved = useSavedQuestions(hash)
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  const submit = async () => {
    if (outcome.kind === 'pending') return
    // 빈 글·공백뿐인 글·500자 초과는 요청하지 않는다(안내 없이 그대로 둔다)
    const request = QuestionRequestSchema.safeParse({ lang: view.lang, text })
    if (!request.success) return
    // 오프라인이면 요청하지 않고 바로 안내한다
    if (!navigator.onLine) {
      setOutcome({ kind: 'failed' })
      return
    }
    setOutcome({ kind: 'pending' })
    // callApi는 예외를 던지지 않지만, 약속이 깨져도 버튼이 꺼진 채 남지 않게 실패로 본다
    const question = await requestKorean(request.data).catch(() => undefined)
    if (!aliveRef.current) return
    if (question === undefined) {
      setOutcome({ kind: 'failed' })
      return
    }
    setOutcome({ kind: 'done', question })
    saved.add(question)
  }

  const toKorean = label(file, 'patient.toKorean')
  const helpLine = findChapter(view, 'help')?.lines.find((line) => line.id === '1345')
  return (
    <ScreenFrame title={heading} className="patient-question">
      <ul className="patient-question__suggestions">
        {SUGGESTION_KEYS.map((key) => {
          const suggestion = label(file, `questions.${key}`)
          return (
            <li key={key}>
              <button type="button" className="patient-card" onClick={() => setText(suggestion)}>
                {suggestion}
              </button>
            </li>
          )
        })}
      </ul>
      <textarea
        className="patient-question__input"
        aria-label={heading}
        value={text}
        rows={4}
        onChange={(event) => setText(event.target.value)}
      />
      <button
        type="button"
        className="patient-card patient-question__submit"
        disabled={outcome.kind === 'pending'}
        aria-busy={outcome.kind === 'pending'}
        onClick={submit}
      >
        {toKorean}
      </button>
      {outcome.kind === 'failed' && (
        <FailureNotice
          message={label(file, 'patient.offline')}
          tel={helpLine?.tel ?? FALLBACK_HELP_TEL}
          telLabel={helpLine?.name ?? label(file, 'help.1345.name')}
        />
      )}
      {outcome.kind === 'done' && (
        <section className="patient-question__result" aria-label={toKorean} aria-live="polite">
          <QuestionPair question={outcome.question} aiBadge={view.labels.aiBadge} />
        </section>
      )}
      <SavedList
        title={label(file, 'chapters.questions')}
        list={saved.list}
        aiBadge={view.labels.aiBadge}
      />
    </ScreenFrame>
  )
}

function FailureNotice({
  message,
  tel,
  telLabel,
}: {
  readonly message: string
  readonly tel: string
  readonly telLabel: string
}) {
  return (
    <div className="patient-question__failure">
      <p role="alert">{message}</p>
      <TelLink tel={tel} label={telLabel} />
    </div>
  )
}

// 한국어(큰 글자)를 먼저, 원문을 그 아래에 둔다
function QuestionPair({
  question,
  aiBadge,
}: {
  readonly question: SavedQuestion
  readonly aiBadge: string
}) {
  return (
    <>
      <p className="patient-question__ko" lang="ko">
        {question.ko}
      </p>
      <p className="patient-question__original">{question.text}</p>
      <p>
        <span className="patient-ai-badge patient-question__ai">{aiBadge}</span>
      </p>
    </>
  )
}

interface SavedListProps {
  readonly title: string
  readonly list: readonly SavedQuestion[]
  readonly aiBadge: string
}

// 저장한 질문 목록(최근 질문이 위). 비어 있으면 보이지 않는다
function SavedList({ title, list, aiBadge }: SavedListProps) {
  const titleId = useId()
  if (list.length === 0) return null
  const latestFirst = [...list].reverse()
  return (
    <section className="patient-question__saved" aria-labelledby={titleId}>
      <h2 id={titleId}>{title}</h2>
      <ul>
        {latestFirst.map((question, index) => (
          // 목록은 끝에만 더해지고 같은 질문이 두 번 있을 수 있어 위치를 키로 쓴다
          // biome-ignore lint/suspicious/noArrayIndexKey: 같은 질문이 두 번 저장될 수 있다
          <li key={list.length - index}>
            <QuestionPair question={question} aiBadge={aiBadge} />
          </li>
        ))}
      </ul>
    </section>
  )
}
