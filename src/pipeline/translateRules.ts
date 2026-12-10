// 번역 대상·번역 결과 판정 규칙(계획 S10·S11·D11). 처리 흐름(run)과 문장 다시 처리(retry)가 같은 기준을 쓴다
import { isBlank } from '../check/state.ts'
import type { Sentence } from '../domain/index.ts'
import type { TranslateOutcome } from './translateBatch.ts'
import {
  containsHangul,
  TRANSLATE_BACK_TEXT_MAX_LENGTH,
  TRANSLATE_TEXT_MAX_LENGTH,
} from './translateContract.ts'

export { containsHangul }

/** 코드 포인트 수가 1~max인가(translateContract의 길이 검사와 같은 기준) */
function withinLength(text: string, max: number): boolean {
  const length = Array.from(text).length
  return length >= 1 && length <= max
}

/** forward로 보낼 수 있는 한국어인가: 공백뿐이 아니고 1~300자(코드 포인트) */
export function isForwardText(ko: string): boolean {
  return !isBlank(ko) && withinLength(ko, TRANSLATE_TEXT_MAX_LENGTH)
}

/**
 * back으로 보낼 수 있는 번역문인가: 공백뿐이 아니고 1~1,200자(코드 포인트, D11)이며 한글이 없다.
 * 한글이 든 번역문을 back에 보내면 한국어 원문이 역번역 요청에 실린다(FR-07)
 */
export function isBackText(translated: string): boolean {
  return (
    !isBlank(translated) &&
    withinLength(translated, TRANSLATE_BACK_TEXT_MAX_LENGTH) &&
    !containsHangul(translated)
  )
}

/** 쓸 수 있는 번역문. 실패이거나 빈 번역문이면 undefined(번역 없음으로 본다) */
export function translatedText(outcome: TranslateOutcome | undefined): string | undefined {
  if (outcome === undefined || !outcome.ok || isBlank(outcome.text)) return undefined
  return outcome.text
}

/**
 * 쓸 수 있는 forward 번역문. translatedText에 더해 한글이 든 번역문도 번역 없음으로 본다:
 * 모델이 원문을 그대로 돌려주거나 일부를 한국어로 남기면 역번역 비교가 무력해지고 원문이 back에 실린다(FR-07)
 */
export function forwardText(outcome: TranslateOutcome | undefined): string | undefined {
  const text = translatedText(outcome)
  return text === undefined || containsHangul(text) ? undefined : text
}

/** 번역이 필요한 문장인가: free이고 notNeeded가 아님 */
export function needsTranslation(s: Sentence): boolean {
  return s.kind === 'free' && s.translateState !== 'notNeeded'
}
