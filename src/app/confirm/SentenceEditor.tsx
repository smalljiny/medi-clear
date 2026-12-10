// 확인 표 줄 안 [고치기] 편집기: 문장 글자와 근거 메모 줄(현재 메모 줄 목록 체크박스).
// Esc·[취소]는 바꾼 것을 버리고 닫는다
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import type { Change } from '../../check/index.ts'
import type { Sentence } from '../../domain/index.ts'
import { strings } from '../strings.ko.ts'
import { memoEvidenceLines } from './model.ts'

const text = strings.confirmTable

/** 저장할 편집 내용(recheck sentence 변경의 글자·근거 줄). 근거 줄은 처음과 달라졌을 때만 담는다 */
export type SentenceEdit = Pick<Extract<Change, { kind: 'sentence' }>, 'ko' | 'evidenceLines'>

interface SentenceEditorProps {
  readonly sentence: Sentence
  readonly memo: string
  readonly busy: boolean
  readonly onSave: (edit: SentenceEdit) => void
  readonly onCancel: () => void
}

function sameLines(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index])
}

export function SentenceEditor({ sentence, memo, busy, onSave, onCancel }: SentenceEditorProps) {
  const koId = useId()
  const koRef = useRef<HTMLTextAreaElement>(null)
  // 열리면 글자 칸으로 포커스를 옮긴다(키보드로 [고치기]를 눌러도 바로 고칠 수 있게)
  useEffect(() => {
    koRef.current?.focus()
  }, [])
  const [ko, setKo] = useState(sentence.ko)
  const [lines, setLines] = useState(() => memoEvidenceLines(sentence))
  const memoLines = memo.split('\n')

  const toggle = (line: number) =>
    setLines((previous) =>
      previous.includes(line)
        ? previous.filter((entry) => entry !== line)
        : [...previous, line].sort((a, b) => a - b),
    )

  const save = () => {
    const changed = !sameLines(lines, memoEvidenceLines(sentence))
    onSave(changed ? { ko, evidenceLines: lines } : { ko })
  }

  // Esc는 편집 취소(바깥 줄 키 처리로 올라가지 않게 막는다)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onCancel()
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc를 편집기 안 모든 칸에서 받으려고 감싼다
    <div className="sentence-editor" onKeyDown={onKeyDown}>
      <label htmlFor={koId}>{text.editKo}</label>
      <textarea
        id={koId}
        ref={koRef}
        className="sentence-editor__ko"
        value={ko}
        onChange={(event) => setKo(event.target.value)}
      />
      <fieldset className="sentence-editor__lines">
        <legend>{text.editEvidence}</legend>
        {memoLines.map((lineText, line) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 메모 줄 번호가 곧 식별자다(같은 줄 번호는 하나뿐)
          <label key={line} className="sentence-editor__line">
            <input type="checkbox" checked={lines.includes(line)} onChange={() => toggle(line)} />
            {strings.confirm.evidenceMemo(String(line + 1), lineText)}
          </label>
        ))}
      </fieldset>
      <div className="sentence-editor__actions">
        <button type="button" onClick={save} disabled={busy || ko.trim() === ''}>
          {text.save}
        </button>
        <button type="button" onClick={onCancel}>
          {text.cancel}
        </button>
      </div>
    </div>
  )
}
