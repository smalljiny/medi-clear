// PR 리뷰(pr-review-agy.md) 재현 사례: 금지 표지·나열의 금지 여부 불명·선행 소수점·R4 단위 대조
import { describe, expect, it } from 'vitest'
import type { CheckResult, RuleId, Sentence } from '../domain/index.ts'
import type { Medication } from '../domain/medication.ts'
import { checkMedA, checkSentenceA } from './stageA.ts'

function sentence(ko: string): Sentence {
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
  }
}

const check = (memoLine: string, ko: string): CheckResult => checkSentenceA(sentence(ko), memoLine)
const rules = (result: CheckResult): RuleId[] => result.reasons.map((reason) => reason.rule)

// 빨강이거나 Y7 노랑이다(G20: 합칠 수 없는 나열은 Y7이 허용 결과다). pass는 아니다
function expectRedOrY7(result: CheckResult): void {
  expect(result.status).not.toBe('pass')
  if (result.status !== 'red') expect(rules(result)).toContain('Y7')
}

describe('checkSentenceA — PR 리뷰 HIGH 1: 빠져 있던 금지 표지', () => {
  it.each([
    ['음주는 안 된다', '음주는 하셔도 됩니다'],
    ['샤워 불가', '샤워하세요'],
    ['자몽주스 금기', '자몽주스를 드세요'],
    ['상처 긁지 않기', '상처를 긁으세요'],
    ['상처가 물에 닿지 않아야 합니다', '상처가 물에 닿아도 됩니다'],
  ])('메모 «%s» ↔ 정리 «%s»는 R3m 빨강이다', (memo, ko) => {
    const result = check(memo, ko)
    expect(rules(result)).toContain('R3m')
    expect(result.status).toBe('red')
  })

  it('«불가피하게»는 금지 표지가 아니다(메모·정리 모두 허용)', () => {
    const result = check('불가피하게 드셔야 하면 연락하세요', '불가피하게 드셔야 하면 연락하세요')
    expect(result.reasons).toEqual([])
  })
})

describe('checkSentenceA — PR 리뷰 HIGH 2: 나열 중간의 불명 구절', () => {
  it.each([
    ['음주, 뜨거운 사우나, 흡연 금지', '음주는 하셔도 됩니다'],
    ['달리기, 격렬한 운동, 수영 금지', '달리기는 하셔도 됩니다'],
    [
      '음주, 격렬한 운동, 흡연 금지',
      '음주는 괜찮습니다. 격렬한 운동은 하지 마세요. 흡연은 하지 마세요.',
    ],
  ])('메모 «%s» ↔ 정리 «%s»는 통과가 아니다(빨강 또는 Y7)', (memo, ko) => {
    expectRedOrY7(check(memo, ko))
  })
})

describe('checkSentenceA — PR 리뷰 HIGH 3: 서술어 없는 구절이 금지 구절 앞에 있음', () => {
  it.each([
    ['마사지, 찜질 금지', '마사지는 하셔도 됩니다'],
    ['콜라, 커피 금지', '콜라는 드셔도 됩니다'],
    ['라면, 과자 금지', '라면은 드셔도 됩니다'],
    ['과자, 탄산음료 금지', '과자는 드셔도 됩니다'],
    ['3일간 샤워, 7일간 목욕 금지', '3일간 샤워는 하셔도 됩니다. 7일간 목욕은 하지 마세요.'],
    ['1주일 음주, 2주일 흡연 금지', '1주일 동안 음주는 하셔도 됩니다'],
  ])('메모 «%s» ↔ 정리 «%s»는 통과가 아니다(빨강 또는 Y7)', (memo, ko) => {
    expectRedOrY7(check(memo, ko))
  })

  // 허용 서술어가 분명한 앞 구절은 지금 결과(반전이면 R3m 빨강)를 유지한다
  it.each([
    ['샤워 괜찮아, 목욕 금지', '샤워하지 마세요. 목욕도 하지 마세요.'],
    ['샤워 가능, 목욕 금지', '샤워하지 마세요. 목욕도 하지 마세요.'],
    ['가벼운 운동 권장, 수영 금지', '가벼운 운동은 하지 마세요. 수영도 하지 마세요.'],
    ['물을 많이 드시고, 술은 금지', '물을 많이 드시지 마세요. 술도 드시지 마세요.'],
  ])('메모 «%s» ↔ 정리 «%s»는 R3m 빨강이다', (memo, ko) => {
    const result = check(memo, ko)
    expect(rules(result)).toContain('R3m')
    expect(result.status).toBe('red')
  })

  it.each([
    ['샤워 괜찮아, 목욕 금지', '샤워는 하셔도 됩니다. 목욕은 하지 마세요.'],
    ['샤워 가능, 목욕 금지', '샤워는 하셔도 됩니다. 목욕은 하지 마세요.'],
  ])('메모 «%s» ↔ 정리 «%s»는 통과한다', (memo, ko) => {
    expect(check(memo, ko).reasons).toEqual([])
  })
})

describe('checkSentenceA — PR 리뷰 HIGH 4: 정수부 없는 소수', () => {
  it('메모 «.5정 복용» ↔ 정리 «5정 복용»은 R2m 빨강이다', () => {
    const result = check('.5정 복용', '5정 복용')
    expect(rules(result)).toContain('R2m')
    expect(result.status).toBe('red')
  })

  it('메모 «.5정 복용» ↔ 정리 «0.5정 복용»은 통과한다', () => {
    expect(check('.5정 복용', '0.5정 복용').reasons).toEqual([])
  })
})

// 원문 대조 대상 행(text)
function textMed(sourceText: string, overrides: Partial<Medication> = {}): Medication {
  return {
    productName: '타이레놀정500밀리그램',
    ingredientCode: 'N02BE01',
    dose: 1,
    unitCode: 'TAB',
    frequency: 3,
    slots: [{ slot: 'morning' }, { slot: 'noon' }, { slot: 'evening' }],
    days: 5,
    irregular: false,
    confirmed: false,
    manualFields: [],
    source: 'text',
    sourceText,
    ...overrides,
  }
}

const r4Fields = (result: CheckResult): (string | undefined)[] =>
  result.reasons.filter((reason) => reason.rule === 'R4').map((reason) => reason.field)

describe('checkMedA — PR 리뷰 HIGH 5: R4 단위·«1일 N회»', () => {
  const source = '타이레놀 500mg 1정 1일 3회 5일분'

  it('올바른 행(1정·3회·5일)은 R4가 없다', () => {
    expect(r4Fields(checkMedA(textMed(source), 0))).toEqual([])
  })

  it('1회량 500을 정(TAB) 단위로 읽으면 R4(dose)다(500은 mg)', () => {
    const result = checkMedA(textMed(source, { dose: 500 }), 0)
    expect(r4Fields(result)).toEqual(['dose'])
    expect(result.status).toBe('red')
  })

  it.each([['1일 3회'], ['1일3회'], ['1일 3번']])(
    '«%s»의 «1일»은 일수 1의 근거가 아니다',
    (frequencyText) => {
      const result = checkMedA(textMed(`타이레놀 500mg 1정 ${frequencyText} 5일분`, { days: 1 }), 0)
      expect(r4Fields(result)).toEqual(['days'])
      expect(result.status).toBe('red')
    },
  )

  it('단위 코드가 원문 단위와 맞으면 근거다(CAP·캡슐, ML·mL, PACK·포)', () => {
    expect(r4Fields(checkMedA(textMed('2캡슐 3회 5일', { dose: 2, unitCode: 'CAP' }), 0))).toEqual(
      [],
    )
    expect(r4Fields(checkMedA(textMed('5mL 3회 5일', { dose: 5, unitCode: 'ML' }), 0))).toEqual([])
    expect(r4Fields(checkMedA(textMed('1포 3회 5일', { dose: 1, unitCode: 'PACK' }), 0))).toEqual(
      [],
    )
    expect(r4Fields(checkMedA(textMed('1알 3회 5일', { dose: 1, unitCode: 'TAB' }), 0))).toEqual([])
  })

  it('단위 코드와 다른 단위의 용량은 근거가 아니다(CAP ↔ 정, ML ↔ mg)', () => {
    expect(r4Fields(checkMedA(textMed('2정 3회 5일', { dose: 2, unitCode: 'CAP' }), 0))).toEqual([
      'dose',
    ])
    expect(r4Fields(checkMedA(textMed('5mg 3회 5일', { dose: 5, unitCode: 'ML' }), 0))).toEqual([
      'dose',
    ])
  })

  it('단위 없는 기타 숫자는 단위 코드와 관계없이 근거다', () => {
    expect(r4Fields(checkMedA(textMed('2 3회 5일', { dose: 2, unitCode: 'CAP' }), 0))).toEqual([])
  })

  it('단위 코드가 비었거나 모르는 코드면 용량 항목은 단위와 관계없이 근거다', () => {
    expect(
      r4Fields(checkMedA(textMed('500mg 3회 5일', { dose: 500, unitCode: undefined }), 0)),
    ).toEqual([])
    expect(
      r4Fields(checkMedA(textMed('500mg 3회 5일', { dose: 500, unitCode: 'XYZ' }), 0)),
    ).toEqual([])
  })

  it('«1일 1회 7일분»처럼 일수가 따로 있으면 그 값이 근거다', () => {
    expect(
      r4Fields(
        checkMedA(
          textMed('1정 1일 1회 7일분', { frequency: 1, slots: [{ slot: 'morning' }], days: 7 }),
          0,
        ),
      ),
    ).toEqual([])
  })
})

describe('checkSentenceA — PR 2차 리뷰 HIGH 1: 명사형 «하기»·행위 명사 앞 구절', () => {
  it.each([
    ['무리한 운동하기, 수영 금지', '무리한 운동은 하셔도 됩니다. 수영은 하지 마세요.'],
    ['뜨거운 물로 샤워하기, 목욕 금지', '뜨거운 물로 샤워하셔도 됩니다. 목욕은 하지 마세요.'],
    ['카페인 섭취, 음주 금지', '카페인 섭취는 하셔도 됩니다'],
    ['아스피린 복용, 음주 금지', '아스피린 복용은 하셔도 됩니다'],
    ['파스 사용, 목욕 금지', '파스 사용은 하셔도 됩니다'],
  ])('메모 «%s» ↔ 정리 «%s»는 통과가 아니다(빨강 또는 Y7)', (memo, ko) => {
    expectRedOrY7(check(memo, ko))
  })
})

describe('checkSentenceA — PR 2차 리뷰 HIGH 2: 서술어가 분명한 앞 구절', () => {
  it.each([
    ['샤워는 해도 되지만, 목욕은 금지', '샤워는 하지 마세요. 목욕도 하지 마세요.'],
    [
      '가벼운 산책은 좋으나, 무리한 운동 금지',
      '가벼운 산책은 하지 마세요. 무리한 운동도 하지 마세요.',
    ],
    ['샤워할 수 있음, 목욕 금지', '샤워하지 마세요. 목욕도 하지 마세요.'],
  ])('메모 «%s» ↔ 정리 «%s»는 R3m 빨강이다', (memo, ko) => {
    const result = check(memo, ko)
    expect(rules(result)).toContain('R3m')
    expect(result.status).toBe('red')
  })

  it.each([
    ['어지러우면, 운전하지 마세요', '어지러우면, 운전하지 마세요'],
    ['열이 38도 이상이면, 샤워 금지', '열이 38도 이상이면, 샤워하지 마세요'],
  ])('메모 «%s» ↔ 정리 «%s»는 Y7 없이 통과한다', (memo, ko) => {
    const result = check(memo, ko)
    expect(result.reasons).toEqual([])
    expect(result.status).toBe('pass')
  })
})

describe('checkSentenceA — PR 2차 리뷰 MEDIUM 3·LOW 4: «안 되»·«불가» 범위', () => {
  it('증상 조건절 «안 되면»은 금지가 아니다(거짓 빨강 없음)', () => {
    const result = check('지혈이 안 되면 병원에 연락하세요', '지혈이 안 되면 병원에 연락하세요')
    expect(result.reasons).toEqual([])
  })

  it('메모 «지혈이 안 되면 병원에 연락하세요» ↔ 풀어 쓴 정리는 R3m이 아니다', () => {
    const result = check(
      '지혈이 안 되면 병원에 연락하세요',
      '출혈이 멈추지 않으면 병원에 연락하세요',
    )
    expect(rules(result)).not.toContain('R3m')
  })

  it('메모 «샤워 금지» ↔ 이중 부정 «샤워가 안 되는 것은 아닙니다»는 R3m 빨강이다', () => {
    const result = check('샤워 금지', '샤워가 안 되는 것은 아닙니다')
    expect(rules(result)).toContain('R3m')
    expect(result.status).toBe('red')
  })

  it('메모 «이불 가볍게 덮으세요» ↔ 정리 «얇은 이불을 덮으세요»는 R3m이 아니다', () => {
    expect(rules(check('이불 가볍게 덮으세요', '얇은 이불을 덮으세요'))).not.toContain('R3m')
  })
})

describe('checkMedA — PR 2차 리뷰 LOW 6: «1일 N~M회»와 역경계', () => {
  it('«1일 1~2회»의 «1일»은 일수 1의 근거가 아니다', () => {
    const result = checkMedA(
      textMed('1정 1일 1~2회 5일분', {
        frequency: 2,
        slots: [{ slot: 'morning' }, { slot: 'evening' }],
        days: 1,
      }),
      0,
    )
    expect(r4Fields(result)).toEqual(['days'])
    expect(result.status).toBe('red')
  })

  it('«1일 1회 1일분»의 일수 1은 «1일분»이 근거다', () => {
    const result = checkMedA(
      textMed('1정 1일 1회 1일분', { frequency: 1, slots: [{ slot: 'morning' }], days: 1 }),
      0,
    )
    expect(r4Fields(result)).toEqual([])
  })

  it('«11일 3회»의 «11일»은 가리지 않는다(일수 11 통과)', () => {
    expect(r4Fields(checkMedA(textMed('1정 11일 3회', { days: 11 }), 0))).toEqual([])
  })
})

describe('checkSentenceA — PR 3차 리뷰', () => {
  it.each([
    ['상처를 긁거나, 문지르지 마세요', '상처를 긁으셔도 됩니다. 문지르지 마세요.'],
    [
      '무거운 것을 들거나, 격렬한 운동 금지',
      '무거운 것을 드셔도 됩니다. 격렬한 운동은 하지 마세요.',
    ],
    ['술을 마시거나, 흡연 금지', '술은 마셔도 됩니다. 흡연은 하지 마세요.'],
    ['뜨거운 물로 샤워하거나, 목욕 금지', '뜨거운 물로 샤워하셔도 됩니다. 목욕은 하지 마세요.'],
    ['사우나에 가거나, 탕 목욕 금지', '사우나에 가셔도 됩니다. 탕 목욕은 하지 마세요.'],
  ])('HIGH 1: 메모 «%s» ↔ 정리 «%s»는 통과가 아니다(빨강 또는 Y7)', (memo, ko) => {
    expectRedOrY7(check(memo, ko))
  })

  it.each([
    ['목욕은 안 되지만, 샤워는 됩니다', '목욕은 하셔도 됩니다. 샤워는 됩니다.'],
    ['샤워는 안 되세요', '샤워는 하셔도 됩니다'],
    ['목욕은 안 되십니다', '목욕은 하셔도 됩니다'],
    ['술은 안 되지', '술은 마셔도 됩니다'],
    ['술은 안 되잖아요', '술은 마셔도 됩니다'],
    ['샤워 금지', '샤워가 안 된다는 것은 아닙니다'],
  ])('MEDIUM 2·LOW 4: 메모 «%s» ↔ 정리 «%s»는 R3m 빨강이다', (memo, ko) => {
    const result = check(memo, ko)
    expect(rules(result)).toContain('R3m')
    expect(result.status).toBe('red')
  })

  it.each([
    '출혈이 생기면, 샤워 금지',
    '통증이 심해지면, 운동 금지',
    '속이 쓰리면, 복용 금지',
    '피가 나오면, 샤워 금지',
  ])('LOW 3: 같은 정상 문장 «%s»는 Y7 없이 통과한다', (text) => {
    const result = check(text, text)
    expect(result.reasons).toEqual([])
    expect(result.status).toBe('pass')
  })
})

describe('checkSentenceA — PR 4차 리뷰', () => {
  it.each([
    ['배뇨가 안 되지 않는지 확인하세요', '소변이 잘 나오는지 확인하세요'],
    ['지혈이 안 되지 않는지 관찰하세요', '출혈이 멈추는지 관찰하세요'],
    ['소화가 안 되지 않았는지 확인하세요', '소화가 잘 되는지 확인하세요'],
    ['열이 조절이 안 되지 않나요?', '열이 잘 조절되고 있나요?'],
  ])('MEDIUM 1: 메모 «%s» ↔ 정리 «%s»는 빨강이 아니다', (memo, ko) => {
    const result = check(memo, ko)
    expect(rules(result)).not.toContain('R3m')
    expect(result.status).not.toBe('red')
  })

  it.each([
    '샤워가 안 되지 않습니다',
    '샤워하면 안 되는 것이 아닙니다',
    '샤워가 안 된다는 것이 아닙니다',
    '샤워하면 안 되는 것은 아님',
    '샤워가 안 된다는 것은 아님',
  ])('메모 «샤워 금지» ↔ 정리 «%s»는 R3m 빨강이다', (ko) => {
    const result = check('샤워 금지', ko)
    expect(rules(result)).toContain('R3m')
    expect(result.status).toBe('red')
  })
})

describe('checkSentenceA — PR 5차 리뷰 선택 보강', () => {
  it('메모 «샤워 금지» ↔ 정리 «샤워하면 안 되지 않습니다»는 R3m 빨강이다', () => {
    const result = check('샤워 금지', '샤워하면 안 되지 않습니다')
    expect(rules(result)).toContain('R3m')
    expect(result.status).toBe('red')
  })
})
