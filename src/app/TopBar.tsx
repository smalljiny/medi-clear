import { StepIndicator } from './StepIndicator.tsx'
import type { View } from './state.ts'
import { strings } from './strings.ko.ts'

/** 흰 상단 바: 앱 이름과 단계 표시 */
export function TopBar({ view }: { view: View }) {
  return (
    <header className="top-bar">
      <span className="top-bar__name">{strings.app.name}</span>
      <StepIndicator view={view} />
    </header>
  )
}
