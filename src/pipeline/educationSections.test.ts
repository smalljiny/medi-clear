import { describe, expect, it } from 'vitest'
import { SectionSchema } from '../domain/index.ts'
import { EDUCATION_CODES } from '../phrases/schema.ts'
import { EDUCATION_SECTIONS, educationSection } from './educationSections.ts'

// 묶음 근거: PRD FR-02(docs/MediClear_PRD_제출.md)
// 어떻게 먹나·보관 → myMeds, 하면 안 되는 것 → dont, 이상하면 → callIf
// GAP_DAIRY·NO_STOP·FINISH_ANTIBIOTIC은 PRD가 "하면 안 되는 것"에 넣었으므로 dont다
const EXPECTED = {
  SWALLOW_WHOLE: 'myMeds',
  WITH_WATER: 'myMeds',
  MISSED_DOSE: 'myMeds',
  NO_ALCOHOL: 'dont',
  NO_DRIVING: 'dont',
  NO_GRAPEFRUIT: 'dont',
  GAP_DAIRY: 'dont',
  NO_STOP: 'dont',
  FINISH_ANTIBIOTIC: 'dont',
  SEEK_CARE_NOW: 'callIf',
  DIZZY_SIT: 'callIf',
  CALL_IF_RASH: 'callIf',
  STORE_ROOM: 'myMeds',
  STORE_FRIDGE: 'myMeds',
  AWAY_CHILDREN: 'myMeds',
} as const

describe('EDUCATION_SECTIONS', () => {
  it('코드 집합이 EDUCATION_CODES 15개와 같다', () => {
    expect(Object.keys(EDUCATION_SECTIONS).sort()).toEqual([...EDUCATION_CODES].sort())
    expect(Object.keys(EDUCATION_SECTIONS)).toHaveLength(15)
  })

  it('FR-02 묶음대로 15개 코드를 모두 매핑한다', () => {
    expect(EDUCATION_SECTIONS).toEqual(EXPECTED)
  })

  it('모든 값이 도메인 항목 값이다', () => {
    for (const section of Object.values(EDUCATION_SECTIONS)) {
      expect(SectionSchema.safeParse(section).success).toBe(true)
    }
  })
})

describe('educationSection', () => {
  it('목록 안 코드는 묶음 항목을 돌려준다', () => {
    expect(educationSection('NO_ALCOHOL')).toBe('dont')
    expect(educationSection('STORE_FRIDGE')).toBe('myMeds')
    expect(educationSection('DIZZY_SIT')).toBe('callIf')
  })

  it('목록 밖 코드·빈 문자열·프로토타입 키는 undefined다', () => {
    expect(educationSection('UNKNOWN')).toBeUndefined()
    expect(educationSection('')).toBeUndefined()
    expect(educationSection('toString')).toBeUndefined()
    expect(educationSection('__proto__')).toBeUndefined()
  })
})
