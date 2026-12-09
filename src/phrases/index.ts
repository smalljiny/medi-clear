// 검수 문장 데이터의 공개 API.
//
// 호출자 계약:
// - 먼저 loadPhrases()를 확인한다. `ok: false`이면 조회·채우기 함수(phraseText·lookupIngredient·fillDose)를
//   부르지 않고 errors로 출력을 차단한다(FR-19).
// - 깨진 데이터에서도 공개 함수는 예외를 던지지 않지만(R6), 그때의 반환값은 방어 동작일 뿐이다.
//   특히 lookupIngredient의 `ingredientUnknown`은 loadPhrases().ok일 때만 "사전에 없는 제품"을 뜻한다.
// - 오류는 결과 값(PhraseDataIssue 목록)으로만 알린다. 오류 클래스·판별 함수는 두지 않는다.
export type {
  IngredientEntry,
  IngredientLookupResult,
  PhraseDataIssue,
} from './dictionary'
export type { FillDoseResult, MissingField } from './fillDose'
export { fillDose } from './fillDose'
export { lookupIngredient } from './ingredients'
export type { LoadPhrasesResult, PhraseData } from './load'
export { loadPhrases, phraseText } from './load'
