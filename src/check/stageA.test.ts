import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { SlotNameSchema } from '../domain/common.ts'
import type { CheckResult, Evidence, Reason, RuleId, Sentence } from '../domain/index.ts'
import { type Medication, MedicationSchema } from '../domain/medication.ts'
import { phraseText } from '../phrases/index.ts'
import { createProhibitionJudge, isProhibition } from './negation.ts'
import { checkMedA, checkSentenceA } from './stageA.ts'

// 테스트용 문장. 기본은 메모 0번 줄을 근거로 둔 free 문장
function sentence(ko: string, overrides: Partial<Sentence> = {}): Sentence {
  return {
    id: 's1',
    section: 'dont',
    ko,
    evidence: { type: 'memo', lines: [0] },
    kind: 'free',
    aiTranslated: false,
    status: 'pass',
    reasons: [],
    translateState: 'ok',
    confirmed: false,
    ...overrides,
  }
}

// 검수 문장(phrase). 근거는 기본값(메모 0번 줄)
function phraseSentence(ko: string, code?: string, overrides: Partial<Sentence> = {}): Sentence {
  return sentence(ko, { kind: 'phrase', ...(code === undefined ? {} : { code }), ...overrides })
}

const memoEvidence = (...lines: number[]): Evidence => ({ type: 'memo', lines })

// 메모 한 줄과 정리 문장 하나를 단계 A로 검사한다
function check(memoLine: string, ko: string) {
  return checkSentenceA(sentence(ko), memoLine)
}

const rules = (reasons: readonly Reason[]): RuleId[] => reasons.map((reason) => reason.rule)

// 그 규칙 사유가 있고 빨강이다
function expectRed(result: CheckResult, rule: RuleId): void {
  expect(rules(result.reasons)).toContain(rule)
  expect(result.status).toBe('red')
}

// 그 규칙 사유가 없고 pass다
function expectPassWithout(result: CheckResult, rule: RuleId): void {
  expect(rules(result.reasons)).not.toContain(rule)
  expect(result.status).toBe('pass')
}

const EXC_NUMBERS = { rule: 'EXC', message: '숫자 비교 불가 (R2m)' }

describe('checkSentenceA — 결과 형태', () => {
  it('문장 대상의 CheckResult를 돌려주고 위반이 없으면 free 문장은 pass다', () => {
    expect(check('샤워 금지', '샤워하지 마세요')).toEqual({
      target: { kind: 'sentence', id: 's1' },
      status: 'pass',
      reasons: [],
    })
  })

  it('위반이 없는 메모 근거 phrase 문장은 phrase 등급이다(G1)', () => {
    const result = checkSentenceA(
      phraseSentence('이 약을 먹는 동안 술을 마시지 마세요.', 'NO_ALCOHOL'),
      '술 금지',
    )
    expect(result.status).toBe('phrase')
    expect(result.reasons).toEqual([])
  })

  it('입력 문장을 바꾸지 않는다', () => {
    const input = Object.freeze(sentence('샤워하세요'))
    expect(() => checkSentenceA(input, '샤워하지 마세요')).not.toThrow()
    expect(input.reasons).toEqual([])
    expect(input.status).toBe('pass')
  })
})

describe('checkSentenceA — R1 근거 메모 줄', () => {
  const memo = '샤워 금지\n\n   \n운동 금지'

  it('근거 줄이 모두 있고 내용이 있으면 R1이 없다', () => {
    const result = checkSentenceA(
      sentence('샤워하지 마세요, 운동하지 마세요', { evidence: memoEvidence(0, 3) }),
      memo,
    )
    expectPassWithout(result, 'R1')
  })

  it.each([
    ['빈 lines', memoEvidence()],
    ['범위 밖 인덱스', memoEvidence(4)],
    ['범위 밖 인덱스가 하나라도 있음', memoEvidence(0, 9)],
    ['빈 줄', memoEvidence(1)],
    ['공백만 있는 줄', memoEvidence(2)],
  ])('%s → R1 빨강', (_label, evidence) => {
    expectRed(checkSentenceA(sentence('샤워하지 마세요', { evidence }), memo), 'R1')
  })

  it('R1이면 메모 비교(R2m·R3m·Y7)를 하지 않는다', () => {
    const result = checkSentenceA(
      sentence('3일 동안 샤워하세요', { evidence: memoEvidence() }),
      memo,
    )
    expect(rules(result.reasons)).toEqual(['R1'])
  })

  it.each<[string, Evidence]>([
    ['checked', { type: 'checked', code: 'NO_ALCOHOL' }],
    ['prescription', { type: 'prescription', medIndex: 0 }],
  ])('%s 근거 문장에는 R1·R2m·R3m 사유가 없다', (_label, evidence) => {
    // 메모와 숫자·금지 여부가 모두 달라도 메모와 비교하지 않는다
    const result = checkSentenceA(
      phraseSentence('하루 3회 술을 드세요, 7일 동안 운동하지 마세요', 'NO_ALCOHOL', { evidence }),
      '',
    )
    expect(result.reasons).toEqual([])
    expect(result.status).toBe('phrase')
  })
})

describe('checkSentenceA — R2m 메모↔최종 한국어 숫자(양방향, 구절 짝)', () => {
  // spec C2 문장 사례 중 숫자 3건
  it.each([
    ['«1회 2정, 하루 3회» → «1회 3정, 하루 2회»', '1회 2정, 하루 3회', '1회 3정, 하루 2회'],
    ['한 줄 두 지시 «7일 샤워 금지»', '3일 샤워 금지, 7일 운동 금지', '7일 샤워 금지'],
    ['기간 누락', '3일 동안 샤워하지 마세요', '샤워하지 마세요'],
  ])('C2 %s → R2m 빨강', (_label, memo, ko) => {
    expectRed(check(memo, ko), 'R2m')
  })

  it.each([
    [
      '짝 없는 메모 구절의 숫자는 보지 않는다',
      '3일 샤워 금지, 7일 운동 금지',
      '3일 동안 샤워하지 마세요',
    ],
    ['메모 «기타»는 값만 같아도 인정한다', '열 38 넘으면', '열이 38도 넘으면'],
    ['같은 숫자', '하루 3회, 1회 2정', '하루 3회, 1회 2정 드세요'],
    ['숫자 없는 구절', '물 많이 마시기', '물을 많이 마시세요'],
  ])('통과: %s', (_label, memo, ko) => {
    expectPassWithout(check(memo, ko), 'R2m')
  })

  it('한 메모 줄을 두 문장으로 나누면 둘 다 통과한다', () => {
    const memo = '3일 샤워 금지, 7일 운동 금지'
    expect(check(memo, '3일 동안 샤워하지 마세요').status).toBe('pass')
    expect(check(memo, '7일 동안 운동하지 마세요').status).toBe('pass')
  })

  it('한 메모 줄의 기간을 바꿔 나누면 둘 다 빨강이다', () => {
    const memo = '3일 샤워 금지, 7일 운동 금지'
    expectRed(check(memo, '7일 동안 샤워하지 마세요'), 'R2m')
    expectRed(check(memo, '3일 동안 운동하지 마세요'), 'R2m')
  })

  it('A-09: 단위 환산 «2주» ↔ «14일»은 빨강이다', () => {
    expectRed(check('2주 샤워 금지', '14일 동안 샤워하지 마세요'), 'R2m')
  })

  it('메모에 없는 숫자를 더하면 빨강이다', () => {
    expectRed(check('샤워 금지', '3일 동안 샤워하지 마세요'), 'R2m')
  })

  it('짝 없는 최종 한국어 구절에 숫자가 있으면 빨강이다', () => {
    expectRed(check('샤워 금지', '샤워하지 마세요, 하루 3회 드세요'), 'R2m')
  })

  it('여러 근거 줄을 줄 단위 구절로 합쳐 비교한다', () => {
    const memo = '3일 샤워 금지\n7일 운동 금지'
    const ok = checkSentenceA(
      sentence('3일 동안 샤워하지 마세요, 7일 동안 운동하지 마세요', {
        evidence: memoEvidence(0, 1),
      }),
      memo,
    )
    expect(ok.status).toBe('pass')
    const bad = checkSentenceA(
      sentence('7일 동안 샤워하지 마세요', { evidence: memoEvidence(0, 1) }),
      memo,
    )
    expectRed(bad, 'R2m')
  })

  describe('G17 항목별 다중집합 + 등장 순서', () => {
    it.each([
      ['같은 항목 값 하나가 빠짐', '아침 1정 저녁 1정', '아침 1정'],
      ['같은 시각이 하나로 줄어듦', '아침 8시 저녁 8시 복용', '8시 복용'],
      ['같은 항목 값의 순서가 바뀜', '아침 1정 저녁 2정', '아침 2정 저녁 1정'],
      ['정리 문장에 같은 값이 하나 더 생김', '아침 1정', '아침 1정 저녁 1정'],
    ])('%s: «%s» → «%s» R2m 빨강', (_label, memo, ko) => {
      expectRed(check(memo, ko), 'R2m')
    })

    it('항목별 값과 순서가 같으면 통과한다', () => {
      expect(check('아침 1정 저녁 2정', '아침에 1정 저녁에 2정 드세요').status).toBe('pass')
    })

    it('메모 «기타» 값은 다른 항목의 같은 값과 순서대로 맞춘다', () => {
      expect(check('열 38 넘고 39', '열이 38도 넘고 39도').status).not.toBe('red')
      expect(check('열 38 39', '열이 38도 39도').status).toBe('pass')
      expect(rules(check('열 38 39', '열이 39도 38도').reasons)).toContain('R2m')
      expect(rules(check('열 38 넘으면', '열이 39도 넘으면').reasons)).toContain('R2m')
    })
  })

  describe('G15 시각 표기', () => {
    it('메모 «아침 9:30에 드세요» ↔ 정리 «아침 9시 30분에 드세요»는 R2m 통과', () => {
      expectPassWithout(check('아침 9:30에 드세요', '아침 9시 30분에 드세요'), 'R2m')
    })

    it('메모 «아침 9시 30분에 드세요» ↔ 정리 «아침 9시에 드세요»는 R2m 빨강', () => {
      expectRed(check('아침 9시 30분에 드세요', '아침 9시에 드세요'), 'R2m')
    })
  })
})

describe('checkSentenceA — R3m 금지 표현 반전', () => {
  it.each([
    ['C2 구절 반전', '샤워 금지, 걷기 허용', '샤워 허용, 걷기 금지'],
    ['C2 «샤워하세요»', '샤워하지 마세요', '샤워하세요'],
    ['금지를 허용으로', '술 X', '술은 드셔도 됩니다'],
  ])('%s → R3m 빨강', (_label, memo, ko) => {
    expectRed(check(memo, ko), 'R3m')
  })

  it.each([
    ['같은 금지', '샤워 금지', '샤워하지 마세요'],
    ['같은 허용', '걷기 허용', '걷기는 하세요'],
    ['구절별 금지 여부가 같음', '샤워 금지, 걷기 허용', '샤워하지 말고, 걷기는 하세요'],
    ['예외 패턴은 금지가 아니다', '약 먹는 것 잊지 않기', '약 먹는 것을 잊지 마세요'],
  ])('통과: %s', (_label, memo, ko) => {
    expectPassWithout(check(memo, ko), 'R3m')
  })

  it('짝 없는 최종 한국어 구절에 금지 표지가 있으면 빨강이다', () => {
    expectRed(check('걷기 허용', '걷기는 하세요, 샤워하지 마세요'), 'R3m')
  })
})

describe('checkSentenceA — R3m 리뷰 재현 사례(HIGH 1·2)', () => {
  it.each([
    ['«지 말 것»', '상처를 긁지 말 것', '상처를 긁으세요'],
    ['«×» 기호', '샤워 ×', '샤워하세요'],
    ['«안 돼»', '샤워 안 돼', '샤워하세요'],
    ['«금물»', '음주는 금물', '술은 드셔도 됩니다'],
    ['나열 «음주, 흡연 금지»', '음주, 흡연 금지', '음주는 괜찮습니다. 흡연은 하지 마세요.'],
    [
      '나열 «샤워, 목욕 3일간 금지»',
      '샤워, 목욕 3일간 금지',
      '샤워는 해도 됩니다. 목욕은 3일간 하지 마세요.',
    ],
    ['나열 «달리기, 등산 금지»', '달리기, 등산 금지', '달리기는 해도 됩니다. 등산은 하지 마세요.'],
    ['나열 쉼표 정리', '달리기, 등산 금지', '달리기는 하세요, 등산은 하지 마세요'],
    [
      '나열 «줄넘기, 수영 금지»',
      '줄넘기, 수영 금지',
      '줄넘기는 하셔도 됩니다. 수영은 하지 마세요.',
    ],
    [
      '어절 넷 나열의 반대 방향',
      '뜨거운 물 목욕 사우나, 수영 금지',
      '뜨거운 물 목욕 사우나는 하지 마세요. 수영은 하셔도 됩니다.',
    ],
    ['«금주, 금연»', '금주, 금연', '술은 드셔도 됩니다'],
    ['«금식»', '자정부터 금식', '자정부터 드세요'],
    ['«까지 금지»', '목욕은 2주까지 금지', '목욕은 2주까지 하세요'],
    ['«찜질방 금지»', '찜질방 금지', '찜질방에 가셔도 됩니다'],
    ['«욕조 금지»', '욕조 금지', '욕조 목욕을 하세요'],
    ['«않게 주의»', '상처가 물에 닿지 않게 주의', '상처가 물에 닿아도 됩니다'],
    ['«오케이»', '샤워 오케이, 목욕 금지', '샤워하지 마세요. 목욕하세요.'],
    ['«오케이» 쉼표', '샤워 오케이, 목욕 금지', '샤워는 하지 마세요, 목욕은 하세요'],
    ['«자유»', '산책 자유, 수영 금지', '산책은 하지 마세요. 수영은 하셔도 됩니다.'],
    ['«무방»', '샤워 무방, 목욕 금지', '샤워는 하지 마세요. 목욕은 하셔도 됩니다.'],
    ['«적당히»', '음주 적당히, 흡연 금지', '음주는 하지 마세요. 흡연은 하셔도 됩니다.'],
  ])('%s 반전은 R3m 빨강이다', (_label, memo, ko) => {
    expectRed(check(memo, ko), 'R3m')
  })

  it.each([
    ['나열을 그대로 옮김', '음주, 흡연 금지', '음주, 흡연은 하지 마세요.'],
    ['나열 + 기간', '샤워, 목욕 3일간 금지', '샤워, 목욕은 3일간 하지 마세요.'],
  ])('통과: %s', (_label, memo, ko) => {
    expectPassWithout(check(memo, ko), 'R3m')
  })
})

describe('checkSentenceA — 구절 나누기에도 주입한 금지 판정을 쓴다', () => {
  it('주입한 판정으로 금지인 뒤 구절에 맨 명사구를 붙인다', () => {
    const judge = createProhibitionJudge({ markers: ['허용', '마세요'], exceptions: [] })
    const result = checkSentenceA(
      sentence('음주는 괜찮습니다. 흡연은 마세요.'),
      '음주, 흡연 허용',
      { judge },
    )
    expectRed(result, 'R3m')
  })
})

describe('checkSentenceA — 금지 여부 불명 구절(조사 없는 명사 나열)', () => {
  // 뒤 구절이 금지인데 합치지 않은 조사 없는 여러 어절 명사 구절은 금지 여부를 단정하지 않는다
  it.each([
    [
      '어절 넷',
      '뜨거운 물 목욕 사우나, 수영 금지',
      '뜨거운 물 목욕 사우나는 하셔도 됩니다. 수영은 하지 마세요.',
    ],
    ['«짠 음식»', '짠 음식, 술 금지', '짠 음식은 드셔도 됩니다. 술은 드시지 마세요.'],
  ])('%s: 상대 구절이 허용이면 빨강·통과가 아니라 Y7 노랑이다', (_label, memo, ko) => {
    const result = check(memo, ko)
    expect(result.status).toBe('yellow')
    expect(rules(result.reasons)).toContain('Y7')
  })

  // 불명 구절은 상대가 금지여도 단정하지 않는다(허용 서술어 «오케이»·«자유»를 쓴 구절일 수 있다)
  it.each([
    ['올바른 풀어 쓰기도', '짠 음식, 술 금지', '짠 음식은 드시지 마세요. 술도 드시지 마세요.'],
    ['«오케이» 반전', '샤워 오케이, 목욕 금지', '샤워하지 마세요. 목욕도 하지 마세요.'],
    ['«자유» 반전', '산책 자유, 수영 금지', '산책은 하지 마세요. 수영도 하지 마세요.'],
  ])('상대 구절이 금지여도(%s) 통과가 아니라 Y7 노랑이다', (_label, memo, ko) => {
    const result = check(memo, ko)
    expect(result.status).toBe('yellow')
    expect(rules(result.reasons)).toContain('Y7')
  })

  it('합쳐진 맨 명사구(«음주, 흡연 금지»)는 불명 구절이 아니다', () => {
    expectRed(check('음주, 흡연 금지', '음주는 괜찮습니다. 흡연은 하지 마세요.'), 'R3m')
  })
})

describe('checkSentenceA — 나열 조사에서 뺀 «하고»·«이»·«가»(재현 사례)', () => {
  // 연결 어미 «하고»(«샤워하고»)는 서술어이므로 합치지 않고 R3m으로 반전을 잡는다
  it.each([
    ['«샤워하고»', '따뜻한 물로 샤워하고 목욕은 금지', '따뜻한 물로 샤워하지 마세요'],
    ['«샤워하고,»', '따뜻한 물로 샤워하고, 목욕 금지', '따뜻한 물로 샤워하지 마세요'],
    ['«탕 목욕»', '미지근한 물로 샤워하고 탕 목욕 금지', '미지근한 물로 샤워하지 마세요.'],
  ])('%s 반전은 R3m 빨강이다', (_label, memo, ko) => {
    expectRed(check(memo, ko), 'R3m')
  })

  // 부사 «많이»의 «이»는 조사가 아니므로 합치지 않고, 조사 없는 명사 구절처럼 불명(Y7)으로 본다
  it.each([
    ['«물 많이»', '물 많이, 짠 음식 금지', '물을 많이 드시지 마세요'],
    ['«단백질 많이»', '단백질 많이, 짠 음식 금지', '단백질은 많이 드시지 마세요'],
  ])('%s 반전은 통과가 아니라 Y7 노랑 이상이다', (_label, memo, ko) => {
    const result = check(memo, ko)
    expect(result.status).not.toBe('pass')
    expect(rules(result.reasons)).toContain('Y7')
  })
})

describe('checkSentenceA — Y7', () => {
  it('구절 짝을 정할 수 없으면 «지시 대응 불명확 — 확인 필요» 노랑이다', () => {
    // 동점 후보(샤워 금지·샤워 허용)의 금지 여부가 다르다
    const result = check('샤워 금지, 샤워 허용', '샤워하세요')
    expect(result.reasons).toContainEqual({ rule: 'Y7', message: '지시 대응 불명확 — 확인 필요' })
    expect(result.status).toBe('yellow')
  })

  it.each([
    ['메모 금지 2 ↔ 정리 허용 2', '목욕 금지, 운동 금지', '샤워하세요, 걸으세요'],
    ['메모 허용 2 ↔ 정리 금지 2', '목욕 가능, 운동 가능', '샤워하지 마세요, 걷지 마세요'],
  ])('G16 수정: %s는 금지 구절 수가 달라 순서로 짝지어 R3m 빨강이다', (_label, memo, ko) => {
    const result = check(memo, ko)
    expectRed(result, 'R3m')
    expect(rules(result.reasons)).not.toContain('Y7')
  })

  it('G16: 메모 «라면 금지, 사과 허용» ↔ 정리 «사과 금지, 라면 허용»은 통과가 아니라 Y7 노랑 이상', () => {
    expect(rules(check('라면 금지, 사과 허용', '사과 금지, 라면 허용').reasons)).toContain('Y7')
  })

  it('짝을 정하지 못한 구절끼리 숫자 순서가 뒤바뀌면 R2m 빨강이고 Y7도 남긴다', () => {
    const result = check(
      '3일 샤워 금지, 7일 후 외래 진료',
      '7일간 씻지 마세요. 3일 후 병원에 오세요.',
    )
    expectRed(result, 'R2m')
    expect(result.reasons.filter((reason) => reason.rule === 'R2m')).toHaveLength(1)
    expect(result.reasons).toContainEqual({ rule: 'Y7', message: '지시 대응 불명확 — 확인 필요' })
  })

  it.each([
    [
      '«3일간 샤워 금지, 샤워는 해도 됩니다»',
      '3일간 샤워 금지, 샤워는 해도 됩니다',
      '3일간 샤워하지 마세요',
    ],
    ['«샤워 3일 금지, 샤워 3일 허용»', '샤워 3일 금지, 샤워 3일 허용', '샤워 3일 하지 마세요'],
  ])(
    '메모 %s처럼 오른쪽 동점 후보가 갈려 대응 메모 구절이 없으면 숫자를 비교하지 않고 Y7만 남는다',
    (_label, memo, ko) => {
      const result = checkSentenceA(sentence(ko), memo, { judge: isProhibition })
      expect(result.reasons).toEqual([{ rule: 'Y7', message: '지시 대응 불명확 — 확인 필요' }])
      expect(result.status).toBe('yellow')
    },
  )

  it('짝을 정하지 못한 구절끼리 숫자가 순서까지 같으면 R2m 없이 Y7만 남는다', () => {
    const result = check(
      '3일 샤워 금지, 7일 후 외래 진료',
      '3일간 씻지 마세요. 7일 후 병원에 오세요.',
    )
    expect(result.reasons).toEqual([{ rule: 'Y7', message: '지시 대응 불명확 — 확인 필요' }])
    expect(result.status).toBe('yellow')
  })

  it('짝을 정하지 못한 메모 구절의 단위 없는 숫자(기타)는 값만 같아도 인정한다', () => {
    const result = check(
      '3 샤워 금지, 7일 후 외래 진료',
      '3일간 씻지 마세요. 7일 후 병원에 오세요.',
    )
    expect(result.reasons).toEqual([{ rule: 'Y7', message: '지시 대응 불명확 — 확인 필요' }])
  })

  it('짝을 정하지 못한 구절에 정규화 불가 숫자가 있으면 EXC "숫자 비교 불가 (R2m)"를 더한다', () => {
    const result = check(
      '3일 샤워 금지, 7일 후 외래 진료',
      '3일간 씻지 마세요. 7일 후 Ⅳ 병원에 오세요.',
    )
    expect(result.reasons).toContainEqual(EXC_NUMBERS)
  })

  it('금지 표지·숫자가 없는 짝 없는 최종 구절은 «지시 누락·추가 의심 — 확인 필요» 노랑이다', () => {
    const result = check('샤워 금지', '샤워하지 마세요, 물을 많이 드세요')
    expect(result.reasons).toEqual([{ rule: 'Y7', message: '지시 누락·추가 의심 — 확인 필요' }])
    expect(result.status).toBe('yellow')
  })

  it('구절이 1:1로 짝지어지면 Y7이 없다', () => {
    expect(rules(check('물 많이 마시기', '물을 많이 마시세요').reasons)).not.toContain('Y7')
  })
})

describe('checkSentenceA — EXC 검사 불가', () => {
  it('정규화할 수 없는 숫자가 있어도 나머지 숫자가 같으면 «숫자 비교 불가 (R2m)» 노랑이다', () => {
    const result = check('Ⅱ 3일 샤워 금지', 'Ⅱ 3일 동안 샤워하지 마세요')
    expect(result.reasons).toEqual([EXC_NUMBERS])
    expect(result.status).toBe('yellow')
  })

  // G17: 정규화 불가 숫자가 있어도 정규화된 숫자 비교는 하고 EXC를 함께 더한다
  it('정규화할 수 없는 숫자가 있어도 정규화된 숫자가 다르면 R2m 빨강과 EXC를 함께 낸다', () => {
    const result = check('Ⅱ 1회 2정', 'Ⅱ 1회 3정')
    expectRed(result, 'R2m')
    expect(result.reasons).toContainEqual(EXC_NUMBERS)
  })

  it('메모 쪽 정규화 불가 숫자 대신 정리 문장에 숫자가 생기면 R2m 빨강과 EXC다', () => {
    const result = check('三日 샤워 금지', '3일 동안 샤워하지 마세요')
    expect(rules(result.reasons)).toEqual(['R2m', 'EXC'])
    expect(result.status).toBe('red')
  })

  it('정리 문장 쪽에서 숫자가 정규화 불가로 바뀌면 R2m 빨강과 EXC다', () => {
    const result = check('3일 샤워 금지', 'Ⅲ일 동안 샤워하지 마세요')
    expect(rules(result.reasons)).toEqual(['R2m', 'EXC'])
  })

  it('짝 없는 최종 구절에 정규화 불가 숫자만 있어도 R2m 빨강과 EXC다(Y7 아님)', () => {
    const result = check('샤워하지 마세요', '샤워하지 마세요, Ⅲ회 드세요')
    expect(rules(result.reasons)).toEqual(['R2m', 'EXC'])
    expect(result.status).toBe('red')
  })

  it('«샤워 금지» ↔ «샤워 금지, Ⅲ정 복용»은 빨강이다', () => {
    const result = check('샤워 금지', '샤워 금지, Ⅲ정 복용')
    expectRed(result, 'R2m')
    expect(rules(result.reasons)).toContain('EXC')
    expect(rules(result.reasons)).not.toContain('Y7')
  })

  it('여러 짝에서 나온 같은 EXC 사유는 하나만 남긴다', () => {
    const result = check(
      'Ⅱ 3일 샤워 금지, Ⅱ 5일 운동 금지',
      'Ⅱ 3일 동안 샤워하지 마세요, Ⅱ 5일 동안 운동하지 마세요',
    )
    expect(result.reasons).toEqual([EXC_NUMBERS])
  })

  it('정규화할 수 있는 숫자만 있으면 EXC가 없다', () => {
    expect(rules(check('3일 샤워 금지', '3일 동안 샤워하지 마세요').reasons)).not.toContain('EXC')
  })

  it('금지 표지 데이터가 깨져 판정할 수 없으면 R3m 대신 EXC 노랑이다', () => {
    const broken = createProhibitionJudge({ markers: [] })
    const result = checkSentenceA(sentence('샤워하세요'), '샤워하지 마세요', { judge: broken })
    expect(result.reasons).toEqual([{ rule: 'EXC', message: '금지 표현 비교 불가 (R3m)' }])
    expect(result.status).toBe('yellow')
  })

  it('판정 중 예외가 나면 규칙마다 «검사 중 예외 (<규칙>)» EXC로 바꾼다', () => {
    const throwing = () => {
      throw new Error('boom')
    }
    const result = checkSentenceA(sentence('샤워하세요'), '샤워하지 마세요', { judge: throwing })
    expect(rules(result.reasons).every((rule) => rule === 'EXC')).toBe(true)
    expect(result.reasons).toContainEqual({ rule: 'EXC', message: '검사 중 예외 (R3m)' })
    expect(result.status).toBe('yellow')
  })
})

describe('checkSentenceA — G3 최종 한국어', () => {
  it('memo 근거 phrase 문장은 sentence.ko가 아니라 phraseText("ko", code)로 검사한다', () => {
    // ko 필드가 허용형이어도 코드의 한국어 문장은 금지형이므로 메모 «술 금지»와 맞는다
    expect(phraseText('ko', 'NO_ALCOHOL')).toContain('마시지 마세요')
    const result = checkSentenceA(phraseSentence('술 드세요', 'NO_ALCOHOL'), '술 금지')
    expect(result.reasons).toEqual([])
    expect(result.status).toBe('phrase')
  })

  it('코드 문장이 메모와 반대면 R3m 빨강이다', () => {
    expectRed(
      checkSentenceA(phraseSentence('술 드셔도 됩니다', 'NO_ALCOHOL'), '술 드셔도 됩니다'),
      'R3m',
    )
  })

  it('code의 한국어 문장이 없으면 sentence.ko로 검사한다', () => {
    const result = checkSentenceA(phraseSentence('술 드세요', 'NO_SUCH_CODE'), '술 금지')
    expect(rules(result.reasons)).toContain('R3m')
  })

  it('code가 없는 phrase 문장은 sentence.ko로 검사한다', () => {
    const result = checkSentenceA(phraseSentence('술 드세요'), '술 금지')
    expect(rules(result.reasons)).toContain('R3m')
  })

  it('free 문장은 code가 있어도 sentence.ko로 검사한다', () => {
    const result = checkSentenceA(sentence('술 드세요', { code: 'NO_ALCOHOL' }), '술 금지')
    expect(rules(result.reasons)).toContain('R3m')
  })
})

// 테스트용 약 표 행. 기본은 사전에 있는 성분(C08CA01)의 빈 칸 없는 정기 약(krcore)
function med(overrides: Partial<Medication> = {}): Medication {
  return {
    productName: '노바스크정5밀리그램',
    ingredientCode: 'C08CA01',
    dose: 1,
    unitCode: 'TAB',
    frequency: 1,
    slots: [{ slot: 'morning' }],
    days: 7,
    irregular: false,
    confirmed: false,
    manualFields: [],
    source: 'krcore',
    ...overrides,
  }
}

// 원문 대조 대상 행(text). 원문에 1회량 1·횟수 1·일수 7이 모두 있다
function textMed(sourceText: string | undefined, overrides: Partial<Medication> = {}): Medication {
  return med({ source: 'text', ...(sourceText === undefined ? {} : { sourceText }), ...overrides })
}

// 앞에서부터 n개의 시간 칸
const slotsOf = (n: number): Medication['slots'] =>
  SlotNameSchema.options.slice(0, n).map((slot) => ({ slot }))

// 사전에 없는 성분으로 답하는 조회
const unknownLookup = {
  lookupIngredient: (row: Medication) =>
    ({ found: false, ingredientUnknown: true, displayName: row.productName }) as const,
}

const ruleReasons = (result: CheckResult, rule: RuleId): Reason[] =>
  result.reasons.filter((reason) => reason.rule === rule)

const r4Fields = (result: CheckResult): (string | undefined)[] =>
  ruleReasons(result, 'R4').map((reason) => reason.field)

const EXC_NO_SOURCE = { rule: 'EXC', message: '원문 없음 — R4 검사 못 함' }
const EXC_R4_NUMBERS = { rule: 'EXC', message: '숫자 비교 불가 (R4)' }

describe('checkMedA — 결과 형태', () => {
  it('약 표 행 대상의 CheckResult를 돌려주고 위반이 없으면 pass다', () => {
    expect(checkMedA(med(), 3)).toEqual({
      target: { kind: 'med', index: 3 },
      status: 'pass',
      reasons: [],
    })
  })

  it('얼린 입력으로 불러도 예외가 없고 입력이 그대로다', () => {
    const input = Object.freeze(
      textMed('1일 3회', {
        slots: Object.freeze([{ slot: 'morning' as const }]) as Medication['slots'],
      }),
    )
    const before = JSON.stringify(input)
    expect(() => checkMedA(input, 0)).not.toThrow()
    expect(JSON.stringify(input)).toBe(before)
  })
})

describe('checkMedA — R4 원문 대조', () => {
  it('pdf·text 행의 1회량·횟수·일수가 모두 원문 숫자에 있으면 R4가 없다', () => {
    expectPassWithout(checkMedA(textMed('노바스크정 1정 1일 1회 7일분'), 0), 'R4')
    expectPassWithout(checkMedA(textMed('1정 1회 7일', { source: 'pdf' }), 0), 'R4')
  })

  it('원문에 없는 값의 필드마다 R4 빨강이고 field에 필드 이름을 담는다', () => {
    // 횟수 항목은 2, 기간 항목은 5뿐이므로 횟수 1·일수 7이 없다(1정의 1은 용량 항목)
    const result = checkMedA(textMed('1정 하루 2회 5일분'), 0)
    expectRed(result, 'R4')
    expect(r4Fields(result)).toEqual(['frequency', 'days'])
  })

  describe('항목별 대조(용량·횟수·기간)', () => {
    const threeTimes = { frequency: 3, slots: slotsOf(3) }

    it('«1회 1정 하루 3회 7일분» 원문의 1회량 1·횟수 3·일수 7은 통과한다', () => {
      expect(checkMedA(textMed('1회 1정 하루 3회 7일분', threeTimes), 0).reasons).toEqual([])
    })

    it('«아모디핀정5mg 1정 3회 7일» + 일수 5는 R4(days)다(5는 용량 항목)', () => {
      const result = checkMedA(textMed('아모디핀정5mg 1정 3회 7일', { ...threeTimes, days: 5 }), 0)
      expect(r4Fields(result)).toEqual(['days'])
      expect(result.status).toBe('red')
    })

    it('«1정 3회 5일» + 횟수 5·일수 3은 R4 두 개다(값이 뒤바뀜)', () => {
      const result = checkMedA(
        textMed('1정 3회 5일', { frequency: 5, slots: slotsOf(4), days: 3 }),
        0,
      )
      expect(r4Fields(result)).toEqual(['frequency', 'days'])
    })

    it('시각 항목(«9시»)은 일수의 근거가 아니다', () => {
      const result = checkMedA(textMed('9시 1정 3회 7일', { ...threeTimes, days: 9 }), 0)
      expect(r4Fields(result)).toEqual(['days'])
    })

    // 일수는 단위 «일»(«일분» 포함)인 기간 값만 근거다. 환산하지 않고 날짜의 «일»도 근거가 아니다
    it.each([
      ['1정 1회 2주', 14],
      ['1정 1회 2주', 2],
      ['1정 1회 3시간', 3],
      ['1정 1회 2개월', 2],
      ['1정 1회 3월 5일', 5],
    ])('원문 «%s» + 일수 %i는 R4(days)다', (source, days) => {
      expect(r4Fields(checkMedA(textMed(source, { days }), 0))).toEqual(['days'])
    })

    it('단위 없는 기타 숫자는 어느 필드에든 인정한다', () => {
      expect(checkMedA(textMed('1 3 7', threeTimes), 0).reasons).toEqual([])
    })

    it('용량 항목 숫자는 횟수의 근거가 아니다', () => {
      expect(r4Fields(checkMedA(textMed('3정 1정 7일', threeTimes), 0))).toEqual(['frequency'])
    })
  })

  it('1회량·횟수·일수가 각각 없으면 세 필드 모두 R4다', () => {
    const result = checkMedA(textMed('9정 9회 9일', { dose: 2, frequency: 3, days: 14 }), 0)
    expect(r4Fields(result)).toEqual(['dose', 'frequency', 'days'])
    expect(result.status).toBe('red')
  })

  it('숫자 값으로 비교한다(«0.5»·«.5»와 0.5, «1.0»과 1, 태국·전각 숫자)', () => {
    expectPassWithout(checkMedA(textMed('0.5정 1회 7일', { dose: 0.5 }), 0), 'R4')
    expectPassWithout(checkMedA(textMed('.5정 1회 7일', { dose: 0.5 }), 0), 'R4')
    expectPassWithout(checkMedA(textMed('1회 .5정 7일', { dose: 0.5 }), 0), 'R4')
    expectPassWithout(checkMedA(textMed('1.0정 1회 7.0일'), 0), 'R4')
    expectPassWithout(checkMedA(textMed('๑정 １회 ７일'), 0), 'R4')
  })

  it('공백·줄 시작이 아닌 «.» 뒤 숫자는 소수로 보정하지 않는다(«3회.5일분»의 일수 5)', () => {
    const result = checkMedA(
      textMed('1정 3회.5일분', { frequency: 3, slots: slotsOf(3), days: 5 }),
      0,
    )
    expect(r4Fields(result)).toEqual([])
  })

  it('원문 숫자의 일부만 같은 값(«15»와 1·5)은 인정하지 않는다', () => {
    expect(r4Fields(checkMedA(textMed('15정 15회 15일', { days: 5 }), 0))).toEqual([
      'dose',
      'frequency',
      'days',
    ])
  })

  it('manualFields에 든 필드는 R4에서 빼고 나머지는 계속 적용한다(spec §3.5)', () => {
    const result = checkMedA(
      textMed('1정 1일 1회 7일분', {
        frequency: 2,
        slots: [{ slot: 'morning' }, { slot: 'evening' }],
        days: 14,
        manualFields: ['frequency'],
      }),
      0,
    )
    expect(r4Fields(result)).toEqual(['days'])
    expect(result.status).toBe('red')
  })

  it('krcore 행은 원문과 무관하게 R4 대상이 아니다', () => {
    expectPassWithout(checkMedA(med({ sourceText: '9정 9회 9일' }), 0), 'R4')
    expectPassWithout(checkMedA(med(), 0), 'EXC')
  })

  it('값이 없는 필드는 R4로 보지 않는다', () => {
    const result = checkMedA(textMed('1정 7일', { frequency: undefined }), 0)
    expect(r4Fields(result)).toEqual([])
  })

  it.each([
    ['sourceText가 없는 text', undefined, 'text'],
    ['sourceText가 공백뿐인 pdf', '  \n ', 'pdf'],
  ] as const)('%s 행은 R4 대신 «원문 없음» EXC 노랑이다(G13)', (_name, sourceText, source) => {
    const result = checkMedA(textMed(sourceText, { source }), 0)
    expect(result.reasons).toEqual([EXC_NO_SOURCE])
    expect(result.status).toBe('yellow')
  })

  it('원문이 없어도 대조할 필드가 모두 manualFields면 EXC가 없다', () => {
    const result = checkMedA(textMed(undefined, { manualFields: ['dose', 'frequency', 'days'] }), 0)
    expect(result.reasons).toEqual([])
    expect(result.status).toBe('pass')
  })

  it('정규화 불가 숫자가 있어도 값이 원문 정상 숫자에 있으면 통과한다', () => {
    const result = checkMedA(textMed('Ⅲ 1정 1회 7일'), 0)
    expect(result.reasons).toEqual([])
  })

  it('정규화 불가 숫자가 있고 값이 원문에 없으면 R4 빨강 + «숫자 비교 불가 (R4)» EXC다', () => {
    const result = checkMedA(textMed('1정 Ⅲ회 7일', { frequency: 3, slots: slotsOf(3) }), 0)
    expect(result.reasons).toEqual([
      { rule: 'R4', message: expect.stringContaining('3'), field: 'frequency' },
      EXC_R4_NUMBERS,
    ])
    expect(result.status).toBe('red')
  })
})

describe('checkMedA — Y1 빈 칸', () => {
  it('빈 칸 없는 정기 약은 Y1이 없다', () => {
    expectPassWithout(checkMedA(med(), 0), 'Y1')
  })

  const emptyCases: [string, Partial<Medication>][] = [
    ['제품명', { productName: '  ' }],
    ['1회량', { dose: undefined }],
    ['단위', { unitCode: undefined }],
    ['횟수', { frequency: undefined }],
    ['일수', { days: undefined }],
    ['시간 칸', { slots: [] }],
  ]

  it.each(emptyCases)(
    '정기 약의 %s 빈 칸은 Y1 노랑이고 칸 이름을 문구에 담는다',
    (name, overrides) => {
      const result = checkMedA(med(overrides), 0)
      const y1 = ruleReasons(result, 'Y1')
      expect(y1).toHaveLength(1)
      expect(y1[0]?.message).toContain(name)
      expect(result.status).toBe('yellow')
    },
  )

  it('빈 칸이 여럿이면 Y1 사유 하나에 모든 칸 이름을 담는다', () => {
    const y1 = ruleReasons(checkMedA(med({ dose: undefined, days: undefined }), 0), 'Y1')
    expect(y1).toHaveLength(1)
    expect(y1[0]?.message).toContain('1회량')
    expect(y1[0]?.message).toContain('일수')
  })

  it('irregular 행은 정기 필드를 보지 않고 freeText가 있으면 Y1이 없다', () => {
    const result = checkMedA(
      med({
        irregular: true,
        freeText: '필요할 때 1정',
        dose: undefined,
        frequency: undefined,
        days: undefined,
        slots: [],
      }),
      0,
    )
    expect(rules(result.reasons)).not.toContain('Y1')
  })

  it.each([undefined, '', '   '])('irregular인데 freeText가 %j이면 Y1이다', (freeText) => {
    const y1 = ruleReasons(
      checkMedA(med({ irregular: true, ...(freeText === undefined ? {} : { freeText }) }), 0),
      'Y1',
    )
    expect(y1).toHaveLength(1)
    expect(y1[0]?.message).toContain('용법 문장')
  })

  it('irregular여도 제품명이 비면 Y1이다', () => {
    const y1 = ruleReasons(
      checkMedA(med({ irregular: true, freeText: '필요할 때 1정', productName: '' }), 0),
      'Y1',
    )
    expect(y1[0]?.message).toContain('제품명')
  })
})

describe('checkMedA — Y2 범위 밖', () => {
  it.each([1, 4])('횟수 %i은 범위 안이다', (frequency) => {
    expectPassWithout(checkMedA(med({ frequency, slots: slotsOf(frequency) }), 0), 'Y2')
  })

  it.each([0, 5])('횟수 %i은 Y2 노랑(field frequency)이다', (frequency) => {
    const result = checkMedA(med({ frequency, slots: slotsOf(4) }), 0)
    expect(ruleReasons(result, 'Y2').map((reason) => reason.field)).toEqual(['frequency'])
    expect(result.status).toBe('yellow')
  })

  it.each([1, 90])('일수 %i은 범위 안이다', (days) => {
    expectPassWithout(checkMedA(med({ days }), 0), 'Y2')
  })

  it.each([0, 91])('일수 %i은 Y2 노랑(field days)이다', (days) => {
    const result = checkMedA(med({ days }), 0)
    expect(ruleReasons(result, 'Y2').map((reason) => reason.field)).toEqual(['days'])
    expect(result.status).toBe('yellow')
  })

  it('irregular 행은 횟수 Y2를 보지 않고 일수 Y2만 본다', () => {
    const result = checkMedA(
      med({ irregular: true, freeText: '이틀에 한 번', frequency: 7, days: 120 }),
      0,
    )
    expect(ruleReasons(result, 'Y2').map((reason) => reason.field)).toEqual(['days'])
  })

  it('irregular 행의 일수가 범위 안이면 Y2가 없다', () => {
    const result = checkMedA(
      med({ irregular: true, freeText: '이틀에 한 번', frequency: 7, days: 90 }),
      0,
    )
    expect(rules(result.reasons)).not.toContain('Y2')
  })
})

describe('checkMedA — Y3 시간 칸', () => {
  it('칸 수 = 횟수이고 중복·기본 배치가 없으면 Y3이 없다', () => {
    const result = checkMedA(
      med({ frequency: 2, slots: [{ slot: 'morning' }, { slot: 'evening' }] }),
      0,
    )
    expectPassWithout(result, 'Y3')
  })

  it('칸 수 ≠ 횟수면 Y3 노랑이다', () => {
    const result = checkMedA(med({ frequency: 3, slots: [{ slot: 'morning' }] }), 0)
    expect(rules(result.reasons)).toEqual(['Y3'])
    expect(result.status).toBe('yellow')
  })

  it('같은 칸이 중복되면 Y3이다', () => {
    const result = checkMedA(
      med({ frequency: 2, slots: [{ slot: 'morning' }, { slot: 'morning', mealCode: 'AFTER' }] }),
      0,
    )
    expect(rules(result.reasons)).toEqual(['Y3'])
  })

  it('slotsDefaulted: true면 Y3이다', () => {
    expect(rules(checkMedA(med({ slotsDefaulted: true }), 0).reasons)).toEqual(['Y3'])
  })

  it('slotsDefaulted: false는 Y3이 아니다', () => {
    expectPassWithout(checkMedA(med({ slotsDefaulted: false }), 0), 'Y3')
  })

  it('irregular 행은 Y3 대상이 아니다', () => {
    const result = checkMedA(
      med({ irregular: true, freeText: '필요할 때', frequency: 3, slotsDefaulted: true }),
      0,
    )
    expect(rules(result.reasons)).not.toContain('Y3')
  })
})

describe('checkMedA — Y4 사전에 없는 성분', () => {
  const MedsSchema = z.array(MedicationSchema)
  const unknownMeds = MedsSchema.parse(
    JSON.parse(readFileSync(join(process.cwd(), 'fixtures/phrases/unknown-product.json'), 'utf8')),
  )

  it('사전에 있는 성분(C08CA01) 행은 Y4가 없다', () => {
    expectPassWithout(checkMedA(med(), 0), 'Y4')
  })

  it('unknown-product.json의 두 행은 모두 Y4 노랑이다', () => {
    expect(unknownMeds).toHaveLength(2)
    for (const [index, row] of unknownMeds.entries()) {
      const result = checkMedA({ ...row, sourceText: '1정 1회 7일' }, index)
      expect(result.reasons).toEqual([{ rule: 'Y4', message: '사전에 없는 성분 — 확인 필요' }])
      expect(result.status).toBe('yellow')
    }
  })

  it('사전 조회를 options로 바꿔 끼울 수 있다', () => {
    const result = checkMedA(med(), 0, unknownLookup)
    expect(rules(result.reasons)).toEqual(['Y4'])
  })
})

describe('checkMedA — Y6 자유 용법', () => {
  it('정기 약은 Y6이 없다', () => {
    expectPassWithout(checkMedA(med(), 0), 'Y6')
  })

  it('irregular: true면 Y6 «자유 용법 문장» 노랑이다', () => {
    const result = checkMedA(med({ irregular: true, freeText: '필요할 때 1정' }), 0)
    expect(result.reasons).toEqual([{ rule: 'Y6', message: '자유 용법 문장' }])
    expect(result.status).toBe('yellow')
  })
})

describe('checkMedA — 예외와 중복', () => {
  it('규칙 판정이 던지면 그 규칙만 «검사 중 예외» EXC로 바꾸고 나머지는 계속한다', () => {
    const result = checkMedA(med({ irregular: true, freeText: '필요할 때' }), 0, {
      lookupIngredient: () => {
        throw new Error('boom')
      },
    })
    expect(result.reasons).toEqual([
      { rule: 'EXC', message: '검사 중 예외 (Y4)' },
      { rule: 'Y6', message: '자유 용법 문장' },
    ])
    expect(result.status).toBe('yellow')
  })

  it('규칙 순서는 R4·Y1·Y2·Y3·Y4·Y6이다', () => {
    const result = checkMedA(
      textMed('9', { productName: '', frequency: 5, slots: [{ slot: 'morning' }] }),
      0,
      unknownLookup,
    )
    expect([...new Set(rules(result.reasons))]).toEqual(['R4', 'Y1', 'Y2', 'Y3', 'Y4'])
  })
})
