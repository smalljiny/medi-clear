// 번들된 성분명 사전에서의 성분 조회(R8). 사전은 공유 로더(load.ts)가 한 번 검증한 부분을 쓴다.
// 사전 스키마·검증·순수 조회는 dictionary.ts에 있고 여기서 함께 내보낸다.

import type { Medication } from '../domain/medication'
import { buildIndex, type IngredientLookupResult, lookupIngredientIn } from './dictionary'
import { loadedParts } from './load'

// Story 8 import 경로(./ingredients) 호환용 재수출. 외부 공개 API는 index.ts가 이름을 골라 내보낸다
export * from './dictionary'

const EMPTY_INDEX = buildIndex({})

/** 번들된 성분명 사전에서 약의 성분을 찾는다. 사전이 깨졌으면 빈 사전으로 본다(R6) */
export function lookupIngredient(med: Medication): IngredientLookupResult {
  return lookupIngredientIn(loadedParts().ingredients ?? EMPTY_INDEX, med)
}
