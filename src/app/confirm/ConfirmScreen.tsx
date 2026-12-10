// 확인 화면 B: 상단 고정 요약, 데이터 오류 안내, 왼쪽 메모 칸, 가운데 문장 표·약 표·뺀 문장,
// 아래 병동 전화와 [인쇄 · QR 만들기]. 잠금 판정은 렌더마다 한 번 계산해 모든 부분에 넘기고,
// 다시 번역 상태도 하나를 만들어 함께 써서 도는 동안 모든 편집을 막는다(P-5)
import { useEffect, useMemo, useRef, useState } from 'react'
import { type CheckState, computeLock } from '../../check/index.ts'
import type { LoadPhrasesResult } from '../../phrases/index.ts'
import { strings } from '../strings.ko.ts'
import { savePrefs } from '../usePrefs.ts'
import { ConfirmTable } from './ConfirmTable.tsx'
import { MedTable } from './MedTable.tsx'
import { MemoPanel } from './MemoPanel.tsx'
import { dataErrorLines, lockMessages, summarize } from './model.ts'
import { OutputBar } from './OutputBar.tsx'
import { RemovedList } from './RemovedList.tsx'
import { type RetrySentenceFn, useRetranslate } from './useRetranslate.ts'
import { WardPhoneField } from './WardPhoneField.tsx'

const text = strings.confirmScreen

export interface ConfirmScreenProps {
  readonly state: CheckState
  /** 바뀐 state를 통째로 넘긴다(App은 updateRun으로 반영한다) */
  readonly onChange: (state: CheckState) => void
  /** [인쇄 · QR 만들기]를 누르면 부른다(App은 goOutput) */
  readonly onOutput: () => void
  /** 처방 원문(rx.sourceText). 약 표 옆에 보인다 */
  readonly sourceText?: string
  /** 다시 번역 함수(테스트 주입용, 기본 실제 retrySentence) */
  readonly retrySentence?: RetrySentenceFn
  /** 문장 데이터 로드 결과(테스트 주입용, 기본 loadPhrases()) */
  readonly phrases?: LoadPhrasesResult
}

/** 들어오면 키보드·읽기 프로그램 사용자가 화면 처음부터 시작하도록 제목으로 포커스를 옮긴다 */
function useHeadingFocus() {
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    headingRef.current?.focus()
  }, [])
  return headingRef
}

export function ConfirmScreen({
  state,
  onChange,
  onOutput,
  sourceText,
  retrySentence,
  phrases,
}: ConfirmScreenProps) {
  const retranslate = useRetranslate(retrySentence)
  const { busy } = retranslate
  // 렌더마다 한 번만 잠금 판정을 계산해 요약·표·버튼이 같은 판정을 쓴다
  const check = useMemo(() => computeLock(state, phrases), [state, phrases])
  const summary = summarize(state, check)
  const dataErrors = dataErrorLines(check, state.input.lang)
  const headingRef = useHeadingFocus()
  // 병동 전화 칸이 형식 오류인지(칸 글자는 칸이 들고, state에는 빈 값이 들어간다)
  const [wardPhoneInvalid, setWardPhoneInvalid] = useState(false)
  // 형식이 틀려 비운 경우에는 "없음" 대신 형식 오류 문구로 남은 조건을 보인다
  const messages = lockMessages(state, check).map((message) =>
    wardPhoneInvalid && message === strings.confirm.lockNoWardPhone
      ? strings.draft.wardPhoneInvalid
      : message,
  )

  // P-10: 병동 전화는 판정 대상이 아니므로 입력만 바꾸고 줄 확인 상태는 그대로 둔다
  const changeWardPhone = (wardPhone: string, valid: boolean) => {
    setWardPhoneInvalid(!valid)
    onChange({ ...state, input: { ...state.input, wardPhone } })
    if (valid) savePrefs({ wardPhone })
  }

  return (
    <div className="confirm-screen">
      {dataErrors.length > 0 && (
        <div className="confirm-screen__data-error" role="alert">
          <ul>
            {dataErrors.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="confirm-screen__header">
        <h1 ref={headingRef} tabIndex={-1}>
          {strings.screens.confirm}
        </h1>
        <p className="confirm-screen__summary">
          {text.summary(summary.confirmed, summary.total, summary.red, summary.yellow)}
        </p>
        {/* 다시 번역 상태 영역은 화면에 하나만 늘 두고 내용만 바꾼다 */}
        <p className="confirm-screen__busy" role="status">
          {busy ? strings.confirmTable.busy : ''}
        </p>
      </div>
      <div className="confirm-screen__layout">
        <MemoPanel state={state} onChange={onChange} busy={busy} />
        <section className="confirm-screen__main" aria-label={text.sentencesTitle}>
          <ConfirmTable
            state={state}
            onChange={onChange}
            retranslate={retranslate}
            check={check}
            showBusyStatus={false}
          />
          <MedTable
            state={state}
            onChange={onChange}
            sourceText={sourceText}
            retranslate={retranslate}
            check={check}
            showBusyStatus={false}
          />
          <RemovedList state={state} onChange={onChange} busy={busy} />
        </section>
      </div>
      <div className="confirm-screen__footer">
        <WardPhoneField value={state.input.wardPhone} busy={busy} onChange={changeWardPhone} />
        <OutputBar
          locked={check.outputLocked}
          messages={messages}
          dataErrors={dataErrors}
          busy={busy}
          onOutput={onOutput}
        />
      </div>
    </div>
  )
}
