// 입력 화면 A: 왼쪽 60% 교육 메모, 오른쪽 40% 언어·교육 체크·처방·책자 정보, 아래 고정 [책자 만들기](스펙 §3.2)
import { type Dispatch, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { type BookletInput, type Lang, LangSchema, type Medication } from '../../domain/index.ts'
import type { AppAction, AppState, DraftForm, RxState } from '../state.ts'
import { apiErrorMessage, strings } from '../strings.ko.ts'
import { savePrefs } from '../usePrefs.ts'
import { BookletInfoFields } from './BookletInfoFields.tsx'
import { analyzeDraft } from './draft.ts'
import { EducationChecklist } from './EducationChecklist.tsx'
import { LanguageRadio } from './LanguageRadio.tsx'
import { MemoEditor } from './MemoEditor.tsx'
import { PrescriptionTabs } from './PrescriptionTabs.tsx'

interface InputScreenProps {
  readonly state: AppState
  readonly dispatch: Dispatch<AppAction>
  /** 검증을 통과한 입력으로 처리를 시작한다 */
  readonly onBuild: (input: BookletInput) => void
}

// 처방이 없을 때 EducationChecklist에 넘길 고정 참조(매 렌더 새 배열이면 추천이 다시 계산된다)
const NO_MEDS: readonly Medication[] = []

function selectedLang(value: string): Lang | null {
  const parsed = LangSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function InputScreen({ state, dispatch, onBuild }: InputScreenProps) {
  const { draft, rx, dismissedCodes, error } = state
  const reasonsId = useId()
  const retryRef = useRef<HTMLButtonElement>(null)
  // 처방을 읽는 동안에는 읽기 전 처방으로 처리가 시작되지 않게 잠근다
  const [rxBusy, setRxBusy] = useState(false)

  // 처리 실패로 돌아오면 키보드 사용자가 바로 [다시 시도]를 누를 수 있게 포커스를 옮긴다
  useEffect(() => {
    if (error !== null) retryRef.current?.focus()
  }, [error])

  // 병동 전화는 바뀔 때마다 이 PC에 기억한다
  const edit = useCallback(
    (patch: Partial<DraftForm>) => {
      dispatch({ type: 'editDraft', patch })
      if (patch.wardPhone !== undefined) savePrefs({ wardPhone: patch.wardPhone })
    },
    [dispatch],
  )
  // 언어는 라디오가 허용한 값(Lang)만 주므로 그대로 기억한다
  const onLang = useCallback(
    (lang: Lang) => {
      dispatch({ type: 'editDraft', patch: { lang } })
      savePrefs({ lang })
    },
    [dispatch],
  )
  const onCodes = useCallback(
    (codes: readonly string[]) => dispatch({ type: 'editDraft', patch: { checkedCodes: codes } }),
    [dispatch],
  )
  const onDismiss = useCallback(
    (code: string) => dispatch({ type: 'dismissCode', code }),
    [dispatch],
  )
  const onRx = useCallback((next: RxState) => dispatch({ type: 'setRx', rx: next }), [dispatch])

  // 처방 약 행의 스키마 오류까지 잡도록 실제 변환 결과로 잠근다
  const analysis = useMemo(() => analyzeDraft(draft, rx), [draft, rx])
  const { result, warnings } = analysis
  const blockers = [
    ...(result.ok ? [] : result.blockers),
    ...(rxBusy ? [strings.prescription.busy] : []),
  ]
  const locked = blockers.length > 0
  // [책자 만들기]와 [다시 시도]가 함께 쓴다. 같은 폼 값이면 같은 BookletInput으로 다시 처리한다
  const build = () => {
    if (result.ok && !rxBusy) onBuild(result.input)
  }
  // 두 버튼의 잠금·이유 연결이 어긋나지 않도록 한 곳에서 정한다
  const buildButtonProps = {
    disabled: locked,
    'aria-describedby': locked ? reasonsId : undefined,
    onClick: build,
  }

  return (
    <div className="input-screen">
      <h1 className="input-screen__title">{strings.screens.input}</h1>
      {error !== null && (
        <div role="alert" className="input-screen__error">
          <p>{apiErrorMessage(error)}</p>
          <button ref={retryRef} type="button" {...buildButtonProps}>
            {strings.processing.retry}
          </button>
        </div>
      )}
      <div className="input-screen__columns">
        <div className="input-screen__memo">
          <MemoEditor value={draft.memo} onChange={(memo) => edit({ memo })} />
        </div>
        <div className="input-screen__side">
          <LanguageRadio value={selectedLang(draft.lang)} onChange={onLang} />
          <EducationChecklist
            memo={draft.memo}
            meds={rx?.meds ?? NO_MEDS}
            checkedCodes={draft.checkedCodes}
            dismissedCodes={dismissedCodes}
            onChange={onCodes}
            onDismiss={onDismiss}
          />
          <PrescriptionTabs
            rx={rx}
            patientName={draft.patientName}
            onRx={onRx}
            onBusyChange={setRxBusy}
          />
          <BookletInfoFields draft={draft} errors={analysis.fieldErrors} onChange={edit} />
        </div>
      </div>
      <div className="input-screen__build">
        <button type="button" className="input-screen__build-button" {...buildButtonProps}>
          {strings.inputScreen.build}
        </button>
        {/* 이유·경고가 바뀌면 읽히도록 영역은 늘 두고 내용만 바꾼다 */}
        <div className="input-screen__status" aria-live="polite">
          {warnings.map((warning) => (
            <p key={warning} className="input-screen__warning">
              {warning}
            </p>
          ))}
          {locked && (
            <div id={reasonsId} className="input-screen__reasons">
              <span className="visually-hidden">{strings.inputScreen.blockedTitle}</span>
              <ul>
                {blockers.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
