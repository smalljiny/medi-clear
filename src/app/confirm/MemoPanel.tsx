// 확인 화면 B 왼쪽 메모 칸. 메모 줄을 고치거나 끝에 더하고, 저장하면 바뀐 줄마다
// recheck(memoLine)을 차례로 적용한다(그 줄을 근거로 쓰는 문장만 확인 전). 재정리는 하지 않는다
import { useEffect, useRef, useState } from 'react'
import { type CheckState, recheck } from '../../check/index.ts'
import { strings } from '../strings.ko.ts'

const text = strings.memoPanel

export interface MemoPanelProps {
  readonly state: CheckState
  readonly onChange: (state: CheckState) => void
  /** 다시 번역 중이면 저장을 막는다(다시 번역 결과에 덮이지 않게, P-5) */
  readonly busy: boolean
}

/** 편집 중 줄 목록과 그 편집을 시작한 메모(밖에서 메모가 바뀌면 다시 맞춘다) */
interface Draft {
  readonly base: string
  readonly lines: readonly string[]
}

function draftOf(memo: string): Draft {
  return { base: memo, lines: memo.split('\n') }
}

/** 원래 줄과 다른 줄, 그 뒤 비어 있지 않은 새 줄을 recheck 차례대로 고른다 */
function changedLines(original: readonly string[], lines: readonly string[]) {
  const edited = lines
    .slice(0, original.length)
    .flatMap((line, index) => (line === original[index] ? [] : [{ line: index, text: line }]))
  const added = lines.slice(original.length).filter((line) => line.trim() !== '')
  // 새 줄은 앞에서 더한 수만큼 밀린 끝 번호로 더한다
  return [...edited, ...added.map((line, at) => ({ line: original.length + at, text: line }))]
}

export function MemoPanel({ state, onChange, busy }: MemoPanelProps) {
  const memo = state.input.memo
  const [draft, setDraft] = useState(() => draftOf(memo))
  // 밖(다시 번역 결과 등)에서 메모가 바뀌면 편집 칸을 새 메모로 맞춘다
  const current = draft.base === memo ? draft : draftOf(memo)
  if (current !== draft) setDraft(current)

  // 저장 뒤 [메모 저장]이 막혀 포커스를 잃지 않도록 첫 저장 줄 칸으로 옮긴다(렌더 뒤 적용)
  const listRef = useRef<HTMLOListElement>(null)
  const [focusLine, setFocusLine] = useState<number | undefined>(undefined)
  useEffect(() => {
    if (focusLine === undefined) return
    listRef.current?.querySelectorAll<HTMLInputElement>('input')[focusLine]?.focus()
    setFocusLine(undefined)
  }, [focusLine])

  const original = memo.split('\n')
  const changes = changedLines(original, current.lines)

  const setLine = (index: number, value: string) =>
    setDraft({
      ...current,
      lines: current.lines.map((line, at) => (at === index ? value : line)),
    })

  const save = () => {
    const next = changes.reduce(
      (acc, change) => recheck(acc, { kind: 'memoLine', ...change }).state,
      state,
    )
    onChange(next)
    setFocusLine(changes[0]?.line)
  }

  return (
    <section className="memo-panel" aria-label={text.title}>
      <h2>{text.title}</h2>
      <ol ref={listRef} className="memo-panel__lines">
        {current.lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 메모 줄 번호가 곧 식별자다(줄은 끝에만 더한다)
          <li key={index}>
            <input
              type="text"
              aria-label={text.line(index + 1)}
              value={line}
              onChange={(event) => setLine(index, event.target.value)}
            />
          </li>
        ))}
      </ol>
      <div className="memo-panel__actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => setDraft({ ...current, lines: [...current.lines, ''] })}
        >
          {text.addLine}
        </button>
        <button type="button" disabled={busy || changes.length === 0} onClick={save}>
          {text.save}
        </button>
        <button type="button" onClick={() => setDraft(draftOf(memo))}>
          {text.reset}
        </button>
      </div>
    </section>
  )
}
