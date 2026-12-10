// 체크한 교육 코드가 들어갈 안내책자 항목(PRD FR-02 묶음, spec §3.3 build.ts)
// 어떻게 먹나·보관 → myMeds, 하면 안 되는 것 → dont, 이상하면 → callIf
import type { Section } from '../domain/index.ts'
import { EDUCATION_CODES } from '../phrases/schema.ts'

/** 교육 코드 15개 중 하나 */
export type EducationCode = (typeof EDUCATION_CODES)[number]

/** 교육 코드 15개의 항목. Record라서 코드가 늘면 매핑하지 않은 코드가 타입 오류가 된다 */
export const EDUCATION_SECTIONS: Readonly<Record<EducationCode, Section>> = {
  // 어떻게 먹나
  SWALLOW_WHOLE: 'myMeds',
  WITH_WATER: 'myMeds',
  MISSED_DOSE: 'myMeds',
  // 하면 안 되는 것(GAP_DAIRY·NO_STOP·FINISH_ANTIBIOTIC도 PRD가 이 묶음에 넣었다)
  NO_ALCOHOL: 'dont',
  NO_DRIVING: 'dont',
  NO_GRAPEFRUIT: 'dont',
  GAP_DAIRY: 'dont',
  NO_STOP: 'dont',
  FINISH_ANTIBIOTIC: 'dont',
  // 이상하면
  SEEK_CARE_NOW: 'callIf',
  DIZZY_SIT: 'callIf',
  CALL_IF_RASH: 'callIf',
  // 보관
  STORE_ROOM: 'myMeds',
  STORE_FRIDGE: 'myMeds',
  AWAY_CHILDREN: 'myMeds',
}

/** 교육 코드의 항목. 목록 밖 코드(프로토타입 키 포함)는 undefined */
export function educationSection(code: string): Section | undefined {
  return isEducationCode(code) ? EDUCATION_SECTIONS[code] : undefined
}

/** 교육 코드 목록 안의 값인가 */
export function isEducationCode(code: string): code is EducationCode {
  return EDUCATION_CODES.some((known) => known === code)
}
