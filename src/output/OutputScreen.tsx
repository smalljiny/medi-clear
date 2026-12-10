// #6 머지 시 #6 컴포넌트로 교체되는 임시 화면
// (output-patient #6이 같은 경로·같은 props의 출력 화면 C를 만든다. 문구도 교체와 함께 사라지도록 이 파일에 둔다)
import { type CheckState, computeLock } from '../check/index.ts'
import type { LockReason } from '../domain/index.ts'

const LOCK_REASON_LABELS: Readonly<Record<LockReason, string>> = {
  unconfirmed: '확인 안 된 줄',
  red: '빨강 줄',
  noWardPhone: '병동 전화 없음',
  missingTemplate: '문장 틀 없음',
}

export function OutputScreen({ state, onBack }: { state: CheckState; onBack: () => void }) {
  const { outputLocked, lockReasons } = computeLock(state)
  return (
    <section>
      <h1>출력</h1>
      <p>
        {outputLocked
          ? `출력 잠금: ${lockReasons.map((reason) => LOCK_REASON_LABELS[reason]).join(', ')}`
          : '출력 잠금 풀림'}
      </p>
      <button type="button" onClick={onBack}>
        확인으로 돌아가기
      </button>
    </section>
  )
}
