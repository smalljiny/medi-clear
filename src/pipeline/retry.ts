// 문장 하나 다시 처리(스펙 §3.3 retry.ts, 계획 S11·D10·D11).
// 실패했거나 [고치기]로 바뀐 free 문장 하나만 번역·역번역·단계 B를 다시 한다. 다른 문장은 건드리지 않는다
import { type CheckState, checkStageB } from '../check/index.ts'
import { isBlank } from '../check/state.ts'
import type { Lang, Sentence } from '../domain/index.ts'
import type { ApiErrorKind } from './aiClient.ts'
import { defaultPipelineApi, type PipelineApi } from './api.ts'
import { type TranslateOutcome, translateBatches } from './translateBatch.ts'
import type { TranslateDirection } from './translateContract.ts'
import {
  containsHangul,
  forwardText,
  isBackText,
  isForwardText,
  needsTranslation,
  translatedText,
} from './translateRules.ts'

export type RetrySentenceOptions = {
  api?: PipelineApi
}

/** 다시 처리 실패 오류(failedIds·빈 번역문은 aiFailed, D10) */
export type RetryError = { kind: ApiErrorKind }

export type RetrySentenceResult = {
  state: CheckState
  /** 마지막 호출이 실패했을 때 그 오류 */
  error?: RetryError
}

/** 번역 필드를 뺀 문장 */
type BaseSentence = Omit<Sentence, 'translated' | 'backTranslated'>

/** 다시 번역한 문장과 마지막 호출의 오류 */
type Retranslated = { sentence: Sentence; error?: RetryError }

/** 실패 결과의 오류 kind. 응답 누락·빈 번역문처럼 호출 오류가 없으면 aiFailed(D10) */
function errorOf(outcome: TranslateOutcome | undefined): RetryError {
  return { kind: outcome !== undefined && !outcome.ok ? outcome.error : 'aiFailed' }
}

/** 문장 하나를 한 방향으로 번역한다. translateBatches가 예외를 aiFailed로 받으므로 던지지 않는다 */
async function translateOne(
  id: string,
  text: string,
  direction: TranslateDirection,
  lang: Lang,
  api: PipelineApi,
): Promise<TranslateOutcome | undefined> {
  const outcomes = await translateBatches([{ id, text }], { direction, lang, api })
  return outcomes.get(id)
}

/** 번역문으로 back을 요청한다. 번역문이 1,200자를 넘으면 보내지 않고 backFailed(오류 없음, D11) */
async function retryBack(
  base: BaseSentence,
  translated: string,
  lang: Lang,
  api: PipelineApi,
): Promise<Retranslated> {
  const backFailed: Sentence = { ...base, translated, translateState: 'backFailed' }
  if (!isBackText(translated)) return { sentence: backFailed }
  const outcome = await translateOne(base.id, translated, 'back', lang, api)
  const backTranslated = translatedText(outcome)
  if (backTranslated === undefined) return { sentence: backFailed, error: errorOf(outcome) }
  return { sentence: { ...base, translated, backTranslated, translateState: 'ok' } }
}

/** 옛 번역을 지우고 ko를 forward → back 한다. ko가 forward 기준 밖이면 호출 없이 forwardFailed */
async function retryForward(
  base: BaseSentence,
  lang: Lang,
  api: PipelineApi,
): Promise<Retranslated> {
  const forwardFailed: Sentence = { ...base, translateState: 'forwardFailed' }
  if (!isForwardText(base.ko)) return { sentence: forwardFailed }
  const outcome = await translateOne(base.id, base.ko, 'forward', lang, api)
  const translated = forwardText(outcome)
  if (translated === undefined) return { sentence: forwardFailed, error: errorOf(outcome) }
  return retryBack(base, translated, lang, api)
}

/** backFailed이고 쓸 수 있는 번역문이 있으면 back만, 그 밖은 forward → back */
function retranslate(sentence: Sentence, lang: Lang, api: PipelineApi): Promise<Retranslated> {
  const { translated, backTranslated: _back, ...base } = sentence
  // 한글이 든 옛 번역문은 back에 보내지 않고 forward부터 다시 한다(FR-07)
  if (
    sentence.translateState === 'backFailed' &&
    !isBlank(translated) &&
    !containsHangul(translated)
  ) {
    return retryBack(base, translated, lang, api)
  }
  return retryForward(base, lang, api)
}

/**
 * free 문장 하나를 다시 번역·역번역하고 그 문장에만 단계 B를 다시 돌린다. 그 문장은 `confirmed: false`가 된다.
 * 없는 id, phrase·dose, notNeeded 문장은 호출 없이 입력 state를 그대로 돌려준다.
 * 실패하면 `error`에 마지막 호출의 오류 kind를 담는다. 예외를 던지지 않고 입력을 바꾸지 않는다
 */
export async function retrySentence(
  state: CheckState,
  id: string,
  { api = defaultPipelineApi }: RetrySentenceOptions = {},
): Promise<RetrySentenceResult> {
  const target = state.sentences.find((s) => s.id === id)
  if (target === undefined || !needsTranslation(target)) return { state }
  const { sentence, error } = await retranslate(target, state.input.lang, api)
  const replaced: CheckState = {
    ...state,
    sentences: state.sentences.map((s) => (s.id === id ? { ...sentence, confirmed: false } : s)),
  }
  const checked = checkStageB(replaced, id).state
  return error === undefined ? { state: checked } : { state: checked, error }
}
