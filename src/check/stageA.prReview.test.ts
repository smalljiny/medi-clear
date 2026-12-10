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
