// 의료진 화면 앱 상태와 화면 전환 리듀서(스펙 §3.1, 계획 P-2). 모든 액션은 새 객체를 돌려준다
import type { CheckState } from '../check/index.ts'
import type { Lang, Medication, MedSource } from '../domain/index.ts'
import type { ApiErrorKind } from '../pipeline/index.ts'
import type { KrCoreItemError } from '../prescription/krcore.ts'
import { todayLocal } from './date.ts'

export type View = 'input' | 'processing' | 'confirm' | 'output'

/** 입력 칸 값을 문자열 그대로 담는 폼 상태(검증은 [책자 만들기] 때 한 곳에서 한다) */
export interface DraftForm {
  readonly memo: string
  readonly lang: string
  readonly checkedCodes: readonly string[]
  readonly dischargeDate: string
  readonly patientName: string
  readonly nextVisitDate: string
  readonly nextVisitTime: string
  readonly nextVisitDept: string
  readonly allergies: string
  readonly procedures: string
  readonly wardPhone: string
}

/** 처방 읽기 결과 */
export interface RxState {
  readonly source: MedSource
  readonly meds: readonly Medication[]
  readonly errors: readonly KrCoreItemError[]
  readonly sourceText: string
  readonly removedCount: number
}

export interface AppState {
  readonly view: View
  readonly draft: DraftForm
  /** 의료진이 해제한 추천 교육 코드 */
  readonly dismissedCodes: readonly string[]
  readonly rx: RxState | null
  readonly run: { readonly state: CheckState } | null
  readonly error: ApiErrorKind | null
}

export type AppAction =
  | { type: 'editDraft'; patch: Partial<DraftForm> }
  | { type: 'setRx'; rx: RxState | null }
  | { type: 'startProcessing' }
  | { type: 'processingFailed'; kind: ApiErrorKind }
  | { type: 'processingDone'; state: CheckState }
  | { type: 'updateRun'; state: CheckState }
  | { type: 'goOutput' }
  | { type: 'backToConfirm' }
  | { type: 'dismissCode'; code: string }

/** 이 PC에 기억한 값(병동 전화·마지막 언어) */
export interface Prefs {
  readonly wardPhone?: string
  readonly lang?: Lang
}

/** 처음 상태. 퇴원일 기본값은 오늘(테스트에서 바꿔 넣는다) */
export function createInitialState(prefs: Prefs, today: string = todayLocal()): AppState {
  return {
    view: 'input',
    draft: {
      memo: '',
      lang: prefs.lang ?? '',
      checkedCodes: [],
      dischargeDate: today,
      patientName: '',
      nextVisitDate: '',
      nextVisitTime: '',
      nextVisitDept: '',
      allergies: '',
      procedures: '',
      wardPhone: prefs.wardPhone ?? '',
    },
    dismissedCodes: [],
    rx: null,
    run: null,
    error: null,
  }
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'editDraft':
      return { ...state, draft: { ...state.draft, ...action.patch } }
    case 'setRx':
      // 처리를 시작한 뒤 늦게 끝난 처방 읽기가 처리에 쓴 처방과 다른 값으로 바꾸지 못하게 한다
      return state.view === 'input' ? { ...state, rx: action.rx } : state
    case 'startProcessing':
      return { ...state, view: 'processing', error: null }
    case 'processingFailed':
      // 입력·처방·해제 기록은 그대로 두고 입력 화면에서 오류를 보인다
      return { ...state, view: 'input', error: action.kind }
    case 'processingDone':
      return { ...state, view: 'confirm', run: { state: action.state }, error: null }
    case 'updateRun':
      return { ...state, run: { state: action.state } }
    case 'goOutput':
      // 처리 결과 없이 출력 화면으로 갈 수 없다
      return { ...state, view: state.run === null ? state.view : 'output' }
    case 'backToConfirm':
      return { ...state, view: 'confirm' }
    case 'dismissCode':
      return state.dismissedCodes.includes(action.code)
        ? { ...state }
        : { ...state, dismissedCodes: [...state.dismissedCodes, action.code] }
  }
}

/** 화면을 떠날 때 경고할지: 메모를 적었거나 처리 결과가 있을 때 */
export function shouldWarnBeforeUnload(state: AppState): boolean {
  return state.draft.memo !== '' || state.run !== null
}
