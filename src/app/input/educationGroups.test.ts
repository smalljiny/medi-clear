import { describe, expect, it } from 'vitest'
import koJson from '../../data/i18n/ko.json'
import { EDUCATION_GROUPS } from './educationGroups.ts'

describe('EDUCATION_GROUPS', () => {
  it('PRD 네 묶음을 정해진 순서로 둔다', () => {
    expect(EDUCATION_GROUPS.map((g) => g.id)).toEqual(['howToTake', 'avoid', 'ifUnwell', 'storage'])
  })

  it('코드 합집합이 ko.json education 키 15개와 같고 중복이 없다', () => {
    const codes = EDUCATION_GROUPS.flatMap((g) => g.codes)
    expect(codes).toHaveLength(15)
    expect(new Set(codes).size).toBe(codes.length)
    expect([...codes].sort()).toEqual(Object.keys(koJson.education).sort())
  })

  it('묶음별 코드가 PRD 순서와 같다', () => {
    expect(EDUCATION_GROUPS.map((g) => g.codes)).toEqual([
      ['SWALLOW_WHOLE', 'WITH_WATER', 'MISSED_DOSE'],
      ['NO_ALCOHOL', 'NO_DRIVING', 'NO_GRAPEFRUIT', 'GAP_DAIRY', 'NO_STOP', 'FINISH_ANTIBIOTIC'],
      ['SEEK_CARE_NOW', 'DIZZY_SIT', 'CALL_IF_RASH'],
      ['STORE_ROOM', 'STORE_FRIDGE', 'AWAY_CHILDREN'],
    ])
  })
})
