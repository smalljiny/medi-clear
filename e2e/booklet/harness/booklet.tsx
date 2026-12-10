// A4 인쇄 e2e 전용 하네스(개발 서버에서만 연다. vite build 입력에 없어 배포되지 않는다).
// `?ex=<예시 id>&name=<환자 이름>`으로 예시 검사 상태 → 모두 확인 → 페이로드 → QR → 뷰 → BookletPrint를 그린다.
// e2e가 PDF 글자와 맞춰 볼 기대값은 루트의 data-booklet-expect(JSON)에, 준비 완료는 data-ready에 적는다
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans-kr/400.css'
import '@fontsource/ibm-plex-sans-kr/600.css'
import '@fontsource/ibm-plex-sans-thai/400.css'
import '@fontsource/ibm-plex-sans-thai/600.css'
import '@fontsource/noto-sans-sc/400.css'
import '@fontsource/noto-sans-sc/600.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { confirmAll } from '../../../fixtures/booklet/confirmAll.ts'
import { type BookletPayload, toPayload } from '../../../src/booklet/payload.ts'
import { BookletPrint } from '../../../src/booklet/print/BookletPrint.tsx'
import { type EncodeQrResult, encodeQr } from '../../../src/booklet/qr.ts'
import { buildView } from '../../../src/booklet/view.ts'
import type { BookletView, CoverChapter } from '../../../src/booklet/viewTypes.ts'
import { CheckStateSchema } from '../../../src/check/index.ts'
import { loadPhrases } from '../../../src/phrases/load.ts'
import '../../../src/styles/tokens.css'
import type { BookletExpect } from './expect.ts'

const CLEAN_FILES: Readonly<Record<string, unknown>> = import.meta.glob(
  '/fixtures/examples/*/clean.json',
  { eager: true, import: 'default' },
)

type Built =
  | { readonly ok: true; readonly view: BookletView; readonly payload: BookletPayload }
  | { readonly ok: false; readonly reason: string }

// 예시 id로 뷰까지 만든다. 어느 단계든 실패하면 이유를 돌려준다
function buildExample(id: string): Built {
  const raw = CLEAN_FILES[`/fixtures/examples/${id}/clean.json`]
  if (raw === undefined) return { ok: false, reason: `unknown example: ${id}` }
  const parsed = CheckStateSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, reason: `invalid state: ${id}` }
  const loaded = loadPhrases()
  if (!loaded.ok) return { ok: false, reason: 'phrase data invalid' }
  const payload = toPayload(confirmAll(parsed.data))
  const built = buildView(payload, loaded.data)
  if (!built.ok) return { ok: false, reason: `missing: ${built.missing.join(', ')}` }
  return { ok: true, view: built.view, payload }
}

// AI 배지가 붙는 값인가: AI 번역 자유 문장(kind: free) 또는 자유 용법 약 문장(irregular + text)
function hasAiBadge(value: object): boolean {
  if (!('ai' in value) || value.ai !== true) return false
  const freeSentence = 'kind' in value && value.kind === 'free'
  const irregularMed = 'irregular' in value && value.irregular === true && 'text' in value
  return freeSentence || irregularMed
}

// 뷰 안에서 AI 배지가 붙는 문장 수(장 구조를 따라 내려가며 센다)
function countAi(value: unknown): number {
  if (Array.isArray(value)) {
    return value.reduce((sum: number, item: unknown) => sum + countAi(item), 0)
  }
  if (typeof value !== 'object' || value === null) return 0
  const own = hasAiBadge(value) ? 1 : 0
  return Object.values(value).reduce((sum: number, item: unknown) => sum + countAi(item), own)
}

function expectOf(view: BookletView, patientName: string | undefined, qr: string): BookletExpect {
  const cover = view.chapters.find((c): c is CoverChapter => c.id === 'cover')
  return {
    lang: view.lang,
    chapterTitles: view.chapters.map((c) => c.title),
    chapterIds: view.chapters.map((c) => c.id),
    disclaimer: view.labels.disclaimer,
    aiBadge: view.labels.aiBadge,
    aiNote: view.labels.aiNote,
    aiSentenceCount: countAi(view.chapters),
    wardPhone: cover?.wardPhone ?? '',
    patientName: patientName ?? null,
    qr,
  }
}

function Harness({ built, patientName }: { readonly built: Built; readonly patientName?: string }) {
  // QR은 비동기로 만든다. 풀리기 전에는 준비 완료를 적지 않는다
  const [qr, setQr] = useState<EncodeQrResult | undefined>()
  useEffect(() => {
    if (!built.ok) return
    let alive = true
    void encodeQr(built.payload, location.origin).then((result) => {
      if (alive) setQr(result)
    })
    return () => {
      alive = false
    }
  }, [built])
  if (!built.ok) return <p data-harness-error={built.reason}>{built.reason}</p>
  const ready = qr !== undefined
  return (
    <div
      data-ready={ready ? '' : undefined}
      data-booklet-expect={
        ready
          ? JSON.stringify(expectOf(built.view, patientName, qr.ok ? 'ok' : qr.reason))
          : undefined
      }
    >
      <BookletPrint
        view={built.view}
        patientName={patientName}
        qrSvg={qr?.ok ? qr.svg : undefined}
      />
    </div>
  )
}

const params = new URLSearchParams(location.search)
const name = params.get('name')
const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('루트 요소(#root)를 찾을 수 없습니다')
createRoot(rootElement).render(
  <StrictMode>
    <Harness
      built={buildExample(params.get('ex') ?? '')}
      patientName={name === null || name === '' ? undefined : name}
    />
  </StrictMode>,
)
