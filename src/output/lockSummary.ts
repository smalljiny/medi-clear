// 출력 잠금 사유를 의료진 화면 문구로 바꾼다. 개수 기준은 computeLock과 같다(빼지 않은 대상만 센다).
// src/check/lock.ts의 isLockingRed·visibleKeys 기준과 같게 유지해야 한다(lockSummary.test.ts가 일관성을 검사한다).
// TODO: 후속으로 computeLock이 개수를 돌려주거나 isLockingRed·targetKey를 export하면 이 복제와 일관성 테스트를 지운다
import type { CheckState } from '../check/index.ts'
import { statusOf } from '../check/state.ts'
import type { BookletCheck, CheckTarget, LockReason, Reason } from '../domain/index.ts'

// 빨강 잠금에 세는 사유: 빨강 등급이고 DATA가 아닌 것(computeLock과 같은 기준)
function isLockingRed(reason: Reason): boolean {
  return reason.rule !== 'DATA' && statusOf([reason], 'free') === 'red'
}

function keyOf(target: CheckTarget): string {
  return target.kind === 'sentence' ? `sentence:${target.id}` : `med:${target.index}`
}

/** 빼지 않은 문장과 약 표 행 중 확인 전인 것의 수 */
export function countUnconfirmed(state: CheckState): number {
  const removedIds = new Set(state.removed.map((entry) => entry.id))
  const sentences = state.sentences.filter((s) => !removedIds.has(s.id) && !s.confirmed).length
  const meds = state.input.meds.filter((med) => !med.confirmed).length
  return sentences + meds
}

/** 빼지 않은 대상 중 빨강 잠금 사유가 있는 대상의 수(대상 하나는 사유가 여럿이어도 1개) */
export function countRed(state: CheckState, check: BookletCheck): number {
  const removedIds = new Set(state.removed.map((entry) => entry.id))
  const visibleSentences = state.sentences.filter((s) => !removedIds.has(s.id))
  const visibleKeys = new Set([
    ...visibleSentences.map((s) => keyOf({ kind: 'sentence', id: s.id })),
    ...state.input.meds.map((_med, index) => keyOf({ kind: 'med', index })),
  ])
  const fromResults = check.results
    .filter((r) => visibleKeys.has(keyOf(r.target)) && r.reasons.some(isLockingRed))
    .map((r) => keyOf(r.target))
  const fromSentences = visibleSentences
    .filter((s) => s.reasons.some(isLockingRed))
    .map((s) => keyOf({ kind: 'sentence', id: s.id }))
  return new Set([...fromResults, ...fromSentences]).size
}

/** 잠금 사유 하나를 화면 문구로 */
export function lockReasonText(reason: LockReason, state: CheckState, check: BookletCheck): string {
  switch (reason) {
    case 'unconfirmed':
      return `확인 안 한 줄 ${countUnconfirmed(state)}개`
    case 'red':
      return `빨강 ${countRed(state, check)}개`
    case 'noWardPhone':
      return '병동 전화 없음'
    case 'missingTemplate':
      return '문장 틀 없음'
  }
}
