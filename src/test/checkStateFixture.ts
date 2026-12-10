import type { CheckState } from '../check/index.ts'

// 화면 테스트용 검사 상태: 문장·약 없이 병동 전화만 있어 출력 잠금이 풀린 상태(테스트 전용)
export function unlockedCheckState(): CheckState {
  return {
    input: {
      lang: 'en',
      memo: '술 금지',
      wardPhone: '02-000-0000',
      dischargeDate: '2026-12-10',
      checkedCodes: [],
      meds: [],
    },
    sentences: [],
    removed: [],
    results: [],
  }
}

// 병동 전화가 비어 출력 잠금(noWardPhone)이 걸린 상태(테스트 전용)
export function lockedCheckState(): CheckState {
  const state = unlockedCheckState()
  return { ...state, input: { ...state.input, wardPhone: '' } }
}
