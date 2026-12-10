import { type SyntheticEvent, useRef, useState } from 'react'
import { strings } from '../strings.ko.ts'

interface MemoEditorProps {
  readonly value: string
  readonly onChange: (value: string) => void
}

// 커서 위치(selectionStart) 앞의 줄바꿈 수로 1부터 세는 줄 번호를 구한다
function lineAt(text: string, position: number): number {
  return text.slice(0, position).split('\n').length
}

/** 줄 번호 칸이 붙은 교육 메모 편집기. 값은 부모가 가진다 */
export function MemoEditor({ value, onChange }: MemoEditorProps) {
  const linesRef = useRef<HTMLDivElement>(null)
  const [cursorLine, setCursorLine] = useState(1)
  // 빈 줄도 한 줄로 센다
  const lineCount = value.split('\n').length
  const currentLine = Math.min(cursorLine, lineCount)

  const trackCursor = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    const textarea = event.currentTarget
    setCursorLine(lineAt(textarea.value, textarea.selectionStart))
  }

  // 줄 번호 목록을 textarea 스크롤만큼 위로 옮긴다. scrollTop을 맞추는 방식은 가로 스크롤바
  // 높이만큼 줄 번호 칸이 덜 내려가 맨 아래 줄이 어긋나므로 transform으로 옮긴다
  const syncScroll = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    if (linesRef.current) {
      linesRef.current.style.transform = `translateY(-${event.currentTarget.scrollTop}px)`
    }
  }

  return (
    <div className="memo-editor">
      <div className="memo-editor__gutter" aria-hidden="true">
        <div className="memo-editor__lines" ref={linesRef}>
          {Array.from({ length: lineCount }, (_, index) => {
            const line = index + 1
            const className =
              line === currentLine
                ? 'memo-editor__line memo-editor__line--current'
                : 'memo-editor__line'
            return (
              <div key={line} className={className}>
                {line}
              </div>
            )
          })}
        </div>
      </div>
      <textarea
        className="memo-editor__text"
        aria-label={strings.inputControls.memoLabel}
        wrap="off"
        value={value}
        onChange={(event) => {
          onChange(event.currentTarget.value)
          trackCursor(event)
        }}
        onScroll={syncScroll}
        onSelect={trackCursor}
        onKeyUp={trackCursor}
        onClick={trackCursor}
      />
    </div>
  )
}
