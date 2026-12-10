// 확인 화면 B의 문장 확인 표(4열). roving tabindex 키보드(↑↓·Enter·Tab·Esc)와 줄 안 [고치기]·[빼기]·[다시 시도].
// state는 상위(확인 화면)가 들고, 이 표는 바뀐 state를 onChange로 통째로 넘긴다
import { type KeyboardEvent, useMemo, useRef, useState } from 'react'
import { type CheckState, computeLock, recheck } from '../../check/index.ts'
import type { BookletCheck, Sentence } from '../../domain/index.ts'
import { strings } from '../strings.ko.ts'
import { useIsMounted } from '../useIsMounted.ts'
import { ConfirmRow, type RowActions } from './ConfirmRow.tsx'
import { confirmSentence, type SentenceRow, sentenceRows, translateFailed } from './model.ts'
import type { SentenceEdit } from './SentenceEditor.tsx'
import { type Retranslate, type RetrySentenceFn, useRetranslate } from './useRetranslate.ts'

const text = strings.confirmTable

export interface ConfirmTableProps {
  readonly state: CheckState
  readonly onChange: (state: CheckState) => void
  /** 다시 번역 함수(기본 실제 retrySentence). retranslate를 넘기면 쓰지 않는다 */
  readonly retrySentence?: RetrySentenceFn
  /** 확인 화면이 약 표와 함께 쓰는 다시 번역 상태(P-5). 없으면 표 안에서 만든다 */
  readonly retranslate?: Retranslate
}

// [고치기] 저장 뒤 다시 번역할 문장: 번역이 지워졌거나 실패한 free 문장
function needsRetranslate(sentence: Sentence | undefined): boolean {
  return sentence?.kind === 'free' && translateFailed(sentence)
}

/** 지금 줄 id와 줄 포커스 이동(줄은 id 키라 다시 그려도 같은 요소이므로 바로 옮긴다) */
function useRovingRow(rows: readonly SentenceRow[]) {
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  const [currentId, setCurrentId] = useState<string | undefined>(undefined)
  const ids = rows.map((row) => row.sentence.id)
  // 지금 줄이 없어졌으면(빼기 등) 첫 줄이 Tab 정지점이다
  const activeId = currentId !== undefined && ids.includes(currentId) ? currentId : ids[0]

  // id 줄에서 delta만큼 떨어진 줄 id(없으면 undefined)
  const offset = (id: string, delta: number): string | undefined => {
    const at = ids.indexOf(id)
    return at < 0 ? undefined : ids[at + delta]
  }

  const focusRow = (id: string | undefined) => {
    if (id === undefined) return
    setCurrentId(id)
    const rowEls = bodyRef.current?.querySelectorAll<HTMLElement>('tr[data-sentence-id]') ?? []
    Array.from(rowEls)
      .find((el) => el.dataset.sentenceId === id)
      ?.focus()
  }
  return { bodyRef, activeId, setCurrentId, focusRow, offset }
}

type Roving = ReturnType<typeof useRovingRow>

interface TableContext {
  readonly state: CheckState
  readonly onChange: (state: CheckState) => void
  readonly check: BookletCheck
  readonly roving: Roving
  readonly shared: Retranslate
  /** 표가 아직 화면에 있는가(다시 번역이 끝난 뒤 사라진 표에서 onChange를 부르지 않는다) */
  readonly isMounted: () => boolean
}

/** aria-live 알림. 같은 문구를 다시 내도 읽히도록 낼 때마다 번호를 올려 안쪽 요소를 새로 그린다 */
function useAnnouncement() {
  const [announcement, setAnnouncement] = useState({ message: '', count: 0 })
  const announce = (message: string) =>
    setAnnouncement((previous) => ({ message, count: previous.count + 1 }))
  return { announcement, announce }
}

// Enter 확인: 다시 번역 중·거절이면 이유를 알리고, 확인하면 다음 줄로 간다
function confirmRow(ctx: TableContext, id: string, announce: (message: string) => void) {
  if (ctx.shared.busy) return announce(text.busyRefused)
  const outcome = confirmSentence(ctx.state, id, ctx.check)
  if ('refused' in outcome) return announce(outcome.refused)
  announce('')
  ctx.onChange(outcome.state)
  ctx.roving.focusRow(ctx.roving.offset(id, 1) ?? id)
}

// 다시 번역하고, 표가 아직 있으면 결과 state로 통째로 바꾼다(P-5)
async function retranslateAndApply(ctx: TableContext, state: CheckState, ids: readonly string[]) {
  const retranslated = await ctx.shared.run(state, ids)
  if (ctx.isMounted()) ctx.onChange(retranslated)
}

// [고치기] 저장: recheck(sentence) 결과를 반영하고, 번역이 지워진 free 문장이면 이어서 다시 번역한다
async function saveEdit(ctx: TableContext, id: string, edit: SentenceEdit) {
  const next = recheck(ctx.state, { kind: 'sentence', id, ...edit }).state
  ctx.onChange(next)
  if (needsRetranslate(next.sentences.find((sentence) => sentence.id === id))) {
    await retranslateAndApply(ctx, next, [id])
  }
}

/** 줄 동작(키보드·[고치기]·[빼기]·[다시 시도])과 편집 중 줄·알림 문구 */
function useRowActions(ctx: TableContext) {
  const [editingId, setEditingId] = useState<string | undefined>(undefined)
  const { announcement, announce } = useAnnouncement()
  const { roving } = ctx

  // 편집기를 닫고 그 줄로 포커스를 돌린다(취소·저장 공용)
  const closeEditor = (id: string) => {
    setEditingId(undefined)
    roving.focusRow(id)
  }

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    // 편집 중인 줄에서는 줄·줄 안 버튼 어디서 누른 Esc든 편집을 취소한다
    if (event.key === 'Escape' && editingId === id) {
      event.preventDefault()
      closeEditor(id)
      return
    }
    // 줄 안 버튼·입력 칸에서 온 그 밖의 키는 그 요소가 처리한다
    if (event.target !== event.currentTarget) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      roving.focusRow(roving.offset(id, event.key === 'ArrowDown' ? 1 : -1) ?? id)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      confirmRow(ctx, id, announce)
    }
  }

  const actions: RowActions = {
    onRowFocus: roving.setCurrentId,
    onRowKeyDown,
    onEdit: setEditingId,
    onRemove: (id) => {
      if (editingId === id) setEditingId(undefined)
      // 뺀 뒤에는 다음 줄, 없으면 앞 줄로
      roving.focusRow(roving.offset(id, 1) ?? roving.offset(id, -1))
      ctx.onChange(recheck(ctx.state, { kind: 'remove', id }).state)
    },
    onRetry: (id) => void retranslateAndApply(ctx, ctx.state, [id]),
    onSave: (id, edit) => {
      closeEditor(id)
      void saveEdit(ctx, id, edit)
    },
    onCancel: closeEditor,
  }
  return { actions, editingId, announcement }
}

function TableHead() {
  return (
    <thead>
      <tr>
        <th scope="col">{text.columns.evidence}</th>
        <th scope="col">{text.columns.ko}</th>
        <th scope="col">{text.columns.back}</th>
        <th scope="col">{text.columns.status}</th>
      </tr>
    </thead>
  )
}

export function ConfirmTable({ state, onChange, retrySentence, retranslate }: ConfirmTableProps) {
  const own = useRetranslate(retrySentence)
  const shared = retranslate ?? own
  // 렌더마다 한 번만 잠금 판정을 계산해 줄 상태와 확인 거절에 함께 쓴다
  const check = useMemo(() => computeLock(state), [state])
  const rows = useMemo(() => sentenceRows(state, check), [state, check])
  const roving = useRovingRow(rows)
  const isMounted = useIsMounted()
  const { actions, editingId, announcement } = useRowActions({
    state,
    onChange,
    check,
    roving,
    shared,
    isMounted,
  })

  return (
    <div className="confirm-table">
      {/* 상태 영역은 늘 두고 내용만 바꿔야 읽기 프로그램이 바뀜을 알린다 */}
      <p className="confirm-table__busy" role="status">
        {shared.busy ? text.busy : ''}
      </p>
      <table>
        <caption>{text.caption}</caption>
        <TableHead />
        <tbody ref={roving.bodyRef}>
          {rows.length === 0 && (
            <tr>
              <td colSpan={4}>{text.empty}</td>
            </tr>
          )}
          {rows.map((row) => (
            <ConfirmRow
              key={row.sentence.id}
              row={row}
              input={state.input}
              current={row.sentence.id === roving.activeId}
              editing={row.sentence.id === editingId}
              busy={shared.busy}
              error={shared.errors[row.sentence.id]}
              actions={actions}
            />
          ))}
        </tbody>
      </table>
      <p className="confirm-table__live" aria-live="polite">
        {announcement.message !== '' && (
          <span key={announcement.count}>{announcement.message}</span>
        )}
      </p>
    </div>
  )
}
