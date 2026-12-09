import { describe, expect, it } from 'vitest'
import {
  byCategory,
  extractKo,
  extractValues,
  type KoItem,
  NUMBER_CATEGORIES,
  normalizeDigits,
  parseHanNumeral,
  sameMultiset,
} from './numbers'

describe('normalizeDigits', () => {
  it.each([
    ['태국 숫자', '๓', '3'],
    ['태국 숫자 여러 자리', '๑๒', '12'],
    ['전각 숫자', '３', '3'],
    ['전각 숫자 여러 자리', '３８', '38'],
    ['아랍-인도 숫자', '٢٥', '25'],
    ['ASCII 숫자는 그대로', '38', '38'],
    ['소수점 유지', '๓๘.๕', '38.5'],
    ['숫자가 아닌 글자는 그대로', 'ยา ๒ เม็ด', 'ยา 2 เม็ด'],
    ['빈 문자열', '', ''],
  ])('%s: %s → %s', (_label, input, expected) => {
    expect(normalizeDigits(input)).toBe(expected)
  })
})

describe('parseHanNumeral', () => {
  it.each([
    ['一', 1],
    ['三', 3],
    ['九', 9],
    ['十', 10],
    ['十一', 11],
    ['十二', 12],
    ['二十', 20],
    ['二十五', 25],
    ['九十九', 99],
    ['两', 2],
  ])('%s → %i', (input, expected) => {
    expect(parseHanNumeral(input)).toBe(expected)
  })

  it.each([
    ['百이 든 연속', '一百'],
    ['百 단독', '百'],
    ['千이 든 연속', '一千'],
    ['万이 든 연속', '三万'],
    ['로마 숫자', 'Ⅲ'],
    ['0', '零'],
    ['十十', '十十'],
    ['一二', '一二'],
    ['빈 문자열', ''],
    ['한자 숫자가 아닌 글자', '起'],
  ])('%s(%s)는 정규화할 수 없다(null)', (_label, input) => {
    expect(parseHanNumeral(input)).toBeNull()
  })
})

const item = (category: KoItem['category'], value: string): KoItem => ({ category, value })

describe('extractKo — 7개 항목', () => {
  it.each([
    ['용량 mg', '500mg 복용', [item('dose', '500')]],
    ['용량 g', '1g', [item('dose', '1')]],
    ['용량 mL', '10mL 드세요', [item('dose', '10')]],
    ['용량 ml 소문자', '5 ml', [item('dose', '5')]],
    ['용량 정', '2정', [item('dose', '2')]],
    ['용량 알', '1알', [item('dose', '1')]],
    ['용량 캡슐', '1캡슐', [item('dose', '1')]],
    ['용량 포', '1포', [item('dose', '1')]],
    ['용량 방울', '2방울 넣으세요', [item('dose', '2')]],
    ['횟수 회', '하루 3회', [item('count', '3')]],
    ['횟수 번', '하루 3번', [item('count', '3')]],
    ['기간 일', '3일 동안', [item('duration', '3')]],
    ['기간 주', '2주', [item('duration', '2')]],
    ['기간 주간', '2주간', [item('duration', '2')]],
    ['기간 개월', '3개월', [item('duration', '3')]],
    ['기간 시간', '6시간마다', [item('duration', '6')]],
    ['체온 도', '38.5도 이상', [item('temperature', '38.5')]],
    ['체온 °C', '38°C', [item('temperature', '38')]],
    ['체온 ℃', '38.5℃', [item('temperature', '38.5')]],
    ['시각 시', '9시에', [item('time', '9')]],
    ['시각 분', '30분', [item('time', '30')]],
    ['시각 HH:MM', '09:30에 복용', [item('time', '09:30')]],
    ['시각 H:MM은 두 자리로', '9:30', [item('time', '09:30')]],
    ['날짜', '12월 3일 외래', [item('date', '12-3')]],
    ['날짜 붙여 씀', '1월5일', [item('date', '1-5')]],
    ['기타 단위 없음', '열 38 넘으면', [item('other', '38')]],
    ['기타 리터', '2리터', [item('other', '2')]],
    ['기타 «정도»는 용량 단위가 아니다', '열 38 정도면', [item('other', '38')]],
  ])('%s: «%s»', (_label, text, expected) => {
    expect(extractKo(text)).toEqual({ items: expected, unparsable: [] })
  })
})

describe('extractKo — 조합과 정규화', () => {
  it('«1회 2정»은 횟수 1, 용량 2 순서로 센다', () => {
    expect(extractKo('1회 2정').items).toEqual([item('count', '1'), item('dose', '2')])
  })

  it('«하루 3회, 1회 2정, 7일분»을 등장 순서대로 센다', () => {
    expect(extractKo('하루 3회, 1회 2정, 7일분').items).toEqual([
      item('count', '3'),
      item('count', '1'),
      item('dose', '2'),
      item('duration', '7'),
    ])
  })

  it('«3일»은 날짜가 아닌 기간이다', () => {
    expect(extractKo('3일').items).toEqual([item('duration', '3')])
  })

  it('«3월»만 있으면 날짜 조합이 아니므로 기타다', () => {
    expect(extractKo('3월').items).toEqual([item('other', '3')])
  })

  it('긴 단위가 먼저다: «시간» > «시», «개월» > «월»', () => {
    expect(extractKo('2시간 뒤 2시').items).toEqual([item('duration', '2'), item('time', '2')])
    expect(extractKo('1개월').items).toEqual([item('duration', '1')])
  })

  it('태국·전각 숫자를 ASCII 값으로 바꿔 센다', () => {
    expect(extractKo('３정 ๒회').items).toEqual([item('dose', '3'), item('count', '2')])
  })

  it('값은 정규화한 문자열이다(앞 0·소수 끝 0 제거, 천 단위 쉼표 제거)', () => {
    expect(extractKo('05정 38.50도 1,000mg').items).toEqual([
      item('dose', '5'),
      item('temperature', '38.5'),
      item('dose', '1000'),
    ])
  })

  it('범위 «1~2정»의 앞 숫자도 뒤 단위의 항목을 따른다', () => {
    expect(extractKo('1~2정').items).toEqual([item('dose', '1'), item('dose', '2')])
  })

  it('숫자가 없으면 빈 목록이다', () => {
    expect(extractKo('샤워하지 마세요')).toEqual({ items: [], unparsable: [] })
  })

  it('로마 숫자 Ⅲ는 unparsable에 들어가고 값 목록에 들어가지 않는다', () => {
    expect(extractKo('Ⅲ정 복용')).toEqual({ items: [], unparsable: ['Ⅲ'] })
  })

  it('百이 든 한자 숫자는 unparsable에 들어가고 값 목록에 들어가지 않는다', () => {
    expect(extractKo('一百mg, 2정')).toEqual({ items: [item('dose', '2')], unparsable: ['一百'] })
  })
})

describe('extractValues', () => {
  it('외국어 문장의 숫자 값을 단위 없이 등장 순서대로 모은다', () => {
    expect(extractValues('Take 2 tablets 3 times a day for 7 days')).toEqual({
      values: ['2', '3', '7'],
      unparsable: [],
    })
  })

  it('태국 숫자를 정규화한다', () => {
    expect(extractValues('ครั้งละ ๒ เม็ด วันละ ๓ ครั้ง').values).toEqual(['2', '3'])
  })

  it('소수·시각·천 단위 쉼표를 정규화한다', () => {
    expect(extractValues('above 38.50°C at 9:30, 1,000 mg').values).toEqual([
      '38.5',
      '09:30',
      '1000',
    ])
  })

  it.each([
    ['一次', ['1']],
    ['十天', ['10']],
    ['十一粒', ['11']],
    ['二十毫克', ['20']],
    ['九十九度', ['99']],
    ['两片', ['2']],
    ['三小时', ['3']],
    ['五毫升', ['5']],
    ['十二月三号', ['12', '3']],
  ])('수량 단위가 뒤따르는 한자 숫자 %s → %j', (text, expected) => {
    expect(extractValues(text)).toEqual({ values: expected, unparsable: [] })
  })

  it('수량 단위가 뒤따르지 않는 한자(一起·一下)는 값으로 세지 않는다(G10)', () => {
    expect(extractValues('请一起服用，休息一下')).toEqual({ values: [], unparsable: [] })
  })

  it('一点(조금)·十分(매우)은 단위 글자가 뒤따라도 값으로 세지 않는다', () => {
    expect(extractValues('多喝一点水，十分重要')).toEqual({ values: [], unparsable: [] })
  })

  it('中文 문장에서 아라비아 숫자와 한자 숫자를 함께 센다', () => {
    expect(extractValues('每天三次，每次2片，一起服用')).toEqual({
      values: ['3', '2'],
      unparsable: [],
    })
  })

  it('百이 든 한자 숫자는 unparsable에 들어가고 values에 들어가지 않는다', () => {
    expect(extractValues('一百毫克，每天2次')).toEqual({ values: ['2'], unparsable: ['一百'] })
  })

  it('로마 숫자 Ⅲ는 unparsable에 들어가고 values에 들어가지 않는다', () => {
    expect(extractValues('Take Ⅲ tablets, 2 times')).toEqual({
      values: ['2'],
      unparsable: ['Ⅲ'],
    })
  })

  it('숫자가 없으면 빈 목록이다', () => {
    expect(extractValues('Do not shower')).toEqual({ values: [], unparsable: [] })
  })
})

describe('sameMultiset', () => {
  it.each([
    [[], [], true],
    [['1', '2'], ['2', '1'], true],
    [['1', '1', '2'], ['1', '2', '1'], true],
    [['1', '1', '2'], ['1', '2', '2'], false],
    [['1'], ['1', '1'], false],
    [['1', '2'], ['1'], false],
    [['3'], [], false],
  ])('%j vs %j → %s', (a, b, expected) => {
    expect(sameMultiset(a, b)).toBe(expected)
  })

  it('입력 배열을 바꾸지 않는다', () => {
    const a = ['2', '1']
    const b = ['1', '2']
    sameMultiset(a, b)
    expect(a).toEqual(['2', '1'])
    expect(b).toEqual(['1', '2'])
  })
})

describe('byCategory', () => {
  it('7개 항목 모두의 키를 두고 항목별 값을 등장 순서대로 모은다', () => {
    const items = extractKo('1회 2정, 하루 3회').items
    expect(byCategory(items)).toEqual({
      dose: ['2'],
      count: ['1', '3'],
      duration: [],
      temperature: [],
      time: [],
      date: [],
      other: [],
    })
  })

  it('값이 뒤바뀌면 항목별 목록이 달라진다', () => {
    const a = byCategory(extractKo('1회 2정, 하루 3회').items)
    const b = byCategory(extractKo('1회 3정, 하루 2회').items)
    expect(a).not.toEqual(b)
  })

  it('빈 목록이면 모든 항목이 빈 배열이다', () => {
    expect(byCategory([])).toEqual(Object.fromEntries(NUMBER_CATEGORIES.map((c) => [c, []])))
  })
})
