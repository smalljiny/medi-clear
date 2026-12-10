// 처방 입력 탭(KR Core 파일·PDF·글자 붙여 넣기). 읽은 처방은 onRx로 이전 처방을 바꾼다
import { type DragEvent, type KeyboardEvent, useId, useRef, useState } from 'react'
import { parsePrescriptionText as defaultParseText } from '../../prescription/fromText.ts'
import { parseKrCore as defaultParseKrCore } from '../../prescription/krcore.ts'
import { extractPdfText as defaultExtractPdfText } from '../../prescription/pdf.ts'
import type { RxState } from '../state.ts'
import { strings } from '../strings.ko.ts'
import { useIsMounted } from '../useIsMounted.ts'
import { MedPreviewTable } from './MedPreviewTable.tsx'
import {
  type ExtractPdfTextFn,
  type ParseKrCoreFn,
  type ParseTextFn,
  type ReadOutcome,
  readKrCoreFile,
  readPastedText,
  readPdfFile,
} from './readPrescription.ts'

const t = strings.prescription

const TABS = ['krcore', 'pdf', 'text'] as const
type Tab = (typeof TABS)[number]

export interface PrescriptionTabsProps {
  readonly rx: RxState | null
  readonly patientName?: string
  readonly onRx: (rx: RxState) => void
  /** 읽기를 시작하고 끝낼 때 알린다. 입력 화면이 읽는 동안 [책자 만들기]를 잠근다 */
  readonly onBusyChange?: (busy: boolean) => void
  readonly parseKrCore?: ParseKrCoreFn
  readonly extractPdfText?: ExtractPdfTextFn
  readonly parsePrescriptionText?: ParseTextFn
}

/** 화살표·Home·End 키가 가리키는 탭 위치. 그 밖의 키는 undefined */
function nextTabIndex(key: string, current: number): number | undefined {
  const last = TABS.length - 1
  if (key === 'ArrowRight') return current === last ? 0 : current + 1
  if (key === 'ArrowLeft') return current === 0 ? last : current - 1
  if (key === 'Home') return 0
  if (key === 'End') return last
  return undefined
}

/** 지금 처방의 안내 줄: KR Core는 항목 오류 목록, PDF·글자는 지운 개인정보 줄 수 */
function RxNotice({ rx }: { rx: RxState }) {
  if (rx.source !== 'krcore') return <p>{t.removed(rx.removedCount)}</p>
  if (rx.errors.length === 0) return null
  return (
    <ul className="rx-item-errors">
      {rx.errors.map((error) => (
        <li key={error.index}>{t.itemError(error.index + 1, t.itemReasons[error.reason])}</li>
      ))}
    </ul>
  )
}

export function PrescriptionTabs({
  rx,
  patientName,
  onRx,
  onBusyChange,
  parseKrCore = defaultParseKrCore,
  extractPdfText = defaultExtractPdfText,
  parsePrescriptionText = defaultParseText,
}: PrescriptionTabsProps) {
  const baseId = useId()
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [active, setActive] = useState<Tab>('krcore')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<readonly string[] | null>(null)
  const [text, setText] = useState('')

  // 같은 틱에 두 번 들어온 읽기도 막도록 렌더와 무관한 플래그를 둔다
  const runningRef = useRef(false)
  const isMounted = useIsMounted()

  async function run(task: () => Promise<ReadOutcome>) {
    if (runningRef.current) return
    runningRef.current = true
    setBusy(true)
    onBusyChange?.(true)
    setFailure(null)
    try {
      const outcome = await task()
      // 읽는 사이 입력 화면이 사라졌으면 결과를 버린다
      if (!isMounted()) return
      if (outcome.ok) onRx(outcome.rx)
      else setFailure(outcome.lines)
    } catch {
      // 파일을 읽지 못하거나 주입 함수가 예외를 던지면 공통 실패 문구를 보인다
      if (isMounted()) setFailure([t.readFailed])
    } finally {
      runningRef.current = false
      if (isMounted()) {
        setBusy(false)
        onBusyChange?.(false)
      }
    }
  }

  function readKrCore(file: File | undefined) {
    if (file === undefined) return
    void run(() => readKrCoreFile(file, parseKrCore))
  }

  function readPdf(file: File | undefined) {
    if (file === undefined) return
    void run(() => readPdfFile(file, extractPdfText, parsePrescriptionText, patientName))
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    readKrCore(event.dataTransfer.files[0])
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = nextTabIndex(event.key, index)
    if (next === undefined) return
    event.preventDefault()
    setActive(TABS[next] ?? 'krcore')
    tabRefs.current[next]?.focus()
  }

  const tabId = (tab: Tab) => `${baseId}-tab-${tab}`
  const panelId = `${baseId}-panel`

  return (
    <section className="prescription-tabs" aria-label={t.label}>
      <div role="tablist" aria-label={t.label}>
        {TABS.map((tab, index) => (
          <button
            key={tab}
            ref={(el) => {
              tabRefs.current[index] = el
            }}
            type="button"
            role="tab"
            id={tabId(tab)}
            aria-selected={active === tab}
            aria-controls={panelId}
            tabIndex={active === tab ? 0 : -1}
            onClick={() => setActive(tab)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {t.tabs[tab]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={tabId(active)}>
        {active === 'krcore' && (
          // 끌어 놓기는 마우스 보조 수단이고, 키보드는 안의 파일 선택 칸을 쓴다
          // biome-ignore lint/a11y/noStaticElementInteractions: 드롭 영역은 파일 칸의 보조 수단이다
          <div
            className="rx-drop"
            data-testid="krcore-drop"
            onDragOver={(event) => event.preventDefault()}
            onDrop={onDrop}
          >
            <label htmlFor={`${baseId}-krcore`}>{t.krcoreFile}</label>
            <p>{t.krcoreDrop}</p>
            <input
              id={`${baseId}-krcore`}
              type="file"
              accept=".json,application/json,application/fhir+json"
              disabled={busy}
              onChange={(event) => readKrCore(event.target.files?.[0])}
            />
          </div>
        )}
        {active === 'pdf' && (
          <>
            <label htmlFor={`${baseId}-pdf`}>{t.pdfFile}</label>
            <input
              id={`${baseId}-pdf`}
              type="file"
              accept=".pdf,application/pdf"
              disabled={busy}
              onChange={(event) => readPdf(event.target.files?.[0])}
            />
          </>
        )}
        {active === 'text' && (
          <>
            <label htmlFor={`${baseId}-text`}>{t.textLabel}</label>
            <textarea
              id={`${baseId}-text`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <button
              type="button"
              disabled={busy || text.trim() === ''}
              onClick={() =>
                void run(() => readPastedText(text, parsePrescriptionText, patientName))
              }
            >
              {t.read}
            </button>
          </>
        )}
      </div>
      <p role="status">{busy ? t.busy : ''}</p>
      {failure !== null && (
        <div role="alert" className="rx-failure">
          {failure.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {rx !== null && (
        <>
          <RxNotice rx={rx} />
          <MedPreviewTable meds={rx.meds} />
        </>
      )}
    </section>
  )
}
