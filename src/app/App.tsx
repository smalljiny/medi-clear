import { useReducer } from 'react'
import { OutputScreen } from '../output/OutputScreen.tsx'
import { ConfirmScreen } from './confirm/ConfirmScreen.tsx'
import { InputScreen } from './input/InputScreen.tsx'
import { ProcessingScreen } from './ProcessingScreen.tsx'
import {
  type AppAction,
  type AppState,
  appReducer,
  createInitialState,
  shouldWarnBeforeUnload,
  type View,
} from './state.ts'
import { TopBar } from './TopBar.tsx'
import { useBeforeUnload } from './useBeforeUnload.ts'
import { readPrefs } from './usePrefs.ts'
import { type RunPipelineControl, type RunPipelineFn, useRunPipeline } from './useRunPipeline.ts'

interface AppProps {
  /** 테스트에서 특정 화면부터 시작할 때 쓴다. 없으면 이 PC 기억으로 처음 상태를 만든다 */
  readonly initialState?: AppState
  /** 처리 실행 함수. 테스트에서 바꿔 끼우고, 없으면 실제 처리 흐름을 쓴다 */
  readonly runPipeline?: RunPipelineFn
}

export function App({ initialState, runPipeline }: AppProps) {
  // 처음 상태에만 쓰므로 구독하지 않고 한 번 읽는다
  const [state, dispatch] = useReducer(
    appReducer,
    undefined,
    () => initialState ?? createInitialState(readPrefs()),
  )
  useBeforeUnload(shouldWarnBeforeUnload(state))
  const pipeline = useRunPipeline(dispatch, runPipeline)

  // 처리 결과가 없으면 출력할 것이 없으므로 화면과 단계 표시 모두 확인으로 맞춘다
  const shown = state.view === 'output' && state.run === null ? 'confirm' : state.view

  return (
    <div className="app">
      <TopBar view={shown} />
      <main className="app__main">{renderScreen(shown, state, dispatch, pipeline)}</main>
    </div>
  )
}

function renderScreen(
  view: View,
  state: AppState,
  dispatch: (action: AppAction) => void,
  pipeline: RunPipelineControl,
) {
  switch (view) {
    case 'input':
      return <InputScreen state={state} dispatch={dispatch} onBuild={pipeline.start} />
    case 'processing':
      return <ProcessingScreen progress={pipeline.progress} />
    case 'confirm':
      return <ConfirmScreen />
    case 'output':
      return state.run === null ? null : (
        <OutputScreen state={state.run.state} onBack={() => dispatch({ type: 'backToConfirm' })} />
      )
  }
}
