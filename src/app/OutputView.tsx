// 출력 단계 화면: 다른 화면과 같이 h1 제목을 두고 출력 화면 C(src/output/OutputScreen)를 그린다.
// 제목은 눈에 보이지 않게 숨기고(출력 도구 줄이 맨 위에 오도록), 인쇄 때는 출력 화면 밖 요소라서
// src/output/output.css 인쇄 규칙으로 숨는다
import type { CheckState } from '../check/index.ts'
import { OutputScreen } from '../output/OutputScreen.tsx'
import { strings } from './strings.ko.ts'
import { useHeadingFocus } from './useHeadingFocus.ts'

interface OutputViewProps {
  readonly state: CheckState
  readonly onBack: () => void
}

export function OutputView({ state, onBack }: OutputViewProps) {
  const headingRef = useHeadingFocus()

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="visually-hidden">
        {strings.screens.output}
      </h1>
      <OutputScreen state={state} onBack={onBack} />
    </>
  )
}
