// PR 리뷰(1·2차) 금지 표현 회귀 사례의 단계 B R3b 판정
import { describe, expect, it } from 'vitest'
import type { CheckResult, Sentence } from '../domain/index.ts'
import { type CheckState, checkStageB } from './index.ts'

// 최종 한국어·번역·역번역이 있는 free 문장
function free(ko: string, backTranslated: string): Sentence {
  return {
    id: 's1',
    section: 'dont',
    ko,
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    translated: 'translated',
    backTranslated,
    aiTranslated: true,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: false,
  }
}

function check(ko: string, back: string): CheckResult {
  const state: CheckState = {
    input: {
      lang: 'en',
      memo: '메모',
      wardPhone: '02-000-0000',
      dischargeDate: '2026-12-10',
      checkedCodes: [],
      meds: [],
    },
    sentences: [free(ko, back)],
    removed: [],
    results: [],
  }
  const [result] = checkStageB(state, 's1').results
  if (result === undefined) throw new Error('결과 없음')
  return result
}

const rules = (result: CheckResult) => result.reasons.map((reason) => reason.rule)

describe('checkStageB — 1차 리뷰 HIGH 1 표지의 R3b', () => {
  it.each([
    ['음주는 안 된다', '음주는 하셔도 됩니다'],
    ['샤워 불가', '샤워하세요'],
    ['자몽주스 금기', '자몽주스를 드세요'],
    ['상처 긁지 않기', '상처를 긁으세요'],
    ['상처가 물에 닿지 않아야 합니다', '상처가 물에 닿아도 됩니다'],
  ])('«%s» ↔ 역번역 «%s»는 R3b 빨강이다', (ko, back) => {
    const result = check(ko, back)
    expect(rules(result)).toContain('R3b')
    expect(result.status).toBe('red')
  })
})

describe('checkStageB — 나열의 금지 여부 불명(1차 HIGH 2·3, 2차 HIGH 1)', () => {
  it.each([
    ['음주, 뜨거운 사우나, 흡연 금지', '음주는 하셔도 됩니다'],
    ['마사지, 찜질 금지', '마사지는 하셔도 됩니다'],
    ['3일간 샤워, 7일간 목욕 금지', '3일간 샤워는 하셔도 됩니다. 7일간 목욕은 하지 마세요.'],
    ['무리한 운동하기, 수영 금지', '무리한 운동은 하셔도 됩니다. 수영은 하지 마세요.'],
    ['카페인 섭취, 음주 금지', '카페인 섭취는 하셔도 됩니다'],
  ])('«%s» ↔ 역번역 «%s»는 통과가 아니다(빨강 또는 Y7)', (ko, back) => {
    const result = check(ko, back)
    expect(result.status).not.toBe('pass')
    if (result.status !== 'red') expect(rules(result)).toContain('Y7')
  })
})

describe('checkStageB — 서술어가 분명한 앞 구절(2차 HIGH 2)', () => {
  it('«샤워는 해도 되지만, 목욕은 금지» ↔ 역번역 반전은 R3b 빨강이다', () => {
    const result = check(
      '샤워는 해도 되지만, 목욕은 금지',
      '샤워는 하지 마세요. 목욕도 하지 마세요.',
    )
    expect(rules(result)).toContain('R3b')
    expect(result.status).toBe('red')
  })

  it('«어지러우면, 운전하지 마세요»를 그대로 역번역하면 통과한다', () => {
    const result = check('어지러우면, 운전하지 마세요', '어지러우면, 운전하지 마세요')
    expect(result.reasons).toEqual([])
    expect(result.status).toBe('pass')
  })
})

describe('checkStageB — PR 2·3차 리뷰 «안 되»·«불가»·«거나»', () => {
  it.each([
    ['지혈이 안 되면 병원에 연락하세요', '지혈이 안 되면 병원에 연락하세요'],
    ['이불 가볍게 덮으세요', '이불 가볍게 덮으세요'],
    ['출혈이 생기면, 샤워 금지', '출혈이 생기면, 샤워하지 마세요'],
    ['통증이 심해지면, 운동 금지', '통증이 심해지면, 운동하지 마세요'],
  ])('«%s» ↔ 역번역 «%s»는 통과한다', (ko, back) => {
    const result = check(ko, back)
    expect(result.reasons).toEqual([])
    expect(result.status).toBe('pass')
  })

  it.each([
    ['샤워 금지', '샤워가 안 되는 것은 아닙니다'],
    ['샤워 금지', '샤워가 안 된다는 것은 아닙니다'],
    ['목욕은 안 되지만, 샤워는 됩니다', '목욕은 하셔도 됩니다. 샤워는 됩니다.'],
    ['샤워는 안 되세요', '샤워는 하셔도 됩니다'],
    ['목욕은 안 되십니다', '목욕은 하셔도 됩니다'],
  ])('«%s» ↔ 역번역 «%s»는 R3b 빨강이다', (ko, back) => {
    const result = check(ko, back)
    expect(rules(result)).toContain('R3b')
    expect(result.status).toBe('red')
  })

  it.each([
    ['상처를 긁거나, 문지르지 마세요', '상처를 긁으셔도 됩니다. 문지르지 마세요.'],
    ['술을 마시거나, 흡연 금지', '술은 마셔도 됩니다. 흡연은 하지 마세요.'],
    ['사우나에 가거나, 탕 목욕 금지', '사우나에 가셔도 됩니다. 탕 목욕은 하지 마세요.'],
  ])('«%s» ↔ 역번역 «%s»는 통과가 아니다(빨강 또는 Y7)', (ko, back) => {
    const result = check(ko, back)
    expect(result.status).not.toBe('pass')
    if (result.status !== 'red') expect(rules(result)).toContain('Y7')
  })
})

describe('checkStageB — PR 4차 리뷰', () => {
  it.each([
    ['배뇨가 안 되지 않는지 확인하세요', '소변이 잘 나오는지 확인하세요'],
    ['지혈이 안 되지 않는지 관찰하세요', '출혈이 멈추는지 관찰하세요'],
    ['소화가 안 되지 않았는지 확인하세요', '소화가 잘 되는지 확인하세요'],
    ['열이 조절이 안 되지 않나요?', '열이 잘 조절되고 있나요?'],
  ])('«%s» ↔ 역번역 «%s»는 빨강이 아니다', (ko, back) => {
    const result = check(ko, back)
    expect(rules(result)).not.toContain('R3b')
    expect(result.status).not.toBe('red')
  })

  it.each([
    '샤워가 안 되지 않습니다',
    '샤워하면 안 되는 것이 아닙니다',
    '샤워가 안 된다는 것이 아닙니다',
    '샤워하면 안 되는 것은 아님',
    '샤워가 안 된다는 것은 아님',
  ])('«샤워 금지» ↔ 역번역 «%s»는 R3b 빨강이다', (back) => {
    const result = check('샤워 금지', back)
    expect(rules(result)).toContain('R3b')
    expect(result.status).toBe('red')
  })
})
