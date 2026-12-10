import type { View } from './state.ts'
import { strings } from './strings.ko.ts'

type Step = 'input' | 'confirm' | 'output'

const STEPS: readonly Step[] = ['input', 'confirm', 'output']

export function StepIndicator({ view }: { view: View }) {
  // 처리 화면은 입력 단계에 속한다(계획 P-8)
  const current: Step = view === 'processing' ? 'input' : view
  return (
    <nav className="step-indicator" aria-label={strings.steps.label}>
      <ol>
        {STEPS.map((step) => (
          <li key={step} aria-current={step === current ? 'step' : undefined}>
            {strings.steps[step]}
          </li>
        ))}
      </ol>
    </nav>
  )
}
