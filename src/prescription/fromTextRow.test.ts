import { describe, expect, it } from 'vitest'
import { MedicationSchema, type MedSource } from '../domain'
import { rowToMedication } from './fromTextRow'
import type { ParseTextRow } from './parseTextContract'

const SOURCE_TEXT = '1 타이레놀정 1 정 3 5 아침 식전\n2 부루펜정 1~2 정 필요시'

function row(fields: Partial<ParseTextRow> = {}): ParseTextRow {
  return { line: 1, productName: '타이레놀정', ...fields }
}

describe('rowToMedication 공통 필드', () => {
  it.each<MedSource>(['pdf', 'text'])(
    'source=%s: 인자값·전체 텍스트·확인 전 상태로 만든다',
    (source) => {
      const med = rowToMedication(
        row({ doseText: '1', unitText: '정', frequencyText: '3', daysText: '5' }),
        source,
        SOURCE_TEXT,
      )
      expect(med.source).toBe(source)
      expect(med.sourceText).toBe(SOURCE_TEXT)
      expect(med.confirmed).toBe(false)
      expect(med.manualFields).toEqual([])
      expect('ingredientCode' in med).toBe(false)
      expect(MedicationSchema.safeParse(med).success).toBe(true)
    },
  )

  it('제품명 앞뒤 공백을 지운다', () => {
    expect(rowToMedication(row({ productName: '  타이레놀정 ' }), 'text', '').productName).toBe(
      '타이레놀정',
    )
  })

  it('입력 행을 바꾸지 않는다', () => {
    const input = Object.freeze(
      row({ doseText: '1~2정', frequencyText: 'TID', daysText: '5일', usageText: '필요시' }),
    )
    const copy = structuredClone(input)
    rowToMedication(input, 'pdf', SOURCE_TEXT)
    rowToMedication(Object.freeze(row({ usageText: '아침 식전' })), 'pdf', SOURCE_TEXT)
    expect(input).toEqual(copy)
  })

  it('MedicationSchema를 통과하지 못하면 예외를 던진다', () => {
    expect(() => rowToMedication(row(), 'bogus' as MedSource, '')).toThrow()
  })
})

describe('rowToMedication 용량(doseText·unitText)', () => {
  it.each([
    ['«1»', { doseText: '1' }, 1, undefined],
    ['«0.5»', { doseText: '0.5' }, 0.5, undefined],
    ['«1정»(숫자 뒤 단위 글자)', { doseText: '1정' }, 1, 'TAB'],
    ['«1 캡슐»', { doseText: '1 캡슐' }, 1, 'CAP'],
    ['«1» + unitText «정»', { doseText: '1', unitText: '정' }, 1, 'TAB'],
    [
      'unitText가 있으면 용량 글자 뒤 단위보다 우선',
      { doseText: '1정', unitText: '캡슐' },
      1,
      'CAP',
    ],
    ['모르는 unitText', { doseText: '10', unitText: 'mg' }, 10, undefined],
    ['공백뿐인 unitText는 없는 것으로 본다', { doseText: '1정', unitText: '  ' }, 1, 'TAB'],
    ['«0»은 용량이 아니다', { doseText: '0' }, undefined, undefined],
    ['숫자 없음', { doseText: '한 알' }, undefined, undefined],
    ['doseText 없음', {}, undefined, undefined],
    // 숫자 하나만 믿는다: 분수·소수점 앞 생략·여러 숫자·음수·날짜는 용량도 단위 글자도 비운다
    ['«1/2정»(분수)', { doseText: '1/2정' }, undefined, undefined],
    ['«½»(NFKC 뒤 1⁄2)', { doseText: '½' }, undefined, undefined],
    ['«½정»', { doseText: '½정' }, undefined, undefined],
    ['«.5»', { doseText: '.5' }, undefined, undefined],
    ['«1회 2정»', { doseText: '1회 2정' }, undefined, undefined],
    ['«-1»', { doseText: '-1' }, undefined, undefined],
    ['«2026-12-09»', { doseText: '2026-12-09' }, undefined, undefined],
    ['«1정/일»(뒤 글자에 /)', { doseText: '1정/일' }, undefined, undefined],
    ['숫자를 버려도 unitText는 단위로 쓴다', { doseText: '1/2', unitText: '정' }, undefined, 'TAB'],
    // 전각 글자는 NFKC로 읽는다
    ['«１정»(전각)', { doseText: '１정' }, 1, 'TAB'],
    ['«０.５»(전각)', { doseText: '０.５' }, 0.5, undefined],
    ['전각 unitText «ｍＬ»', { doseText: '5', unitText: 'ｍＬ' }, 5, 'ML'],
  ])('%s', (_label, fields, dose, unitCode) => {
    const med = rowToMedication(row(fields), 'pdf', '')
    expect(med.dose).toBe(dose)
    expect(med.unitCode).toBe(unitCode)
    expect(med.irregular).toBe(false)
  })

  it('«1~2»는 범위라 irregular이고 dose를 비운다', () => {
    const med = rowToMedication(row({ doseText: '1~2', usageText: '식후' }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.dose).toBeUndefined()
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
    expect(med.freeText).toBe('식후')
  })

  it('«1-2정»은 범위 뒤 단위 글자를 읽고, 용법이 없으면 freeText를 «1회 1~2정»으로 만든다', () => {
    const med = rowToMedication(row({ doseText: '1-2정' }), 'text', '')
    expect(med.irregular).toBe(true)
    expect(med.dose).toBeUndefined()
    expect(med.unitCode).toBe('TAB')
    expect(med.freeText).toBe('1회 1~2정')
  })

  it.each([
    ['unitText가 있으면 그 단위로 만든다', { doseText: '0.5~1', unitText: '포' }, '1회 0.5~1포'],
    ['공백뿐인 용법도 없는 것으로 본다', { doseText: '1~2캡슐', usageText: '  ' }, '1회 1~2캡슐'],
    ['모르는 단위는 글자 그대로 쓴다', { doseText: '1~2스푼' }, '1회 1~2스푼'],
    ['전각 범위 «１～２정»', { doseText: '１～２정' }, '1회 1~2정'],
    ['단위 글자가 없으면 비운다', { doseText: '1~2' }, undefined],
    ['low > high면 비운다', { doseText: '3~2정' }, undefined],
  ])('범위 용량 freeText: %s', (_label, fields, freeText) => {
    const med = rowToMedication(row(fields), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe(freeText)
  })

  it('용법 원문이 있으면 용법 원문 뒤에 범위 문장을 «, »로 잇는다', () => {
    const med = rowToMedication(row({ doseText: '1-2정', usageText: '통증 시' }), 'pdf', '')
    expect(med.freeText).toBe('통증 시, 1회 1~2정')
  })
})

describe('rowToMedication 횟수(frequencyText) — spec §3.2', () => {
  it.each([
    ['«3»', '3', 3],
    ['«1일 3회»', '1일 3회', 3],
    ['«1 일 2 회»', '1 일 2 회', 2],
    ['«1일3회»(공백 없음)', '1일3회', 3],
    ['«１일３회»(전각)', '１일３회', 3],
    ['«ＴＩＤ»(전각)', 'ＴＩＤ', 3],
    ['«11일 3회»는 «1일 n회»가 아니다', '11일 3회', undefined],
    ['«0.1일 3회»는 «1일 n회»가 아니다', '0.1일 3회', undefined],
    ['«QD»', 'QD', 1],
    ['«BID»', 'BID', 2],
    ['«bid»', 'bid', 2],
    ['«TID»', 'TID', 3],
    ['«QID»', 'QID', 4],
    ['«3회»', '3회', 3],
    ['«하루 세 번»(비움)', '하루 세 번', undefined],
    ['«1.5»(정수 아님)', '1.5', undefined],
    ['«0»', '0', undefined],
    ['숫자 둘(«2 3»)', '2 3', undefined],
    ['«QIDX»(낱말 아님)', 'QIDX', undefined],
  ])('%s → %s', (_label, frequencyText, frequency) => {
    expect(rowToMedication(row({ frequencyText }), 'pdf', '').frequency).toBe(frequency)
  })

  it('frequencyText가 없으면 비운다', () => {
    expect(rowToMedication(row(), 'pdf', '').frequency).toBeUndefined()
  })
})

describe('rowToMedication 일수(daysText)', () => {
  it.each([
    ['«5»', '5', 5],
    ['«5일»', '5일', 5],
    ['«５일»(전각)', '５일', 5],
    ['«0»', '0', undefined],
    ['«2.5»', '2.5', undefined],
    ['숫자 둘', '5일 7일', undefined],
    ['숫자 없음', '닷새', undefined],
  ])('%s → %s', (_label, daysText, days) => {
    expect(rowToMedication(row({ daysText }), 'pdf', '').days).toBe(days)
  })
})

describe('rowToMedication 용법(usageText)', () => {
  it('«아침 식전»은 아침 칸·식전이다', () => {
    const med = rowToMedication(row({ frequencyText: '1', usageText: '아침 식전' }), 'pdf', '')
    expect(med.slots).toEqual([{ slot: 'morning', mealCode: 'BEFORE_MEAL' }])
    expect(med.slotsDefaulted).toBe(false)
    expect(med.irregular).toBe(false)
    expect(med.freeText).toBeUndefined()
  })

  it('시점 낱말이 없으면 횟수별 기본 칸을 쓴다', () => {
    const med = rowToMedication(row({ frequencyText: 'TID', usageText: '식후' }), 'pdf', '')
    expect(med.slots).toEqual([
      { slot: 'morning', mealCode: 'AFTER_MEAL' },
      { slot: 'noon', mealCode: 'AFTER_MEAL' },
      { slot: 'evening', mealCode: 'AFTER_MEAL' },
    ])
    expect(med.slotsDefaulted).toBe(true)
  })

  it('용법·횟수가 모두 없으면 빈 칸이고 slotsDefaulted는 false다', () => {
    const med = rowToMedication(row(), 'pdf', '')
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
  })

  it('용법 없이 횟수만 있으면 기본 칸이다', () => {
    const med = rowToMedication(row({ frequencyText: '2' }), 'text', '')
    expect(med.slots).toEqual([{ slot: 'morning' }, { slot: 'evening' }])
    expect(med.slotsDefaulted).toBe(true)
  })

  it.each(['필요시', ' 통증 시 복용 ', 'prn', '격일 아침', '주 2회', '3일마다'])(
    '«%s»는 irregular이고 freeText는 용법 원문이다',
    (usageText) => {
      const med = rowToMedication(
        row({ doseText: '1', frequencyText: '3', usageText }),
        'text',
        SOURCE_TEXT,
      )
      expect(med.irregular).toBe(true)
      expect(med.slots).toEqual([])
      expect(med.slotsDefaulted).toBe(false)
      expect(med.freeText).toBe(usageText)
      expect(MedicationSchema.safeParse(med).success).toBe(true)
    },
  )

  it('전각 용법 «３일마다»도 자유 용법이고 freeText는 정규화 전 원문이다', () => {
    const med = rowToMedication(row({ usageText: '３일마다' }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe('３일마다')
  })

  it('«식후 30-60분»은 용법 칸이라 범위로 보지 않는다', () => {
    const med = rowToMedication(row({ frequencyText: '3', usageText: '식후 30-60분' }), 'pdf', '')
    expect(med.irregular).toBe(false)
    expect(med.slotsDefaulted).toBe(true)
  })

  it('공백뿐인 용법은 freeText로 쓰지 않는다', () => {
    const med = rowToMedication(row({ doseText: '1~2', usageText: '   ' }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBeUndefined()
  })
})

describe('rowToMedication 횟수 칸의 자유 용법 낱말(H1)', () => {
  it.each([
    ['주 3회', '아침 식후'],
    ['격일 1회', '아침 식후'],
  ])('횟수 «%s»는 irregular이고 frequency·slots를 비운다', (frequencyText, usageText) => {
    const med = rowToMedication(row({ doseText: '1', frequencyText, usageText }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.frequency).toBeUndefined()
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
    // freeText는 용법 원문 뒤에 횟수 원문을 잇는다(횟수 정보를 잃지 않는다)
    expect(med.freeText).toBe(`${usageText}, ${frequencyText}`)
  })

  it('용법 원문이 없으면 횟수 원문(정규화 전)을 freeText로 쓴다', () => {
    const med = rowToMedication(row({ doseText: '1', frequencyText: '주 ３회' }), 'text', '')
    expect(med.irregular).toBe(true)
    expect(med.frequency).toBeUndefined()
    expect(med.freeText).toBe('주 ３회')
  })

  it.each([
    ['범위 + 자유 횟수', { doseText: '1~2정', frequencyText: '격일' }, '격일, 1회 1~2정'],
    ['범위 + 주 3회', { doseText: '1~2정', frequencyText: '주 3회' }, '주 3회, 1회 1~2정'],
    [
      '용법 + 자유 횟수 + 범위(이 순서)',
      { doseText: '1~2정', frequencyText: '주 3회', usageText: '아침 식후' },
      '아침 식후, 주 3회, 1회 1~2정',
    ],
    [
      '용법 원문에 이미 있는 횟수 원문은 다시 넣지 않는다',
      { doseText: '1', frequencyText: '주 3회', usageText: '주 3회 아침 식후' },
      '주 3회 아침 식후',
    ],
    [
      '범위 문장 뒤에 정규 횟수 «1일 n회»를 잇는다(KR Core와 같은 순서, H1)',
      { doseText: '1~2정', frequencyText: '3', usageText: '식후' },
      '식후, 1회 1~2정, 1일 3회',
    ],
  ])('freeText 조각 잇기: %s', (_label, fields, freeText) => {
    const med = rowToMedication(row(fields), 'text', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe(freeText)
  })

  it('정규 행은 freeText가 없다', () => {
    const med = rowToMedication(
      row({ doseText: '1정', frequencyText: '3', usageText: '식후' }),
      'text',
      '',
    )
    expect(med.irregular).toBe(false)
    expect(med.freeText).toBeUndefined()
  })

  it('횟수가 정규이고 용법만 자유 용법이면 횟수는 그대로 읽는다', () => {
    const med = rowToMedication(row({ frequencyText: '3', usageText: '필요시' }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.frequency).toBe(3)
  })
})

describe('rowToMedication 일수 칸의 단위(H2)', () => {
  it.each([
    ['«2주»', '2주'],
    ['«1개월»', '1개월'],
    ['«5일분»', '5일분'],
    ['«5회»', '5회'],
  ])('%s는 일 단위가 아니라 비운다', (_label, daysText) => {
    expect(rowToMedication(row({ daysText }), 'pdf', '').days).toBeUndefined()
  })

  it.each([
    ['«5 일 »', '5 일 ', 5],
    ['«5일간»', '5일간', 5],
    ['«5 일 간»', '5 일 간', 5],
    ['«총 7일»', '총 7일', 7],
    ['«３»', '３', 3],
  ])('%s → %s', (_label, daysText, days) => {
    expect(rowToMedication(row({ daysText }), 'pdf', '').days).toBe(days)
  })
})

describe('rowToMedication 너무 큰 숫자(M4)', () => {
  const huge = '99999999999999999999'
  const infinite = '9'.repeat(400)

  it.each([
    ['횟수', { frequencyText: huge }, 'frequency'],
    ['«1일 n회» 횟수', { frequencyText: `1일 ${huge}회` }, 'frequency'],
    ['일수', { daysText: huge }, 'days'],
    ['용량(Infinity)', { doseText: infinite }, 'dose'],
    ['용량(Infinity) + 단위', { doseText: `${infinite}정` }, 'dose'],
  ] as const)('%s가 너무 크면 예외 없이 비운다', (_label, fields, key) => {
    const med = rowToMedication(row(fields), 'pdf', '')
    expect(med[key]).toBeUndefined()
    expect(MedicationSchema.safeParse(med).success).toBe(true)
  })

  it('범위 양 끝이 Infinity여도 예외 없이 freeText를 비운다', () => {
    const med = rowToMedication(row({ doseText: `1~${infinite}정` }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBeUndefined()
  })
})

describe('rowToMedication 양 끝을 읽지 못하는 범위(M3 회귀)', () => {
  it.each([
    ['1/2~1정', '1회 1/2~1정, 1일 3회'],
    ['1⁄2~1정', '1회 1⁄2~1정, 1일 3회'],
    ['½~1정', '1회 ½~1정, 1일 3회'],
    ['1/2-1정', '1회 1/2-1정, 1일 3회'],
    ['1~1/2정', '1회 1~1/2정, 1일 3회'],
  ])('«%s»는 irregular, 용량·칸을 비우고 원문으로 범위 문장을 만든다', (doseText, freeText) => {
    const med = rowToMedication(row({ doseText, frequencyText: '3' }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.dose).toBeUndefined()
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
    expect(med.freeText).toBe(freeText)
  })

  it('단위 칸이 따로 있으면 범위 문장 뒤에 단위 원문을 붙인다', () => {
    const med = rowToMedication(row({ doseText: '1⁄2~1', unitText: '정' }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.unitCode).toBe('TAB')
    expect(med.freeText).toBe('1회 1⁄2~1정')
  })

  it('원문이 이미 «1회»로 시작하면 다시 붙이지 않는다', () => {
    const med = rowToMedication(row({ doseText: '1회 ½~1정' }), 'pdf', '')
    expect(med.freeText).toBe('1회 ½~1정')
  })

  it('용법 원문 뒤에 원문 범위 문장을 잇는다', () => {
    const med = rowToMedication(row({ doseText: '½~1정', usageText: '식후' }), 'pdf', '')
    expect(med.freeText).toBe('식후, 1회 ½~1정')
  })

  it('날짜 «2026-12-09»는 범위가 아니다', () => {
    const med = rowToMedication(row({ doseText: '2026-12-09' }), 'pdf', '')
    expect(med.irregular).toBe(false)
    expect(med.freeText).toBeUndefined()
  })
})

describe('rowToMedication 횟수 칸은 하루 횟수가 분명할 때만 읽는다(C1)', () => {
  it.each([
    ['«3»', '3', 3],
    ['«3회»', '3회', 3],
    ['«3번»', '3번', 3],
    ['«1일 3회»', '1일 3회', 3],
    ['«1일 2번»', '1일 2번', 2],
    ['«하루 2회»', '하루 2회', 2],
    ['«하루 3번»', '하루 3번', 3],
    ['« TID »', ' TID ', 3],
  ])('%s → 정규 횟수 %s', (_label, frequencyText, frequency) => {
    const med = rowToMedication(row({ doseText: '1정', frequencyText }), 'text', '')
    expect(med.frequency).toBe(frequency)
    expect(med.irregular).toBe(false)
  })

  it.each([
    '월 1회',
    '2주마다',
    '2일에 한 번',
    '8시간마다',
    'Q8H',
    'Q1W',
    'Q2D',
    'QOD',
    '1개월마다',
    '-3',
    '3회/일',
    '하루 세 번',
    '1일 1회 아침',
  ])('«%s»는 자유 용법이고 frequency·slots를 비우며 원문을 freeText에 둔다', (frequencyText) => {
    const med = rowToMedication(row({ doseText: '1정', frequencyText }), 'text', '')
    expect(med.irregular).toBe(true)
    expect(med.frequency).toBeUndefined()
    expect(med.slots).toEqual([])
    expect(med.slotsDefaulted).toBe(false)
    expect(med.freeText).toBe(frequencyText)
    expect(MedicationSchema.safeParse(med).success).toBe(true)
  })

  it('용법 원문 뒤에 이해하지 못한 횟수 원문을 잇는다', () => {
    const med = rowToMedication(
      row({ doseText: '1정', frequencyText: '월 1회', usageText: '아침 식후' }),
      'text',
      '',
    )
    expect(med.freeText).toBe('아침 식후, 월 1회')
  })
})

describe('rowToMedication 범위·대안 횟수(H2)', () => {
  it.each(['1일 1회~2회', '1일 2회 또는 3회', '2~3회', '2-3', '1일 2~3회'])(
    '«%s»는 자유 용법이고 frequency를 비운다',
    (frequencyText) => {
      const med = rowToMedication(row({ doseText: '1정', frequencyText }), 'text', '')
      expect(med.irregular).toBe(true)
      expect(med.frequency).toBeUndefined()
      expect(med.slots).toEqual([])
      expect(med.freeText).toBe(frequencyText)
    },
  )
})

describe('rowToMedication 범위 용량 + 정규 횟수의 freeText(H1)', () => {
  it.each([
    ['용법 없음', { doseText: '1~2정', frequencyText: '3' }, '1회 1~2정, 1일 3회'],
    ['TID', { doseText: '1~2정', frequencyText: 'TID' }, '1회 1~2정, 1일 3회'],
    ['단위 칸', { doseText: '0.5~1', unitText: '포', frequencyText: '2' }, '1회 0.5~1포, 1일 2회'],
    [
      '용법 원문에 횟수 표현이 이미 있으면 넣지 않는다',
      { doseText: '1~2정', frequencyText: '3', usageText: '1일 3회 식후' },
      '1일 3회 식후, 1회 1~2정',
    ],
    [
      '용법 원문의 «하루 세 번»도 횟수 표현이다',
      { doseText: '1~2정', frequencyText: '3', usageText: '하루 세 번 식후' },
      '하루 세 번 식후, 1회 1~2정',
    ],
    [
      '용법 원문의 TID도 횟수 표현이다',
      { doseText: '1~2정', frequencyText: '3', usageText: 'TID pc' },
      'TID pc, 1회 1~2정',
    ],
  ])('%s', (_label, fields, freeText) => {
    const med = rowToMedication(row(fields), 'text', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe(freeText)
  })

  it('frequency 값은 그대로 둔다', () => {
    const med = rowToMedication(row({ doseText: '1~2정', frequencyText: '3' }), 'text', '')
    expect(med.frequency).toBe(3)
    expect(med.slots).toEqual([])
  })

  it('용법이 자유 용법이면(범위 때문만이 아니면) 횟수 조각을 넣지 않는다', () => {
    const med = rowToMedication(
      row({ doseText: '1~2정', frequencyText: '3', usageText: '필요시' }),
      'text',
      '',
    )
    expect(med.freeText).toBe('필요시, 1회 1~2정')
  })

  it('범위가 아닌 정규 행은 freeText가 없다', () => {
    const med = rowToMedication(row({ doseText: '1정', frequencyText: '3' }), 'text', '')
    expect(med.freeText).toBeUndefined()
  })
})

describe('rowToMedication 부호·접두 수식어(M4)', () => {
  it.each([
    ['«-5일»', '-5일'],
    ['«−5일»(U+2212)', '−5일'],
    ['«매월 1일»', '매월 1일'],
    ['«약 5일»', '약 5일'],
  ])('일수 %s는 비운다', (_label, daysText) => {
    expect(rowToMedication(row({ daysText }), 'pdf', '').days).toBeUndefined()
  })

  it.each([
    ['«최대 2정»', '최대 2정'],
    ['«−1정»(U+2212)', '−1정'],
    ['«-1정»', '-1정'],
    ['«—1정»(em dash)', '—1정'],
  ])('용량 %s는 비우고 그것만으로 자유 용법이 되지 않는다', (_label, doseText) => {
    const med = rowToMedication(row({ doseText }), 'pdf', '')
    expect(med.dose).toBeUndefined()
    expect(med.irregular).toBe(false)
  })

  it('« 1 정»처럼 앞 공백 뒤 숫자로 시작하면 용량이다', () => {
    expect(rowToMedication(row({ doseText: ' 1 정' }), 'pdf', '').dose).toBe(1)
  })

  it('U+2212 범위 «1−2정»은 범위로 읽는다', () => {
    const med = rowToMedication(row({ doseText: '1−2정' }), 'pdf', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe('1회 1~2정')
  })
})

describe('rowToMedication 매일 1회 표현(R2-H1)', () => {
  it('용법 «1일에 1회 아침 식후»는 정규이고 칸을 유지한다', () => {
    const med = rowToMedication(
      row({ doseText: '1정', frequencyText: '1', usageText: '1일에 1회 아침 식후' }),
      'text',
      '',
    )
    expect(med.irregular).toBe(false)
    expect(med.slots).toEqual([{ slot: 'morning', mealCode: 'AFTER_MEAL' }])
    expect(med.freeText).toBeUndefined()
  })

  it.each(['1일에 한 번', '1일에 1회', 'Q1D', 'q1d'])(
    '횟수 «%s»는 하루 1회 정규 횟수다',
    (frequencyText) => {
      const med = rowToMedication(
        row({ doseText: '1정', frequencyText, usageText: '아침 식후' }),
        'text',
        '',
      )
      expect(med.frequency).toBe(1)
      expect(med.irregular).toBe(false)
      expect(med.slots).toEqual([{ slot: 'morning', mealCode: 'AFTER_MEAL' }])
    },
  )

  it.each(['2일에 한 번', 'Q2D'])('횟수 «%s»는 자유 용법이다', (frequencyText) => {
    const med = rowToMedication(
      row({ doseText: '1정', frequencyText, usageText: '아침 식후' }),
      'text',
      '',
    )
    expect(med.irregular).toBe(true)
    expect(med.frequency).toBeUndefined()
    expect(med.freeText).toBe(`아침 식후, ${frequencyText}`)
  })
})

describe('rowToMedication 빈칸 표시·무효 숫자 횟수(R2-M1)', () => {
  it.each([
    ['«-»', '-'],
    ['«—»', '—'],
    ['«/»', '/'],
    ['«·»', '·'],
    ['«x»', 'x'],
    ['«X»', 'X'],
    ['« - »', ' - '],
    ['«0»', '0'],
    ['«0회»', '0회'],
    ['«1일 0회»', '1일 0회'],
    ['«1일 너무 큰 수회»', '1일 99999999999999999999회'],
    ['너무 큰 수', '99999999999999999999'],
    ['Infinity가 되는 수', '9'.repeat(400)],
  ])('%s는 횟수만 비우고 행은 그대로다', (_label, frequencyText) => {
    const med = rowToMedication(
      row({ doseText: '1정', frequencyText, usageText: '아침 식후' }),
      'text',
      '',
    )
    expect(med.frequency).toBeUndefined()
    expect(med.irregular).toBe(false)
    expect(med.slots).toEqual([{ slot: 'morning', mealCode: 'AFTER_MEAL' }])
    expect(med.slotsDefaulted).toBe(false)
    expect(med.freeText).toBeUndefined()
  })

  it('범위 용량 행에서도 빈칸 표시는 freeText에 넣지 않는다', () => {
    const med = rowToMedication(
      row({ doseText: '1~2정', frequencyText: '-', usageText: '식후' }),
      'text',
      '',
    )
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe('식후, 1회 1~2정')
  })

  it.each(['하루 세 번', '3회/일'])('낱말 «%s»는 여전히 자유 용법이다', (frequencyText) => {
    const med = rowToMedication(
      row({ doseText: '1정', frequencyText, usageText: '아침 식후' }),
      'text',
      '',
    )
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe(`아침 식후, ${frequencyText}`)
  })
})

describe('rowToMedication 용법 원문의 횟수 표현 판정(R2-M2)', () => {
  it.each([
    [
      '«1회»(1회 투약량)는 횟수 표현이 아니다',
      { doseText: '1~2정', frequencyText: '3', usageText: '1회 1~2정 식후' },
      '1회 1~2정 식후, 1일 3회',
    ],
    [
      '괄호 속 «1회 최대 2정»도 횟수 표현이 아니다',
      { doseText: '1~2정', frequencyText: '2', usageText: '식후(1회 최대 2정)' },
      '식후(1회 최대 2정), 1회 1~2정, 1일 2회',
    ],
    [
      '«1일에 1회»도 횟수 표현이라 «1일 n회»를 붙이지 않는다',
      { doseText: '1~2정', frequencyText: '1', usageText: '1일에 1회 식후' },
      '1일에 1회 식후, 1회 1~2정',
    ],
    [
      '«하루» 낱말만으로는 횟수 표현이 아니다',
      { doseText: '1~2정', frequencyText: '3', usageText: '하루 물 충분히' },
      '하루 물 충분히, 1회 1~2정, 1일 3회',
    ],
    [
      '«2회 1정»처럼 뒤에 용량이 오면 횟수 표현으로 보지 않는다',
      { doseText: '1~2정', frequencyText: '3', usageText: '식후 2회 1정' },
      '식후 2회 1정, 1회 1~2정, 1일 3회',
    ],
    [
      '«1일 3회»는 횟수 표현이다',
      { doseText: '1~2정', frequencyText: '3', usageText: '1일 3회 식후' },
      '1일 3회 식후, 1회 1~2정',
    ],
    [
      '«3회»는 횟수 표현이다',
      { doseText: '1~2정', frequencyText: '3', usageText: '식후 3회' },
      '식후 3회, 1회 1~2정',
    ],
    [
      '«12회»처럼 두 자리 수도 횟수 표현이다',
      { doseText: '1~2정', frequencyText: '3', usageText: '식후 12회' },
      '식후 12회, 1회 1~2정',
    ],
  ])('%s', (_label, fields, freeText) => {
    const med = rowToMedication(row(fields), 'text', '')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBe(freeText)
  })
})
