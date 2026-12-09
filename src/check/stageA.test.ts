import { describe, expect, it } from 'vitest'
import type { CheckResult, Evidence, Reason, RuleId, Sentence } from '../domain/index.ts'
import { phraseText } from '../phrases/index.ts'
import { createProhibitionJudge } from './negation.ts'
import { checkSentenceA } from './stageA.ts'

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
