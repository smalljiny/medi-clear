import { describe, expect, it, vi } from 'vitest'
import type { Medication } from '../domain/index.ts'
import { unlockedCheckState } from '../test/checkStateFixture.ts'
import {
  type AppAction,
  type AppState,
  appReducer,
  createInitialState,
  type RxState,
  shouldWarnBeforeUnload,
} from './state.ts'

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

const med: Medication = {
  productName: '노바스크정5밀리그램',
  dose: 1,
  unitCode: 'TAB',
  frequency: 1,
  slots: [{ slot: 'morning' }],
  days: 7,
  irregular: false,
  confirmed: false,
  manualFields: [],
  source: 'krcore',
}

const rx: RxState = {
  source: 'krcore',
  meds: [med],
  errors: [{ index: 1, reason: 'invalidMedication' }],
  sourceText: '노바스크정',
  removedCount: 0,
}

// 입력 화면에서 메모·처방·해제 기록이 있는 상태
function filledState(overrides: Partial<AppState> = {}): AppState {
  const base = createInitialState({ wardPhone: '02-123-4567', lang: 'vi' })
  return deepFreeze({
    ...base,
    draft: { ...base.draft, memo: '술 금지' },
    rx,
    dismissedCodes: ['NO_ALCOHOL'],
    ...overrides,
  })
}

describe('createInitialState', () => {
  it('빈 입력 화면 상태로 시작한다(퇴원일은 받은 오늘 날짜)', () => {
    const state = createInitialState({}, '2026-12-10')

    expect(state.view).toBe('input')
    expect(state.draft).toEqual({
      memo: '',
      lang: '',
      checkedCodes: [],
      dischargeDate: '2026-12-10',
      patientName: '',
      nextVisitDate: '',
      nextVisitTime: '',
      nextVisitDept: '',
      allergies: '',
      procedures: '',
      wardPhone: '',
    })
    expect(state.dismissedCodes).toEqual([])
    expect(state.rx).toBeNull()
    expect(state.run).toBeNull()
    expect(state.error).toBeNull()
  })

  it('오늘 날짜를 주지 않으면 퇴원일 기본값은 현지 오늘 날짜다', () => {
    // 자정을 넘기는 순간에도 흔들리지 않게 시각을 고정한다
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59))
      expect(createInitialState({}).draft.dischargeDate).toBe('2026-12-31')
    } finally {
      vi.useRealTimers()
    }
  })

  it('이 PC에 기억한 병동 전화·언어로 입력 칸을 채운다', () => {
    const state = createInitialState({ wardPhone: '02-123-4567', lang: 'th' })

    expect(state.draft.wardPhone).toBe('02-123-4567')
    expect(state.draft.lang).toBe('th')
  })
})

describe('appReducer', () => {
  it('editDraft는 고친 칸만 바꾼 새 draft를 돌려준다', () => {
    const state = filledState()

    const next = appReducer(state, { type: 'editDraft', patch: { patientName: '응우옌' } })

    expect(next).not.toBe(state)
    expect(next.draft).toEqual({ ...state.draft, patientName: '응우옌' })
    expect(next.view).toBe('input')
  })

  it('setRx는 처방 읽기 결과를 바꾸고 null로 지울 수 있다', () => {
    const state = filledState({ rx: null })

    const withRx = appReducer(state, { type: 'setRx', rx })
    expect(withRx.rx).toEqual(rx)
    expect(withRx.view).toBe('input')

    const cleared = appReducer(deepFreeze(withRx), { type: 'setRx', rx: null })
    expect(cleared.rx).toBeNull()
  })

  it('setRx는 입력 화면이 아니면 무시한다(처리 시작 뒤 늦게 끝난 처방 읽기)', () => {
    const state = deepFreeze(filledState({ rx: null, view: 'processing' }))

    const next = appReducer(state, { type: 'setRx', rx })

    expect(next.rx).toBeNull()
    expect(next.view).toBe('processing')
  })

  it('startProcessing은 처리 화면으로 가고 이전 오류를 지운다', () => {
    const state = filledState({ error: 'timeout' })

    const next = appReducer(state, { type: 'startProcessing' })

    expect(next.view).toBe('processing')
    expect(next.error).toBeNull()
  })

  it('processingFailed는 draft·rx·dismissedCodes를 그대로 두고 입력 화면에 오류를 담는다', () => {
    const state = filledState({ view: 'processing' })

    const next = appReducer(state, { type: 'processingFailed', kind: 'rateLimited' })

    expect(next.view).toBe('input')
    expect(next.error).toBe('rateLimited')
    expect(next.draft).toEqual(state.draft)
    expect(next.rx).toEqual(state.rx)
    expect(next.dismissedCodes).toEqual(state.dismissedCodes)
  })

  it('processingDone은 처리 결과를 run에 담고 확인 화면으로 간다', () => {
    const checkState = unlockedCheckState()
    const state = filledState({ view: 'processing', error: 'network' })

    const next = appReducer(state, { type: 'processingDone', state: checkState })

    expect(next.view).toBe('confirm')
    expect(next.run).toEqual({ state: checkState })
    expect(next.error).toBeNull()
  })

  it('updateRun은 화면을 바꾸지 않고 run 상태만 바꾼다', () => {
    const state = filledState({ view: 'confirm', run: { state: unlockedCheckState() } })
    const changed = { ...unlockedCheckState(), removed: [{ id: 's1' }] }

    const next = appReducer(state, { type: 'updateRun', state: changed })

    expect(next.view).toBe('confirm')
    expect(next.run).toEqual({ state: changed })
  })

  it('goOutput은 처리 결과가 있으면 출력 화면으로 간다', () => {
    const state = filledState({ view: 'confirm', run: { state: unlockedCheckState() } })

    expect(appReducer(state, { type: 'goOutput' }).view).toBe('output')
  })

  it('goOutput은 처리 결과가 없으면 화면을 바꾸지 않는다', () => {
    const state = filledState()

    const next = appReducer(state, { type: 'goOutput' })

    expect(next).not.toBe(state)
    expect(next.view).toBe('input')
  })

  it('backToConfirm은 확인 화면으로 돌아간다', () => {
    const state = filledState({ view: 'output', run: { state: unlockedCheckState() } })

    expect(appReducer(state, { type: 'backToConfirm' }).view).toBe('confirm')
  })

  it('dismissCode는 해제한 코드를 한 번만 기록한다', () => {
    const state = filledState()

    const added = appReducer(state, { type: 'dismissCode', code: 'NO_DRIVING' })
    expect(added.dismissedCodes).toEqual(['NO_ALCOHOL', 'NO_DRIVING'])

    const again = appReducer(deepFreeze(added), { type: 'dismissCode', code: 'NO_DRIVING' })
    expect(again.dismissedCodes).toEqual(['NO_ALCOHOL', 'NO_DRIVING'])
  })

  const allActions: AppAction[] = [
    { type: 'editDraft', patch: { memo: '새 메모' } },
    { type: 'setRx', rx },
    { type: 'startProcessing' },
    { type: 'processingFailed', kind: 'aiFailed' },
    { type: 'processingDone', state: unlockedCheckState() },
    { type: 'updateRun', state: unlockedCheckState() },
    { type: 'goOutput' },
    { type: 'backToConfirm' },
    { type: 'dismissCode', code: 'NO_ALCOHOL' },
  ]

  it.each(allActions.map((action) => [action.type, action] as const))(
    '%s는 얼린 입력 상태를 바꾸지 않고 새 객체를 돌려준다',
    (_type, action) => {
      const state = filledState({ run: { state: unlockedCheckState() } })
      const snapshot = structuredClone(state)

      const next = appReducer(state, action)

      expect(next).not.toBe(state)
      expect(state).toEqual(snapshot)
    },
  )
})

describe('shouldWarnBeforeUnload', () => {
  it('메모가 비었고 처리 결과가 없으면 경고하지 않는다', () => {
    expect(shouldWarnBeforeUnload(createInitialState({}))).toBe(false)
  })

  it('메모가 있으면 경고한다', () => {
    expect(shouldWarnBeforeUnload(filledState())).toBe(true)
  })

  it('처리 결과가 있으면 메모가 비어도 경고한다', () => {
    const base = createInitialState({})
    expect(shouldWarnBeforeUnload({ ...base, run: { state: unlockedCheckState() } })).toBe(true)
  })
})
