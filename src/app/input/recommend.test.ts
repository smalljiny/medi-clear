import { describe, expect, it } from 'vitest'
import kw from '../../data/education-keywords.ko.json'
import { applyRecommendations, recommendCodes } from './recommend.ts'

describe('recommendCodes', () => {
  it.each(['술 후 3일간 샤워 금지', '술후 소독', '술전 금식', '술부위 소독'])(
    '수술 약어 «%s»에는 NO_ALCOHOL을 추천하지 않는다',
    (memo) => {
      expect(recommendCodes(memo, [], kw)).not.toContain('NO_ALCOHOL')
    },
  )

  it('같은 메모 뒤쪽에 낱말 «술»이 있으면 추천한다', () => {
    expect(recommendCodes('술 후 소독. 술은 드시지 마세요', [], kw)).toContain('NO_ALCOHOL')
  })

  it('«금주 금요일»(이번 주)에는 NO_ALCOHOL을 추천하지 않는다', () => {
    expect(recommendCodes('금주 금요일 외래 방문', [], kw)).not.toContain('NO_ALCOHOL')
  })

  it('«숨쉬기 운동» 안내에는 SEEK_CARE_NOW를 추천하지 않고 증상 표현에는 추천한다', () => {
    expect(recommendCodes('숨쉬기 운동을 하루 10회', [], kw)).not.toContain('SEEK_CARE_NOW')
    expect(recommendCodes('숨쉬기 힘들면 바로 오세요', [], kw)).toContain('SEEK_CARE_NOW')
  })

  it('NFD로 풀어 쓴 메모도 맞춘다', () => {
    expect(recommendCodes('자몽 주스 금지'.normalize('NFD'), [], kw)).toContain('NO_GRAPEFRUIT')
  })

  it('붙여 쓴 «임의중단»도 맞춘다', () => {
    expect(recommendCodes('임의중단 금지', [], kw)).toContain('NO_STOP')
  })

  it('낱말 시작의 «술»이면 NO_ALCOHOL을 추천한다', () => {
    expect(recommendCodes('술 X', [], kw)).toContain('NO_ALCOHOL')
  })

  it('문장부호 뒤 키워드도 낱말 시작으로 본다', () => {
    expect(recommendCodes('주의:술은 금지', [], kw)).toContain('NO_ALCOHOL')
    expect(recommendCodes('(운전 금지)', [], kw)).toContain('NO_DRIVING')
  })

  it('«수술»·«시술» 속의 «술»에는 걸리지 않는다', () => {
    expect(recommendCodes('수술 부위 소독', [], kw)).not.toContain('NO_ALCOHOL')
    expect(recommendCodes('시술 후 안정', [], kw)).not.toContain('NO_ALCOHOL')
  })

  it('약 행 freeText만 있어도 추천한다', () => {
    expect(recommendCodes('', [{ freeText: '자몽 주스 금지' }], kw)).toContain('NO_GRAPEFRUIT')
  })

  it('freeText가 없는 약 행은 건너뛴다', () => {
    expect(recommendCodes('', [{}, { freeText: undefined }], kw)).toEqual([])
  })

  it('메모와 약 행 사이에 낱말 경계를 둔다', () => {
    // 메모 끝 글자와 freeText 첫 글자가 붙어 «수술»처럼 되지 않아야 한다
    expect(recommendCodes('수', [{ freeText: '술 금지' }], kw)).toContain('NO_ALCOHOL')
  })

  it('결과는 EDUCATION_GROUPS 순서이고 중복이 없다', () => {
    const result = recommendCodes('냉장 보관, 술 금지, 운전 금지, 술', [{ freeText: '항생제' }], kw)
    expect(result).toEqual(['NO_ALCOHOL', 'NO_DRIVING', 'FINISH_ANTIBIOTIC', 'STORE_FRIDGE'])
  })

  it('빈 글자면 빈 배열을 돌려준다', () => {
    expect(recommendCodes('', [], kw)).toEqual([])
  })

  it('키워드 목록에 없는 코드는 무시하고 빈 키워드는 맞추지 않는다', () => {
    expect(recommendCodes('아무 글', [], { NO_ALCOHOL: [''] })).toEqual([])
  })
})

describe('applyRecommendations', () => {
  it('해제 기록에 없는 추천 코드만 더하고 기존 체크를 남긴다', () => {
    const checked = Object.freeze(['WITH_WATER'])
    const recommended = Object.freeze(['NO_ALCOHOL', 'NO_DRIVING', 'WITH_WATER'])
    const dismissed = Object.freeze(['NO_DRIVING'])
    expect(applyRecommendations(checked, recommended, dismissed)).toEqual([
      'WITH_WATER',
      'NO_ALCOHOL',
    ])
  })

  it('해제 기록에 있어도 이미 체크된 코드는 그대로 둔다', () => {
    expect(applyRecommendations(['NO_ALCOHOL'], ['NO_ALCOHOL'], ['NO_ALCOHOL'])).toEqual([
      'NO_ALCOHOL',
    ])
  })

  it('추천 목록에 같은 코드가 겹쳐도 한 번만 더한다', () => {
    expect(applyRecommendations([], ['NO_ALCOHOL', 'NO_ALCOHOL'], [])).toEqual(['NO_ALCOHOL'])
  })

  it('입력 배열을 바꾸지 않고 새 배열을 돌려준다', () => {
    const checked = Object.freeze(['WITH_WATER'])
    const recommended = Object.freeze(['NO_ALCOHOL'])
    const dismissed = Object.freeze([] as string[])
    const result = applyRecommendations(checked, recommended, dismissed)
    expect(result).not.toBe(checked)
    expect(checked).toEqual(['WITH_WATER'])
    expect(recommended).toEqual(['NO_ALCOHOL'])
  })
})
