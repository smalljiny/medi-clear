// 6개 데이터 부분(언어 파일 5개 + 성분명 사전)을 처음 쓸 때 한 번 검증해 보관하는 로더와 문장 조회.
// 언어 파일은 checkLanguageFiles(배포 전 테스트와 같은 판정, R14·R15), 사전은 validateIngredients로 검사하고
// 두 부분의 오류를 한 목록으로 모은다. 잘못된 데이터는 결과 값으로만 알리고 예외를 던지지 않는다(R6·R7).
import enJson from '../data/i18n/en.json'
import koJson from '../data/i18n/ko.json'
import thJson from '../data/i18n/th.json'
import viJson from '../data/i18n/vi.json'
import zhJson from '../data/i18n/zh.json'
import ingredientsJson from '../data/ingredients.json'
import { checkLanguageFiles, isPlainObject } from './consistency'
import { type IngredientIndex, type PhraseDataIssue, validateIngredients } from './dictionary'
import type { Lang5, LanguageFile } from './schema'

/** 검증 전 원본 묶음: 언어별 파일과 사전 */
export type PhraseRaw = Readonly<Record<Lang5 | 'ingredients', unknown>>

/** 부분별 검증 결과. 검증을 통과한 부분만 남는다 */
export interface PhraseParts {
  readonly languages: Partial<Record<Lang5, LanguageFile>>
  readonly ingredients?: IngredientIndex
  readonly errors: readonly PhraseDataIssue[]
}

/** 6개 부분이 모두 정상일 때의 데이터 */
export interface PhraseData {
  readonly languages: Readonly<Record<Lang5, LanguageFile>>
  readonly ingredients: IngredientIndex
}

export type LoadPhrasesResult =
  | { readonly ok: true; readonly data: PhraseData }
  | { readonly ok: false; readonly errors: readonly PhraseDataIssue[] }

/** 원본 묶음을 부분마다 독립적으로 검증한다(순수 함수, 예외 없음) */
export function validateParts(raw: PhraseRaw): PhraseParts {
  // 계약 위반 호출(객체가 아닌 raw)도 6개 부분 오류로 보고한다
  const source: unknown = raw
  const parts = isPlainObject(source) ? source : {}
  const { ko, en, zh, vi, th } = parts
  const languageCheck = checkLanguageFiles({ ko, en, zh, vi, th })
  const dictionary = validateIngredients(parts.ingredients)
  return {
    languages: languageCheck.valid,
    ...(dictionary.ok ? { ingredients: dictionary.dict } : {}),
    errors: [...languageCheck.errors, ...(dictionary.ok ? [] : dictionary.errors)],
  }
}

// 오류가 없고 모든 부분이 있을 때만 완전한 데이터로 좁힌다.
// 두 검사기는 오류 없이 부분을 빠뜨리지 않으므로 부분 누락 검사는 타입 좁히기용 방어 코드다
function toResult(parts: PhraseParts): LoadPhrasesResult {
  const { ko, en, zh, vi, th } = parts.languages
  const { ingredients, errors } = parts
  if (errors.length > 0 || !ko || !en || !zh || !vi || !th || !ingredients) {
    return { ok: false, errors }
  }
  return { ok: true, data: { languages: { ko, en, zh, vi, th }, ingredients } }
}

let memo: { readonly parts: PhraseParts; readonly result: LoadPhrasesResult } | undefined

// 번들된 원본을 처음 쓸 때 한 번만 검증한다
function loaded() {
  if (memo === undefined) {
    const parts = validateParts({
      ko: koJson,
      en: enJson,
      zh: zhJson,
      vi: viJson,
      th: thJson,
      ingredients: ingredientsJson,
    })
    memo = { parts, result: toResult(parts) }
  }
  return memo
}

/** 번들 데이터의 부분별 검증 결과(조회 함수가 정상인 부분만 쓰도록) */
export function loadedParts(): PhraseParts {
  return loaded().parts
}

/** 번들 데이터 검증 결과. 같은 결과 객체를 계속 돌려준다 */
export function loadPhrases(): LoadPhrasesResult {
  return loaded().result
}

/** 교육 코드의 문장. 그 언어 부분이 깨졌거나 코드가 없으면 undefined */
export function phraseText(lang: Lang5, code: string): string | undefined {
  const { languages } = loadedParts()
  const file = Object.hasOwn(languages, lang) ? languages[lang] : undefined
  if (file === undefined) return undefined
  const education: Readonly<Record<string, string>> = file.education
  return Object.hasOwn(education, code) ? education[code] : undefined
}
