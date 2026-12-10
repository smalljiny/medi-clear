// 처리 화면: 정리 → 검사 → 번역 → 역번역 단계와 번역·역번역의 완료 문장 수를 보인다(스펙 §3.3)
import { useEffect, useRef } from 'react'
import type { PipelineProgress } from '../pipeline/index.ts'
import { strings } from './strings.ko.ts'

type StageKey = keyof typeof strings.processing.stages

const STAGE_ORDER: readonly StageKey[] = ['organize', 'check', 'translate', 'back']

interface ProcessingScreenProps {
  /** 마지막 진행 알림. 아직 알림이 없으면 null(정리 단계로 본다) */
  readonly progress: PipelineProgress | null
}

// 끝남(done)은 확인 화면으로 넘어가기 직전이라 마지막 단계로 보인다
function stageOf(progress: PipelineProgress | null): StageKey {
  if (progress === null) return 'organize'
  return progress.stage === 'done' ? 'back' : progress.stage
}

function countOf(progress: PipelineProgress | null): string | null {
  if (progress === null) return null
  if (progress.stage !== 'translate' && progress.stage !== 'back') return null
  return strings.processing.sentenceCount(progress.done, progress.total)
}

export function ProcessingScreen({ progress }: ProcessingScreenProps) {
  const current = stageOf(progress)
  const count = countOf(progress)
  const t = strings.processing
  const headingRef = useRef<HTMLHeadingElement>(null)

  // 누른 버튼이 사라져 포커스가 body로 가지 않도록 처리 화면 제목으로 옮긴다
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  return (
    <div className="processing-screen">
      <h1 ref={headingRef} tabIndex={-1}>
        {strings.screens.processing}
      </h1>
      <ol className="processing-screen__stages" aria-label={t.stagesLabel}>
        {STAGE_ORDER.map((stage) => (
          <li key={stage} aria-current={stage === current ? 'step' : undefined}>
            {t.stages[stage]}
          </li>
        ))}
      </ol>
      {/* 단계 이름·문장 수가 바뀌면 화면 읽기 프로그램이 읽는다 */}
      <p className="processing-screen__status" aria-live="polite" aria-atomic="true">
        <span className="processing-screen__stage">{t.stages[current]}</span>
        {count !== null && <span className="processing-screen__count"> {count}</span>}
      </p>
    </div>
  )
}
