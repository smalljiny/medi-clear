import type { Medication } from '../../domain/index.ts'
import { EDUCATION_CODE_ORDER } from './educationGroups.ts'

// P-3: 키워드는 낱말 시작에서만 맞춘다. 앞 글자가 문자열 시작·공백·문장부호·기호일 때다
const WORD_BOUNDARY = /[\s\p{P}\p{S}]/u

function startsWordAt(text: string, index: number): boolean {
  return index === 0 || WORD_BOUNDARY.test(text.charAt(index - 1))
}

// 의료 약어로 쓰이는 키워드: 바로 뒤(공백 하나 허용)에 이 말이 오면 다른 뜻이므로 맞추지 않는다
// 예: «술 후»·«술전»·«술부위»는 수술 후·수술 전·수술 부위다
const EXCLUDED_FOLLOWERS: Readonly<Record<string, RegExp>> = {
  술: /^\s?(후|전|부위)/u,
}

function isExcludedUse(text: string, index: number, keyword: string): boolean {
  if (!Object.hasOwn(EXCLUDED_FOLLOWERS, keyword)) return false
  const pattern = EXCLUDED_FOLLOWERS[keyword]
  return pattern?.test(text.slice(index + keyword.length)) === true
}

function containsAtWordStart(text: string, keyword: string): boolean {
  if (keyword.length === 0) return false
  let from = text.indexOf(keyword)
  while (from !== -1) {
    if (startsWordAt(text, from) && !isExcludedUse(text, from, keyword)) return true
    from = text.indexOf(keyword, from + 1)
  }
  return false
}

// 메모와 각 약 행 freeText를 줄바꿈으로 이어, 서로 붙어 새 낱말이 생기지 않게 한다.
// 붙여 넣은 글이 NFD(풀어 쓴 자모)여도 맞도록 NFC로 모은다
function targetText(memo: string, meds: readonly Pick<Medication, 'freeText'>[]): string {
  const freeTexts = meds.flatMap((med) => (med.freeText ? [med.freeText] : []))
  return [memo, ...freeTexts].join('\n').normalize('NFC')
}

/** 메모·처방 용법 글자에서 추천할 교육 코드를 EDUCATION_GROUPS 순서로 돌려준다 */
export function recommendCodes(
  memo: string,
  meds: readonly Pick<Medication, 'freeText'>[],
  keywords: Readonly<Record<string, readonly string[]>>,
): string[] {
  const text = targetText(memo, meds)
  return EDUCATION_CODE_ORDER.filter((code) =>
    (keywords[code] ?? []).some((keyword) => containsAtWordStart(text, keyword)),
  )
}

/** 해제 기록에 없는 추천 코드만 체크에 더한다. 기존 체크는 남기고 입력은 바꾸지 않는다 */
export function applyRecommendations(
  checked: readonly string[],
  recommended: readonly string[],
  dismissed: readonly string[],
): string[] {
  const added = recommended.filter(
    (code, index) =>
      !checked.includes(code) && !dismissed.includes(code) && recommended.indexOf(code) === index,
  )
  return [...checked, ...added]
}
