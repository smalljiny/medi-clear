// 의료진 출력 화면 C(O3): 잠금을 다시 계산해 잠김이면 남은 조건만, 풀림이면 장 단위 미리보기·QR 패널·[인쇄]를 보인다.
// 의료진 화면 문구는 한국어로 여기에 둔다(책자 문구는 뷰에서만 온다)
import './output.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type BookletPayload, toPayload } from '../booklet/payload.ts'
import { BookletPrint } from '../booklet/print/BookletPrint.tsx'
import { type EncodeQrResult, encodeQr } from '../booklet/qr.ts'
import { buildView } from '../booklet/view.ts'
import type { BookletView } from '../booklet/viewTypes.ts'
import { type CheckState, computeLock } from '../check/index.ts'
import type { LockReason } from '../domain/index.ts'
import { type LoadPhrasesResult, loadPhrases } from '../phrases/load.ts'
import { lockReasonText } from './lockSummary.ts'

export interface OutputScreenProps {
  readonly state: CheckState
  readonly onBack: () => void
}

/** 주소가 길거나 QR 생성이 실패했을 때 문구(두 이유가 같은 안내를 쓴다) */
const QR_TOO_LONG_TEXT = '내용이 길어 QR을 만들 수 없습니다. 인쇄 책자만 드리세요'

/** QR 실패 이유별 문구 */
const QR_FAILURE_TEXT: Readonly<Record<Extract<EncodeQrResult, { ok: false }>['reason'], string>> =
  {
    tooManyMeds: '약이 7개를 넘어 QR을 만들지 않습니다. 인쇄 책자만 드리세요',
    tooLong: QR_TOO_LONG_TEXT,
    qrError: QR_TOO_LONG_TEXT,
  }

/** QR 패널 상태: 결과 대기·성공·실패 */
type QrStatus = 'pending' | 'ready' | 'failed'

function qrStatus(result: EncodeQrResult | undefined): QrStatus {
  if (result === undefined) return 'pending'
  return result.ok ? 'ready' : 'failed'
}

/** 풀림이면 페이로드와 뷰, 잠김(또는 뷰를 만들 수 없음)이면 남은 조건 */
type Prepared =
  | { readonly ok: true; readonly payload: BookletPayload; readonly view: BookletView }
  | { readonly ok: false; readonly reasons: readonly LockReason[] }

// 잠금이 풀렸는데 뷰를 못 만들면 틀이 빠진 것으로 보고 잠근다
const MISSING_TEMPLATE: Prepared = { ok: false, reasons: ['missingTemplate'] }

function prepare(
  state: CheckState,
  lockReasons: readonly LockReason[],
  phrases: LoadPhrasesResult,
): Prepared {
  if (lockReasons.length > 0) return { ok: false, reasons: lockReasons }
  if (!phrases.ok) return MISSING_TEMPLATE
  const payload = toPayload(state)
  const built = buildView(payload, phrases.data)
  if (!built.ok) return MISSING_TEMPLATE
  return { ok: true, payload, view: built.view }
}

export function OutputScreen({ state, onBack }: OutputScreenProps) {
  // 문장 데이터는 한 번 불러 잠금 계산과 뷰 만들기에 같이 쓴다
  const { check, prepared } = useMemo(() => {
    const phrases = loadPhrases()
    const lock = computeLock(state, phrases)
    return { check: lock, prepared: prepare(state, lock.lockReasons, phrases) }
  }, [state])
  return (
    <div className="output-screen" data-output-screen="">
      {prepared.ok ? (
        <UnlockedView
          payload={prepared.payload}
          view={prepared.view}
          patientName={state.input.patientName}
          onBack={onBack}
        />
      ) : (
        <section className="output-locked" data-output-locked="">
          <h2>아직 출력할 수 없습니다</h2>
          <ul className="output-locked-list" aria-label="남은 조건">
            {prepared.reasons.map((reason) => (
              <li key={reason}>{lockReasonText(reason, state, check)}</li>
            ))}
          </ul>
          <button type="button" className="output-button" onClick={onBack}>
            확인으로 돌아가기
          </button>
        </section>
      )}
    </div>
  )
}

function UnlockedView({
  payload,
  view,
  patientName,
  onBack,
}: {
  readonly payload: BookletPayload
  readonly view: BookletView
  readonly patientName: string | undefined
  readonly onBack: () => void
}) {
  const total = view.chapters.length
  const [index, setIndex] = useState(0)
  const qr = useQr(payload)
  const qrSvg = qr?.ok ? qr.svg : undefined
  const onPrint = usePrint()
  const prevRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const current = Math.min(index, total - 1)
  const chapter = view.chapters[current]

  // 장을 옮긴다. 포커스가 있던 버튼이 경계에서 비활성이 되면 반대쪽 버튼으로 포커스를 넘긴다
  const move = (step: number) => {
    const target = Math.min(total - 1, Math.max(0, current + step))
    setIndex(target)
    // 장이 바뀌면 미리보기를 맨 위로 올린다
    if (target !== current && previewRef.current !== null) previewRef.current.scrollTop = 0
    const active = document.activeElement
    if (target === 0 && active === prevRef.current) nextRef.current?.focus()
    if (target === total - 1 && active === nextRef.current) prevRef.current?.focus()
  }

  // 키 처리기는 한 번만 달고, 매 렌더의 최신 move를 ref로 부른다
  const moveRef = useRef(move)
  moveRef.current = move

  // PageDown·PageUp은 [다음 장]·[이전 장]과 같다(보조 키·입력 칸·이미 처리된 이벤트는 무시)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'PageDown' && event.key !== 'PageUp') return
      if (event.defaultPrevented || hasModifier(event) || isEditable(event.target)) return
      event.preventDefault()
      moveRef.current(event.key === 'PageDown' ? 1 : -1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <>
      <fieldset className="output-toolbar" aria-label="출력 도구">
        <button type="button" className="output-button" onClick={onBack}>
          확인으로 돌아가기
        </button>
        <button
          ref={prevRef}
          type="button"
          className="output-button"
          onClick={() => move(-1)}
          disabled={current === 0}
        >
          이전 장
        </button>
        <span className="output-chapter-count" aria-live="polite">
          장 {current + 1}/{total}
        </span>
        <button
          ref={nextRef}
          type="button"
          className="output-button"
          onClick={() => move(1)}
          disabled={current === total - 1}
        >
          다음 장
        </button>
        {/* QR이 정해지기 전(만드는 중)에는 표지 QR 자리가 빈 채로 인쇄되지 않게 막는다.
            QR을 만들지 못한 경우는 QR 없이 인쇄하는 것이 의도이므로 다시 활성으로 둔다 */}
        <button
          type="button"
          className="output-button output-print"
          onClick={onPrint}
          disabled={qr === undefined}
        >
          인쇄
        </button>
      </fieldset>
      <div className="output-body">
        <div className="output-preview" ref={previewRef}>
          <BookletPrint
            view={view}
            patientName={patientName}
            qrSvg={qrSvg}
            currentChapter={chapter?.id}
          />
        </div>
        <QrPanel result={qr} />
      </div>
    </>
  )
}

function hasModifier(event: KeyboardEvent): boolean {
  return event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
}

// 글자를 입력하는 요소에서 누른 키는 그 요소에 맡긴다
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  )
}

/** 만든 QR 결과와 그 결과를 만든 페이로드 */
interface QrEntry {
  readonly payload: BookletPayload
  readonly result: EncodeQrResult
}

// 페이로드로 QR을 만든다. 지금 페이로드의 결과가 오기 전에는 undefined(대기)이고,
// 언마운트·페이로드 변경 뒤 풀린 결과는 버린다
function useQr(payload: BookletPayload): EncodeQrResult | undefined {
  const [entry, setEntry] = useState<QrEntry | null>(null)
  useEffect(() => {
    let cancelled = false
    void encodeQr(payload, window.location.origin).then((result) => {
      if (!cancelled) setEntry({ payload, result })
    })
    return () => {
      cancelled = true
    }
  }, [payload])
  // 이전 페이로드의 결과는 쓰지 않는다
  return entry?.payload === payload ? entry.result : undefined
}

// 글꼴이 모두 준비된 뒤 인쇄한다(글꼴 API가 없거나 준비가 실패해도 인쇄한다).
// 기다리는 동안 다시 누른 [인쇄]는 무시한다
function usePrint(): () => void {
  const printing = useRef(false)
  return () => {
    if (printing.current) return
    printing.current = true
    void waitFonts()
      .then(() => window.print())
      .finally(() => {
        printing.current = false
      })
  }
}

async function waitFonts(): Promise<void> {
  if (!('fonts' in document)) return
  try {
    await document.fonts.ready
  } catch {
    // 글꼴 준비 실패는 인쇄를 막지 않는다(기본 글꼴로 찍힌다)
  }
}

function QrPanel({ result }: { readonly result: EncodeQrResult | undefined }) {
  // SVG 문자열은 img의 data URI로 넣어 HTML로 해석하지 않는다. 결과가 바뀔 때만 다시 만든다
  const src = useMemo(
    () =>
      result?.ok ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}` : undefined,
    [result],
  )
  return (
    <aside className="output-qr-panel" aria-label="QR" data-qr-status={qrStatus(result)}>
      <QrPanelBody result={result} src={src} />
    </aside>
  )
}

function QrPanelBody({
  result,
  src,
}: {
  readonly result: EncodeQrResult | undefined
  readonly src: string | undefined
}) {
  if (result === undefined) return <p>QR을 만드는 중입니다</p>
  if (!result.ok) return <p role="status">{QR_FAILURE_TEXT[result.reason]}</p>
  return (
    <img className="output-qr-image" src={src} alt="환자 화면 QR 코드" data-qr-panel-image="" />
  )
}
