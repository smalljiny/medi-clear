// 확인 화면 B의 뺀 문장 목록. 기본은 접혀 있고, [되돌리기]는 recheck(restore)로 문장을 표에 다시 넣는다.
// 다시 번역 중에는 [되돌리기]를 막는다(P-5)
import { useEffect, useId, useRef, useState } from 'react'
import { type CheckState, recheck } from '../../check/index.ts'
import type { Sentence } from '../../domain/index.ts'
import { strings } from '../strings.ko.ts'
import { evidenceLabel } from './model.ts'

const text = strings.removedList

export interface RemovedListProps {
  readonly state: CheckState
  readonly onChange: (state: CheckState) => void
  /** 다시 번역 중이면 [되돌리기]를 막는다(P-5). 빠뜨리지 않도록 필수로 받는다 */
  readonly busy: boolean
}

// 뺀 순서대로, 문장 목록에 있는 것만
function removedSentences(state: CheckState): Sentence[] {
  return state.removed.flatMap((entry) => {
    const sentence = state.sentences.find((candidate) => candidate.id === entry.id)
    return sentence === undefined ? [] : [sentence]
  })
}

/**
 * [되돌리기] 뒤 포커스 대상: 다음 항목, 없으면 앞 항목의 문장 id. 둘 다 없으면 null(펼침 버튼).
 * 되돌린 항목이 목록에서 빠지므로 버튼이 사라져도 포커스를 잃지 않게 한다
 */
function nextFocus(removed: readonly Sentence[], id: string): string | null {
  const at = removed.findIndex((sentence) => sentence.id === id)
  return removed[at + 1]?.id ?? removed[at - 1]?.id ?? null
}

export function RemovedList({ state, onChange, busy }: RemovedListProps) {
  const [open, setOpen] = useState(false)
  const baseId = useId()
  const toggleId = `${baseId}-toggle`
  const panelId = `${baseId}-panel`
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // 렌더 뒤 옮길 포커스(undefined: 없음, null: 펼침 버튼, 문자열: 그 문장의 [되돌리기])
  const [focusTarget, setFocusTarget] = useState<string | null | undefined>(undefined)
  const removed = removedSentences(state)

  useEffect(() => {
    if (focusTarget === undefined) return
    const button =
      focusTarget === null
        ? toggleRef.current
        : panelRef.current?.querySelector<HTMLButtonElement>(
            `li[data-sentence-id="${CSS.escape(focusTarget)}"] button`,
          )
    button?.focus()
    setFocusTarget(undefined)
  }, [focusTarget])

  const restore = (id: string) => {
    setFocusTarget(nextFocus(removed, id))
    onChange(recheck(state, { kind: 'restore', id }).state)
  }

  return (
    <section className="removed-list">
      <button
        ref={toggleRef}
        id={toggleId}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((previous) => !previous)}
      >
        {text.toggle(removed.length)}
      </button>
      {open && (
        // 펼치면 늘 그리는 영역(빈 목록 안내도 여기에 둔다)이라 aria-controls가 늘 가리킬 수 있다
        <div id={panelId} ref={panelRef} className="removed-list__panel">
          {removed.length === 0 ? (
            <p>{text.empty}</p>
          ) : (
            <ul aria-labelledby={toggleId} className="removed-list__items">
              {removed.map((sentence) => {
                const koId = `${baseId}-${sentence.id}-ko`
                return (
                  <li key={sentence.id} data-sentence-id={sentence.id}>
                    <span id={koId} className="removed-list__ko">
                      {sentence.ko}
                    </span>
                    <span className="removed-list__evidence">
                      {evidenceLabel(sentence, state.input).text}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      aria-describedby={koId}
                      onClick={() => restore(sentence.id)}
                    >
                      {text.restore}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
