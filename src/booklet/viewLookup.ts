// 책자 뷰가 함께 쓰는 조회 함수: 영역 키 조회, fixed 점 경로 문구, 사전 성분 항목
import { isPlainObject } from '../phrases/consistency.ts'
import type { IngredientIndex } from '../phrases/dictionary.ts'
import type { LanguageFile } from '../phrases/schema.ts'
import type { PayloadMedId } from './payload.ts'

type Lookup = Readonly<Record<string, string>>
type IngredientEntry = IngredientIndex['entries'][string]

// 프로토타입 키(`toString` 등)를 값으로 잡지 않는 조회
export const own = (table: Lookup, key: string): string | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined

/** `fixed`의 점 경로(예: chapters.cover) 문구. 중간 단계가 없거나 문자열이 아니면 undefined */
export function fixedText(file: LanguageFile, path: string): string | undefined {
  const found = path.split('.').reduce<unknown>((node, key) => {
    return isPlainObject(node) && Object.hasOwn(node, key) ? node[key] : undefined
  }, file.fixed)
  return typeof found === 'string' ? found : undefined
}

/**
 * 약 이름: 사전 등재 약은 `pick`으로 고른 사전 이름, 미등재(제품명 식별자)면 제품명.
 * 사전에 없는 ATC는 collectMissing이 먼저 거르므로 `id.atc` 대체값은 타입 좁히기용이다
 */
export function medNameBy(
  id: PayloadMedId,
  ingredients: IngredientIndex,
  pick: (names: IngredientEntry['names']) => string,
): string {
  if (!('atc' in id)) return id.name
  const entry = Object.hasOwn(ingredients.entries, id.atc) ? ingredients.entries[id.atc] : undefined
  return entry === undefined ? id.atc : pick(entry.names)
}
