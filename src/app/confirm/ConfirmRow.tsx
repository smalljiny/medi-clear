// 확인 표의 문장 줄 하나(4열)와 그 아래 상세 줄(이유 목록·다시 번역 오류·편집기)
import { type KeyboardEvent, useId } from 'react'
import type { BookletInput, Sentence } from '../../domain/index.ts'
import type { ApiErrorKind } from '../../pipeline/index.ts'
import { StatusBadge } from '../StatusBadge.tsx'
import { apiErrorMessage, strings } from '../strings.ko.ts'
import { evidenceLabel, type SentenceRow, translateFailed } from './model.ts'
import { type SentenceEdit, SentenceEditor } from './SentenceEditor.tsx'

const text = strings.confirmTable

/** 줄에서 일어나는 동작. 모두 문장 id로 부른다 */
export interface RowActions {
  readonly onRowFocus: (id: string) => void
  readonly onRowKeyDown: (event: KeyboardEvent<HTMLTableRowElement>, id: string) => void
  readonly onEdit: (id: string) => void
  readonly onRemove: (id: string) => void
  readonly onRetry: (id: string) => void
  readonly onSave: (id: string, edit: SentenceEdit) => void
  readonly onCancel: (id: string) => void
}

interface ConfirmRowProps {
  readonly row: SentenceRow
  readonly input: Pick<BookletInput, 'memo' | 'checkedCodes'>
  /** 지금 줄(roving tabindex의 Tab 정지점)인가 */
  readonly current: boolean
  readonly editing: boolean
  readonly busy: boolean
  readonly error: ApiErrorKind | undefined
  readonly actions: RowActions
}

// 역번역 칸: 검수·복용 문장은 코드, 번역·역번역 실패는 실패 표시
function backText(sentence: Sentence): string {
  if (sentence.kind !== 'free') return sentence.code ?? text.noBack
  if (sentence.translateState === 'forwardFailed') return text.forwardFailed
  if (sentence.translateState === 'backFailed') return text.backFailed
  return sentence.backTranslated ?? text.noBack
}

/** 이유 목록을 보일 줄인가(빨강·노랑이고 이유가 있음). 약 표 행도 같은 기준을 쓴다 */
export function hasReasons(row: Pick<SentenceRow, 'status' | 'reasons'>): boolean {
  return (row.status === 'red' || row.status === 'yellow') && row.reasons.length > 0
}

// 줄 안 [고치기]·[빼기]·[다시 시도](다시 번역 중에는 모두 막는다, P-5)
function RowButtons({
  sentence,
  tabIndex,
  busy,
  actions,
}: {
  readonly sentence: Sentence
  readonly tabIndex: number
  readonly busy: boolean
  readonly actions: RowActions
}) {
  const { id } = sentence
  const buttons: readonly (readonly [string, (id: string) => void])[] = [
    [text.edit, actions.onEdit],
    [text.remove, actions.onRemove],
    // [다시 시도]는 번역·역번역에 실패한 줄에만
    ...(translateFailed(sentence) ? [[text.retry, actions.onRetry] as const] : []),
  ]
  return (
    <span className="confirm-table__actions">
      {buttons.map(([label, onClick]) => (
        <button
          key={label}
          type="button"
          tabIndex={tabIndex}
          disabled={busy}
          onClick={() => onClick(id)}
        >
          {label}
        </button>
      ))}
    </span>
  )
}

// 줄 아래 상세 줄: 빨강·노랑 이유 목록, 다시 번역 오류, 편집기
function DetailRow({
  row,
  memo,
  editing,
  busy,
  error,
  actions,
  ids,
  showReasons,
}: Pick<ConfirmRowProps, 'row' | 'editing' | 'busy' | 'error' | 'actions'> & {
  readonly memo: string
  readonly showReasons: boolean
  /** 줄 tr의 aria-describedby가 가리키는 이유 목록·오류 요소 id */
  readonly ids: { readonly reasons: string; readonly error: string }
}) {
  const { sentence } = row
  return (
    <tr className="confirm-table__detail">
      <td colSpan={4}>
        {showReasons && (
          <ul id={ids.reasons} className="confirm-table__reasons">
            {row.reasons.map((reason) => (
              <li key={`${reason.rule}:${reason.field ?? ''}:${reason.message}`}>
                {reason.message}
              </li>
            ))}
          </ul>
        )}
        {error !== undefined && (
          <p id={ids.error} className="confirm-table__error">
            {apiErrorMessage(error)}
          </p>
        )}
        {editing && (
          <SentenceEditor
            sentence={sentence}
            memo={memo}
            busy={busy}
            onSave={(edit) => actions.onSave(sentence.id, edit)}
            onCancel={() => actions.onCancel(sentence.id)}
          />
        )}
      </td>
    </tr>
  )
}

export function ConfirmRow({
  row,
  input,
  current,
  editing,
  busy,
  error,
  actions,
}: ConfirmRowProps) {
  const { sentence } = row
  const { id } = sentence
  const evidence = evidenceLabel(sentence, input)
  // 지금 줄과 그 버튼만 Tab으로 닿게 해 표 전체가 Tab 정지점 하나처럼 움직인다
  const tabIndex = current ? 0 : -1
  const showReasons = hasReasons(row)
  const showDetail = editing || showReasons || error !== undefined
  const baseId = useId()
  const ids = { reasons: `${baseId}-reasons`, error: `${baseId}-error` }
  // 화면에 있는 이유 목록·오류 문구만 줄 설명으로 잇는다
  const describedBy = [
    showReasons ? ids.reasons : undefined,
    error !== undefined ? ids.error : undefined,
  ]
    .filter((entry) => entry !== undefined)
    .join(' ')

  return (
    <>
      <tr
        className="confirm-table__row"
        data-sentence-id={id}
        tabIndex={tabIndex}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        onFocus={() => actions.onRowFocus(id)}
        onKeyDown={(event) => actions.onRowKeyDown(event, id)}
      >
        <td>
          {evidence.text}
          {evidence.checked && (
            <span className="confirm-table__tag">{strings.confirm.evidenceChecked}</span>
          )}
        </td>
        <td>{sentence.ko}</td>
        <td>{backText(sentence)}</td>
        <td>
          <StatusBadge status={row.status} confirmed={sentence.confirmed} />
          <RowButtons sentence={sentence} tabIndex={tabIndex} busy={busy} actions={actions} />
        </td>
      </tr>
      {showDetail && (
        <DetailRow
          row={row}
          memo={input.memo}
          editing={editing}
          busy={busy}
          error={error}
          actions={actions}
          ids={ids}
          showReasons={showReasons}
        />
      )}
    </>
  )
}
