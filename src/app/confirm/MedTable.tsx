// 확인 화면 B의 약 표. 처방 원문을 표 옆에 나란히 보이고, 행마다 상태 배지와 Enter 확인(confirmMed),
// [고치기] → recheck(med) → P-6 조건의 문장 다시 번역. 다시 번역 중에는 편집과 확인을 막는다(P-5).
// state는 상위(확인 화면)가 들고, 이 표는 바뀐 state를 onChange로 통째로 넘긴다
import { type KeyboardEvent, useId, useMemo, useRef, useState } from 'react'
import { type CheckState, computeLock, recheck } from '../../check/index.ts'
import type { BookletCheck } from '../../domain/index.ts'
import { medCells } from '../input/MedPreviewTable.tsx'
import { StatusBadge } from '../StatusBadge.tsx'
import { strings } from '../strings.ko.ts'
import { useIsMounted } from '../useIsMounted.ts'
import { hasReasons } from './ConfirmRow.tsx'
import { MedEditor, type MedFields } from './MedEditor.tsx'
import { confirmMed, type MedRow, medErrorMessages, medRetranslateIds, medRows } from './model.ts'
import { useAnnouncement } from './useAnnouncement.ts'
import {
  type Retranslate,
  type RetranslateTarget,
  type RetrySentenceFn,
  retranslateAndApply,
  useRetranslate,
} from './useRetranslate.ts'

const text = strings.medConfirm
const preview = strings.medTable
const HEADERS = [preview.product, preview.dose, preview.frequency, preview.slots, preview.days]

export interface MedTableProps {
  readonly state: CheckState
  readonly onChange: (state: CheckState) => void
  /** 처방 원문(rx.sourceText). 표 옆에 나란히 보인다 */
  readonly sourceText?: string
  /** 다시 번역 함수(기본 실제 retrySentence). retranslate를 넘기면 쓰지 않는다 */
  readonly retrySentence?: RetrySentenceFn
  /** 확인 화면이 문장 표와 함께 쓰는 다시 번역 상태(P-5). 없으면 표 안에서 만든다 */
  readonly retranslate?: Retranslate
  /** 확인 화면이 렌더마다 한 번 계산한 잠금 판정. 없으면 표 안에서 계산한다 */
  readonly check?: BookletCheck
  /** "다시 번역 중" 상태 영역을 표 안에 둘지(확인 화면은 화면에 하나만 두므로 끈다). 기본 true */
  readonly showBusyStatus?: boolean
}

/** 지금 행(roving tabindex의 Tab 정지점)과 행 포커스 이동 */
function useRovingMed(count: number) {
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  const [current, setCurrent] = useState(0)
  const active = current < count ? current : 0
  const focusRow = (index: number) => {
    // 범위 밖이면 끝에 머문다
    const target = Math.min(Math.max(index, 0), count - 1)
    setCurrent(target)
    bodyRef.current?.querySelector<HTMLElement>(`tr[data-med-index="${target}"]`)?.focus()
  }
  return { bodyRef, active, setCurrent, focusRow }
}

interface TableContext extends RetranslateTarget {
  readonly state: CheckState
  readonly check: BookletCheck
}

// [고치기] 저장: recheck(med) 결과를 반영하고, P-6 조건의 문장을 이어서 다시 번역한다(결과 state로 통째로)
async function saveMed(ctx: TableContext, index: number, fields: MedFields) {
  const next = recheck(ctx.state, { kind: 'med', index, fields }).state
  ctx.onChange(next)
  await retranslateAndApply(ctx, next, medRetranslateIds(next, index))
}

/** 행 동작(키보드·[고치기]·저장·취소)과 편집 중 행·알림 문구 */
function useMedActions(ctx: TableContext, roving: ReturnType<typeof useRovingMed>) {
  const [editing, setEditing] = useState<number | undefined>(undefined)
  const { announcement, announce } = useAnnouncement()

  const closeEditor = (index: number) => {
    setEditing(undefined)
    roving.focusRow(index)
  }

  const confirmRow = (index: number) => {
    if (ctx.shared.busy) return announce(strings.confirmTable.busyRefused)
    const outcome = confirmMed(ctx.state, index, ctx.check)
    if ('refused' in outcome) return announce(outcome.refused)
    announce('')
    ctx.onChange(outcome.state)
    roving.focusRow(index + 1)
  }

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number) => {
    if (event.key === 'Escape' && editing === index) {
      event.preventDefault()
      closeEditor(index)
      return
    }
    // 행 안 버튼에서 온 그 밖의 키는 그 버튼이 처리한다
    if (event.target !== event.currentTarget) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      roving.focusRow(index + (event.key === 'ArrowDown' ? 1 : -1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      confirmRow(index)
    }
  }

  const onSave = (index: number, fields: MedFields) => {
    closeEditor(index)
    void saveMed(ctx, index, fields)
  }
  return { editing, setEditing, closeEditor, onRowKeyDown, onSave, announcement }
}

type Actions = ReturnType<typeof useMedActions>

function MedTableRow({
  row,
  current,
  editing,
  busy,
  errors,
  actions,
  onFocus,
}: {
  readonly row: MedRow
  readonly current: boolean
  readonly editing: boolean
  readonly busy: boolean
  readonly errors: readonly string[]
  readonly actions: Actions
  readonly onFocus: () => void
}) {
  const { med, index } = row
  const tabIndex = current ? 0 : -1
  const showReasons = hasReasons(row)
  const hasNotes = showReasons || errors.length > 0
  const detailId = useId()
  return (
    <>
      <tr
        className="med-table__row"
        data-med-index={index}
        tabIndex={tabIndex}
        aria-describedby={hasNotes ? detailId : undefined}
        onFocus={onFocus}
        onKeyDown={(event) => actions.onRowKeyDown(event, index)}
      >
        {medCells(med).map((cell, col) => (
          <td key={HEADERS[col]}>{cell}</td>
        ))}
        <td>
          <StatusBadge status={row.status} confirmed={med.confirmed} />
          <button
            type="button"
            tabIndex={tabIndex}
            disabled={busy}
            onClick={() => actions.setEditing(index)}
          >
            {text.edit}
          </button>
        </td>
      </tr>
      {(editing || hasNotes) && (
        <tr className="med-table__detail">
          <td colSpan={HEADERS.length + 1}>
            <ul id={detailId} className="med-table__reasons">
              {showReasons &&
                row.reasons.map((reason) => (
                  <li key={`${reason.rule}:${reason.field ?? ''}:${reason.message}`}>
                    {reason.message}
                  </li>
                ))}
              {errors.map((error) => (
                <li key={error} className="med-table__error">
                  {error}
                </li>
              ))}
            </ul>
            {editing && (
              <MedEditor
                med={med}
                busy={busy}
                onSave={(fields) => actions.onSave(index, fields)}
                onCancel={() => actions.closeEditor(index)}
              />
            )}
          </td>
        </tr>
      )}
    </>
  )
}

function SourcePanel({ sourceText }: { readonly sourceText: string | undefined }) {
  const titleId = useId()
  const blank = sourceText === undefined || sourceText.trim() === ''
  return (
    <section className="med-table__source" aria-labelledby={titleId}>
      <h3 id={titleId}>{text.sourceTitle}</h3>
      {blank ? <p>{text.sourceEmpty}</p> : <pre>{sourceText}</pre>}
    </section>
  )
}

export function MedTable({
  state,
  onChange,
  sourceText,
  retrySentence,
  retranslate,
  check: given,
  showBusyStatus = true,
}: MedTableProps) {
  const own = useRetranslate(retrySentence)
  const shared = retranslate ?? own
  // 렌더마다 한 번만 잠금 판정을 계산해 행 상태와 확인 거절에 함께 쓴다(화면이 넘기면 그 값을 쓴다)
  const check = useMemo(() => given ?? computeLock(state), [given, state])
  const rows = useMemo(() => medRows(state, check), [state, check])
  const roving = useRovingMed(rows.length)
  const isMounted = useIsMounted()
  const actions = useMedActions({ state, onChange, check, shared, isMounted }, roving)

  return (
    <div className="med-table">
      {/* 상태 영역은 늘 두고 내용만 바꿔야 읽기 프로그램이 바뀜을 알린다 */}
      {showBusyStatus && (
        <p className="med-table__busy" role="status">
          {shared.busy ? strings.confirmTable.busy : ''}
        </p>
      )}
      <div className="med-table__layout">
        <table>
          <caption>{text.caption}</caption>
          <thead>
            <tr>
              {HEADERS.map((header) => (
                <th key={header} scope="col">
                  {header}
                </th>
              ))}
              <th scope="col">{text.status}</th>
            </tr>
          </thead>
          <tbody ref={roving.bodyRef}>
            {rows.length === 0 && (
              <tr>
                <td colSpan={HEADERS.length + 1}>{text.empty}</td>
              </tr>
            )}
            {rows.map((row) => (
              <MedTableRow
                // 약 표는 순서만으로 구분된다(같은 약이 두 번 나올 수 있다)
                key={row.index}
                row={row}
                current={row.index === roving.active}
                editing={row.index === actions.editing}
                busy={shared.busy}
                errors={medErrorMessages(state, row.index, shared.errors)}
                actions={actions}
                onFocus={() => roving.setCurrent(row.index)}
              />
            ))}
          </tbody>
        </table>
        <SourcePanel sourceText={sourceText} />
      </div>
      <p className="med-table__live" aria-live="polite">
        {actions.announcement.message !== '' && (
          <span key={actions.announcement.count}>{actions.announcement.message}</span>
        )}
      </p>
    </div>
  )
}
