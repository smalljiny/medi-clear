// 확인 화면 아래 [인쇄 · QR 만들기] 버튼과 남은 조건(잠금 문구·데이터 오류 안내).
// 잠금이 풀렸을 때만 버튼을 쓸 수 있고, 잠겨 있으면 남은 조건 목록을 버튼 설명(aria-describedby)으로 잇는다
import { useId } from 'react'
import { strings } from '../strings.ko.ts'

const text = strings.confirmScreen

export interface OutputBarProps {
  /** 출력 잠금 여부(computeLock 결과) */
  readonly locked: boolean
  /** 남은 조건 문구(lockMessages) */
  readonly messages: readonly string[]
  /** 데이터 오류 안내 줄(dataErrorLines). 문장 틀이 없을 때만 있다 */
  readonly dataErrors: readonly string[]
  /** 다시 번역 중이면 결과가 바뀔 수 있으므로 막는다(P-5) */
  readonly busy: boolean
  readonly onOutput: () => void
}

export function OutputBar({ locked, messages, dataErrors, busy, onOutput }: OutputBarProps) {
  const reasonsId = useId()
  return (
    <div className="confirm-screen__output">
      <button
        type="button"
        className="input-screen__build-button"
        disabled={locked || busy}
        aria-describedby={locked ? reasonsId : undefined}
        onClick={onOutput}
      >
        {text.output}
      </button>
      {locked && (
        <div id={reasonsId} className="input-screen__reasons">
          <p>{text.lockTitle}</p>
          <ul>
            {messages.map((message) => (
              <li key={message}>{message}</li>
            ))}
            {dataErrors.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
