// 처리 흐름(스펙 §3.3 run.ts, 계획 S10·D9·D11): 정리 → 문장 만들기 → 단계 A → 번역 → 역번역 → 단계 B.
// 같은 입력·같은 API 응답이면 묶음 완료 순서와 관계없이 같은 state를 돌려준다. 입력은 바꾸지 않는다
import { type CheckState, checkStageA, checkStageB } from '../check/index.ts'
import { isBlank } from '../check/state.ts'
import type { BookletInput, Lang, Sentence } from '../domain/index.ts'
import type { ApiErrorKind, CallApiResult } from './aiClient.ts'
import { defaultPipelineApi, type PipelineApi } from './api.ts'
import { buildState } from './build.ts'
import type { OrganizeResponse } from './organizeContract.ts'
import {
  type TranslateBatchItem,
  type TranslateOutcome,
  translateBatches,
} from './translateBatch.ts'
import {
  TRANSLATE_BACK_TEXT_MAX_LENGTH,
  TRANSLATE_TEXT_MAX_LENGTH,
  type TranslateDirection,
} from './translateContract.ts'

/**
 * 진행률 알림. 순서는 organize → check → translate… → back… → done.
 * translate·back은 단계 시작에 `done: 0`, 묶음이 끝날 때마다 누적 문장 수로 알린다(대상이 0개면 0/0 한 번)
 */
export type PipelineProgress =
  | { stage: 'organize' }
  | { stage: 'check' }
  | { stage: 'translate'; done: number; total: number }
  | { stage: 'back'; done: number; total: number }
  | { stage: 'done' }

export type RunPipelineOptions = {
  api?: PipelineApi
  /** 진행률 콜백. 던진 예외는 무시한다(표시 오류가 결과를 바꾸지 않게) */
  onProgress?: (progress: PipelineProgress) => void
}

export type RunPipelineResult =
  | { ok: true; state: CheckState }
  | { ok: false; error: { kind: ApiErrorKind } }

type Outcomes = ReadonlyMap<string, TranslateOutcome>

/** 코드 포인트 수(translateContract의 길이 검사와 같은 기준) */
function codePointLength(text: string): number {
  return Array.from(text).length
}

function withinLength(text: string, max: number): boolean {
  const length = codePointLength(text)
  return length >= 1 && length <= max
}

/** 진행률 콜백을 부르되 예외는 삼킨다 */
function notifier(onProgress: RunPipelineOptions['onProgress']) {
  return (progress: PipelineProgress): void => {
    try {
      onProgress?.(progress)
    } catch {
      // 진행률 표시 오류는 처리 흐름에 영향을 주지 않는다
    }
  }
}

/** 정리 API. 예상과 달리 던지거나 거절해도 aiFailed로 받는다 */
async function organize(api: PipelineApi, memo: string): Promise<CallApiResult<OrganizeResponse>> {
  try {
    return await api.organize(memo)
  } catch {
    return { ok: false, error: { kind: 'aiFailed' } }
  }
}

/** 한 방향 번역을 돌리며 시작(0/total)과 묶음마다 진행률을 알린다 */
async function translateStage(
  items: readonly TranslateBatchItem[],
  direction: TranslateDirection,
  lang: Lang,
  api: PipelineApi,
  notify: (progress: PipelineProgress) => void,
): Promise<Outcomes> {
  const stage = direction === 'forward' ? 'translate' : 'back'
  const total = items.length
  notify({ stage, done: 0, total })
  if (total === 0) return new Map()
  return translateBatches(items, {
    direction,
    lang,
    api,
    onBatchDone: (done) => notify({ stage, done, total }),
  })
}

/** forward 대상: 번역이 필요한 free 문장 중 ko가 공백뿐이 아니고 1~300자 */
function forwardItems(sentences: readonly Sentence[]): TranslateBatchItem[] {
  return sentences
    .filter(
      (s) => needsTranslation(s) && !isBlank(s.ko) && withinLength(s.ko, TRANSLATE_TEXT_MAX_LENGTH),
    )
    .map((s) => ({ id: s.id, text: s.ko }))
}

/** back 대상: forward 성공 중 번역문이 1~1,200자(D11). 넘는 번역문은 보내지 않고 backFailed가 된다 */
function backItems(forward: Outcomes): TranslateBatchItem[] {
  return [...forward].flatMap(([id, outcome]) => {
    const text = translatedText(outcome)
    return text !== undefined && withinLength(text, TRANSLATE_BACK_TEXT_MAX_LENGTH)
      ? [{ id, text }]
      : []
  })
}

/** 쓸 수 있는 번역문. 실패이거나 빈 번역문이면 undefined(번역 없음으로 본다) */
function translatedText(outcome: TranslateOutcome | undefined): string | undefined {
  if (outcome === undefined || !outcome.ok || isBlank(outcome.text)) return undefined
  return outcome.text
}

function needsTranslation(s: Sentence): boolean {
  return s.kind === 'free' && s.translateState !== 'notNeeded'
}

/** 번역 결과를 문장 하나에 반영한다. 실패 단계에 따라 forwardFailed·backFailed·ok */
function applyOutcome(s: Sentence, forward: Outcomes, back: Outcomes): Sentence {
  if (!needsTranslation(s)) return s
  const { translated: _t, backTranslated: _b, ...base } = s
  const translated = translatedText(forward.get(s.id))
  if (translated === undefined) return { ...base, translateState: 'forwardFailed' }
  const backTranslated = translatedText(back.get(s.id))
  if (backTranslated === undefined) return { ...base, translated, translateState: 'backFailed' }
  return { ...base, translated, backTranslated, translateState: 'ok' }
}

/** free 문장마다 문장 순서로 단계 B를 돌린다 */
function runStageB(state: CheckState): CheckState {
  return state.sentences
    .filter(needsTranslation)
    .reduce((acc, s) => checkStageB(acc, s.id).state, state)
}

/**
 * 메모를 정리하고 문장을 만들어 검사·번역·역번역한 확인 화면 상태를 돌려준다.
 * 정리 실패(예외 포함)는 번역을 부르지 않고 `{ ok: false, error }`. 번역 실패는 문장별 translateState로 남는다.
 * API 호출 오류(예외 포함)로는 던지지 않는다. 입력을 바꾸지 않는다
 */
export async function runPipeline(
  input: BookletInput,
  { api = defaultPipelineApi, onProgress }: RunPipelineOptions = {},
): Promise<RunPipelineResult> {
  const notify = notifier(onProgress)
  notify({ stage: 'organize' })
  const organized = await organize(api, input.memo)
  if (!organized.ok) return { ok: false, error: organized.error }

  notify({ stage: 'check' })
  const stageA = checkStageA(buildState(input, organized.data)).state
  const forward = await translateStage(
    forwardItems(stageA.sentences),
    'forward',
    input.lang,
    api,
    notify,
  )
  const back = await translateStage(backItems(forward), 'back', input.lang, api, notify)
  const translated: CheckState = {
    ...stageA,
    sentences: stageA.sentences.map((s) => applyOutcome(s, forward, back)),
  }
  const state = runStageB(translated)
  notify({ stage: 'done' })
  return { ok: true, state }
}
