// FR-02 교육 코드 15개를 PRD의 네 묶음으로 나눈다. 화면 제목(한국어)은 strings.ko.ts가 맡는다

export type EducationGroupId = 'howToTake' | 'avoid' | 'ifUnwell' | 'storage'

export interface EducationGroup {
  readonly id: EducationGroupId
  readonly codes: readonly string[]
}

export const EDUCATION_GROUPS: readonly EducationGroup[] = Object.freeze([
  // 어떻게 먹나
  Object.freeze({
    id: 'howToTake',
    codes: Object.freeze(['SWALLOW_WHOLE', 'WITH_WATER', 'MISSED_DOSE']),
  }),
  // 하면 안 되는 것
  Object.freeze({
    id: 'avoid',
    codes: Object.freeze([
      'NO_ALCOHOL',
      'NO_DRIVING',
      'NO_GRAPEFRUIT',
      'GAP_DAIRY',
      'NO_STOP',
      'FINISH_ANTIBIOTIC',
    ]),
  }),
  // 이상하면
  Object.freeze({
    id: 'ifUnwell',
    codes: Object.freeze(['SEEK_CARE_NOW', 'DIZZY_SIT', 'CALL_IF_RASH']),
  }),
  // 보관
  Object.freeze({
    id: 'storage',
    codes: Object.freeze(['STORE_ROOM', 'STORE_FRIDGE', 'AWAY_CHILDREN']),
  }),
] as const satisfies readonly EducationGroup[])

// 화면·추천 결과 정렬에 쓰는 전체 코드 순서
export const EDUCATION_CODE_ORDER: readonly string[] = Object.freeze(
  EDUCATION_GROUPS.flatMap((group) => group.codes),
)
