// lockSummary의 개수 기준이 computeLock 판정과 어긋나지 않는지 예시 상태 전체로 검사한다
import { describe, expect, it } from 'vitest'
import { confirmAll } from '../../fixtures/booklet/confirmAll.ts'
import { CLEAN_IDS, loadClean } from '../../fixtures/examples/checkFixtures.ts'
import { type CheckState, computeLock } from '../check/index.ts'
import { countRed, countUnconfirmed } from './lockSummary.ts'

// 첫 문장에 빨강 사유(R1), 둘째 문장에 DATA 사유만 넣는다
function withInjected(state: CheckState): CheckState {
  return {
    ...state,
    sentences: state.sentences.map((s, i) => {
      if (i === 0)
        return { ...s, reasons: [...s.reasons, { rule: 'R1' as const, message: '숫자' }] }
      if (i === 1) return { ...s, reasons: [{ rule: 'DATA' as const, message: '틀' }] }
      return s
    }),
  }
}

// 빨강을 넣은 첫 문장을 뺀다
function withFirstRemoved(state: CheckState): CheckState {
  const first = state.sentences[0]
  if (first === undefined) throw new Error('문장이 없다')
  return { ...state, removed: [...state.removed, { id: first.id }] }
}

const VARIANTS: readonly (readonly [
  string,
  (clean: CheckState, confirmed: CheckState) => CheckState,
])[] = [
  ['원본', (clean) => clean],
  ['확인 완료', (_clean, confirmed) => confirmed],
  ['빨강 주입', (_clean, confirmed) => withInjected(confirmed)],
  ['빨강 주입 뒤 뺌', (_clean, confirmed) => withFirstRemoved(withInjected(confirmed))],
]

// 예시마다 원본·확인 상태를 한 번 만들고, 상태마다 computeLock을 한 번 계산해 두 검사가 같이 쓴다
const CASES = CLEAN_IDS.flatMap((id) => {
  const clean = loadClean(id)
  const confirmed = confirmAll(clean)
  return VARIANTS.map(([label, make]) => {
    const state = make(clean, confirmed)
    return { name: `${id} ${label}`, state, check: computeLock(state) }
  })
})

describe('lockSummary와 computeLock의 일관성', () => {
  it.each(CASES)('$name: red 잠금 여부 = 빨강 개수 > 0', ({ state, check }) => {
    expect(check.lockReasons.includes('red')).toBe(countRed(state, check) > 0)
  })

  it.each(CASES)('$name: unconfirmed 잠금 여부 = 미확인 개수 > 0', ({ state, check }) => {
    expect(check.lockReasons.includes('unconfirmed')).toBe(countUnconfirmed(state) > 0)
  })

  it('빨강 주입 상태는 빨강 1개 이상으로 센다', () => {
    const state = withInjected(confirmAll(loadClean('ex01')))
    expect(countRed(state, computeLock(state))).toBeGreaterThanOrEqual(1)
  })
})
