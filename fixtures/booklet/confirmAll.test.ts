// 확인을 마친 예시 검사 상태 픽스처(confirmAll·withInput) 테스트
import { describe, expect, it } from 'vitest'
import { type CheckState, computeLock } from '../../src/check/index.ts'
import { CLEAN_IDS, loadClean, runAll } from '../examples/checkFixtures.ts'
import { confirmAll, withInput } from './confirmAll.ts'

// 확인 표시를 뺀 비교용 문장 목록
const ignoreConfirmed = (sentences: CheckState['sentences']) =>
  sentences.map((s) => ({ ...s, confirmed: true }))

describe('confirmAll', () => {
  it.each(CLEAN_IDS)('%s: 모두 확인되어 잠금이 풀리고 판정은 runAll과 같다', (id) => {
    const clean = loadClean(id)
    const state = confirmAll(clean)
    const lock = computeLock(state)
    expect(lock.lockReasons).toEqual([])
    expect(lock.outputLocked).toBe(false)
    expect(state.sentences.every((sentence) => sentence.confirmed)).toBe(true)
    expect(state.input.meds.every((med) => med.confirmed)).toBe(true)

    const expected = runAll(clean).state
    expect(state.results).toEqual(expected.results)
    expect(state.removed).toEqual(expected.removed)
    expect(ignoreConfirmed(state.sentences)).toEqual(ignoreConfirmed(expected.sentences))
  })

  it('입력 상태를 바꾸지 않는다', () => {
    const clean = loadClean('ex01')
    const before = structuredClone(clean)
    confirmAll(clean)
    expect(clean).toEqual(before)
  })

  it('confirmAll 전 원본 상태는 unconfirmed로 잠겨 있다(대조군)', () => {
    expect(computeLock(loadClean('ex01')).lockReasons).toContain('unconfirmed')
  })
})

describe('withInput', () => {
  it('환자 이름과 다음 진료만 바꾼 새 상태를 돌려준다', () => {
    const state = confirmAll(loadClean('ex02'))
    const before = structuredClone(state)
    const nextVisit = { date: '2027-01-05', time: '09:30' }
    const result = withInput(state, { patientName: 'Jane Roe', nextVisit })
    expect(result).toEqual({
      ...before,
      input: { ...before.input, patientName: 'Jane Roe', nextVisit },
    })
    expect(state).toEqual(before)
  })

  it('패치에 없는 필드는 그대로 둔다', () => {
    const state = withInput(confirmAll(loadClean('ex03')), { patientName: 'A' })
    const result = withInput(state, { nextVisit: { date: '2027-02-01' } })
    expect(result.input.patientName).toBe('A')
    expect(result.input.nextVisit).toEqual({ date: '2027-02-01' })
  })

  it('두 필드 밖의 키는 무시한다', () => {
    const state = confirmAll(loadClean('ex04'))
    const patch = { patientName: 'B', wardPhone: '' } as Parameters<typeof withInput>[1]
    const result = withInput(state, patch)
    expect(result.input.wardPhone).toBe(state.input.wardPhone)
    expect(result.input.patientName).toBe('B')
  })

  it('이름과 다음 진료를 지정해도 출력 잠금은 그대로 풀려 있다', () => {
    const result = withInput(confirmAll(loadClean('ex05')), {
      patientName: 'Jane Roe',
      nextVisit: { date: '2026-12-20', time: '09:30' },
    })
    expect(computeLock(result).outputLocked).toBe(false)
  })
})
