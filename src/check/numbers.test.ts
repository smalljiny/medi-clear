import { describe, expect, it } from 'vitest'
import {
  byCategory,
  extractForeignValues,
  extractKo,
  extractKoClauses,
  extractKoWithUnits,
  extractValues,
  type KoItem,
  NUMBER_CATEGORIES,
  normalizeDigits,
  parseHanNumeral,
  sameByCategory,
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
    // G15: «N시»는 HH:00 시각 값 하나로 센다
    ['시각 시', '9시에', [item('time', '09:00')]],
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

describe('extractKo — 시각 표기 통일(G15)', () => {
  it.each([
    ['«N시 M분»은 HH:MM 한 항목', '아침 9시 30분에 드세요', [item('time', '09:30')]],
    ['붙여 쓴 «N시M분»', '9시30분', [item('time', '09:30')]],
    ['한 자리 분은 두 자리로', '7시 5분', [item('time', '07:05')]],
    ['«N시»는 HH:00', '9시', [item('time', '09:00')]],
    ['두 자리 시', '21시', [item('time', '21:00')]],
    ['«HH:MM»은 그대로', '아침 9:30에 드세요', [item('time', '09:30')]],
    ['«N시간»은 기간 그대로', '3시간마다', [item('duration', '3')]],
    ['«M분» 단독은 지금처럼 분 값', '30분 동안', [item('time', '30')]],
    [
      '시각과 기간이 함께 있으면 따로 센다',
      '9시에 먹고 3시간 뒤',
      [item('time', '09:00'), item('duration', '3')],
    ],
  ])('%s: «%s»', (_label, text, expected) => {
    expect(extractKo(text)).toEqual({ items: expected, unparsable: [] })
  })

  it('«9:30»과 «9시 30분»은 같은 항목·값이다', () => {
    expect(extractKo('9:30').items).toEqual(extractKo('9시 30분').items)
  })

  it('«9시 30분»과 «9시»는 다른 값이다', () => {
    expect(extractKo('9시 30분').items).not.toEqual(extractKo('9시').items)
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
    expect(extractKo('2시간 뒤 2시').items).toEqual([item('duration', '2'), item('time', '02:00')])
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

describe('extractKoClauses — 여러 구절', () => {
  it('구절마다 뽑은 항목·정규화 불가 숫자를 구절 순서대로 잇는다', () => {
    expect(extractKoClauses(['7일 후 Ⅳ', '하루 3회'])).toEqual({
      items: [...extractKo('7일 후 Ⅳ').items, ...extractKo('하루 3회').items],
      unparsable: [...extractKo('7일 후 Ⅳ').unparsable, ...extractKo('하루 3회').unparsable],
    })
    expect(extractKoClauses(['7일 후 Ⅳ', '하루 3회']).unparsable).toHaveLength(1)
  })

  it('구절 경계를 넘어 숫자와 단위를 잇지 않는다', () => {
    // «3»과 «일 동안»을 이어 붙이면 «3일»처럼 읽힐 수 있으므로 구절마다 따로 뽑는다
    expect(extractKoClauses(['열 3', '일 동안'])).toEqual(extractKo('열 3'))
  })

  it('빈 목록이면 숫자가 없다', () => {
    expect(extractKoClauses([])).toEqual({ items: [], unparsable: [] })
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

describe('sameByCategory — 항목별 다중집합 + 등장 순서(G17)', () => {
  const ko = (text: string) => extractKo(text).items

  it.each([
    ['같은 값·순서', '아침 1정 저녁 2정', '아침에 1정 저녁에 2정'],
    ['기준 쪽 «기타»는 값만 같아도 인정', '열 38 넘으면', '열이 38도 넘으면'],
    ['기준 쪽 «기타» 여러 개를 순서대로 맞춘다', '열 38 39', '열이 38도 39도'],
    ['«9:30»과 «9시 30분»', '9:30', '9시 30분'],
    ['둘 다 비어 있음', '샤워 금지', '샤워하지 마세요'],
  ])('같다: %s', (_label, base, target) => {
    expect(sameByCategory(ko(base), ko(target))).toBe(true)
  })

  it.each([
    ['같은 항목 값 하나가 빠짐', '아침 1정 저녁 1정', '아침 1정'],
    ['같은 항목 값이 하나 더 생김', '아침 1정', '아침 1정 저녁 1정'],
    ['같은 항목 값의 순서가 바뀜', '아침 1정 저녁 2정', '아침 2정 저녁 1정'],
    ['단위 환산(A-09)', '2주', '14일'],
    ['기준 쪽 «기타» 값의 순서가 바뀜', '열 38 39', '열이 39도 38도'],
    ['기준 쪽 «기타» 값과 같은 값이 없음', '열 38 넘으면', '열이 39도 넘으면'],
    ['대상 쪽 «기타»는 값만으로 인정하지 않는다', '38도', '38 넘으면'],
  ])('다르다: %s', (_label, base, target) => {
    expect(sameByCategory(ko(base), ko(target))).toBe(false)
  })
})

describe('extractKoWithUnits — 숫자 뒤 단위', () => {
  it('extractKo와 같은 항목·값에 맞춘 단위 문자열을 더한다', () => {
    expect(extractKoWithUnits('1회 0.5정 하루 3번 7일분 2주 3시간 2mg').items).toEqual([
      { category: 'count', value: '1', unit: '회' },
      { category: 'dose', value: '0.5', unit: '정' },
      { category: 'count', value: '3', unit: '번' },
      { category: 'duration', value: '7', unit: '일' },
      { category: 'duration', value: '2', unit: '주' },
      { category: 'duration', value: '3', unit: '시간' },
      { category: 'dose', value: '2', unit: 'mg' },
    ])
  })

  it('단위 없는 숫자·날짜·시각에는 단위가 없다', () => {
    expect(extractKoWithUnits('38 3월 5일 9시').items).toEqual([
      { category: 'other', value: '38' },
      { category: 'date', value: '3-5' },
      { category: 'time', value: '09:00' },
    ])
  })

  it('범위 앞 숫자는 뒤 숫자의 항목과 단위를 따른다', () => {
    expect(extractKoWithUnits('1~2일').items).toEqual([
      { category: 'duration', value: '1', unit: '일' },
      { category: 'duration', value: '2', unit: '일' },
    ])
  })

  it('정규화 불가 숫자는 extractKo와 같이 unparsable에 둔다', () => {
    expect(extractKoWithUnits('Ⅲ회').unparsable).toEqual(['Ⅲ'])
  })
})

describe('extractForeignValues — 언어별 숫자 읽기(G18)', () => {
  it.each([
    ['vi 쉼표 소수', 'vi', 'Sốt trên 38,5 độ', ['38.5']],
    ['vi 쉼표 뒤 두 자리도 소수', 'vi', 'Nhiệt độ 37,25', ['37.25']],
    ['vi 점 천 단위', 'vi', 'Uống 1.000 ml nước', ['1000']],
    ['vi 점 천 단위 두 번', 'vi', '1.000.000 đồng', ['1000000']],
    ['vi 점 소수(한 자리)는 그대로', 'vi', 'Sốt 38.5 độ', ['38.5']],
    ['vi 쉼표 천 단위(세 자리)는 지금 규칙', 'vi', '1,000 mg', ['1000']],
    ['vi 0으로 시작하면 소수', 'vi', '0.125 mg', ['0.125']],
    ['vi 0으로 시작하면 소수(끝 0)', 'vi', '0.500 mg', ['0.5']],
    ['vi 네 자리 정수부 뒤 점은 소수', 'vi', '1234.567', ['1234.567']],
    ['vi 쉼표 뒤 공백은 구분자', 'vi', 'Ngày 3, 2 viên', ['3', '2']],
    ['en 쉼표는 지금 규칙(38,5 → 38·5)', 'en', 'above 38,5', ['38', '5']],
    ['en 점 세 자리는 소수', 'en', '1.000 mg', ['1']],
  ] as const)('%s', (_name, lang, text, values) => {
    expect(extractForeignValues(text, lang)).toEqual({ values, optional: [], unparsable: [] })
  })

  it('zh 수량 단위가 붙은 한자 一은 선택 값이다', () => {
    expect(extractForeignValues('一天三次', 'zh')).toEqual({
      values: ['3'],
      optional: ['1'],
      unparsable: [],
    })
  })

  it.each([
    ['一天', '一天三次', ['3']],
    ['一日', '一日两次', ['2']],
    ['一周', '一周后复诊', []],
    ['一个月', '一个月后复查', []],
    // 경계: 서수 第 뒤의 一, 每 뒤의 一天
    ['第一次(서수 뒤 次)', '第一次', []],
    ['每一天(每 뒤 一天)', '每一天', []],
  ] as const)('zh 기간 단위·서수 %s의 一은 선택 값이다', (_name, text, values) => {
    expect(extractForeignValues(text, 'zh')).toEqual({ values, optional: ['1'], unparsable: [] })
  })

  it.each([
    ['一次', '每天一次', ['1']],
    ['一片', '每次一片', ['1']],
    ['两周一次', '两周一次', ['2', '1']],
    ['一小时', '一小时后', ['1']],
    ['一个(개월이 아님)', '一个疗程', ['1']],
    // 경계: 个 뒤 月이 아님, 月 단독은 기간 단위 목록 밖
    ['一个星期', '一个星期', ['1']],
    ['一月', '一月', ['1']],
  ] as const)('zh %s처럼 다른 단위가 붙은 一은 필수 값 1이다', (_name, text, values) => {
    expect(extractForeignValues(text, 'zh')).toEqual({ values, optional: [], unparsable: [] })
  })

  it('zh 서수 第一도 선택 값이다', () => {
    expect(extractForeignValues('第一，每天2片', 'zh')).toEqual({
      values: ['2'],
      optional: ['1'],
      unparsable: [],
    })
  })

  it('zh 아라비아 숫자 1은 선택 값이 아니다', () => {
    expect(extractForeignValues('每天1次，每次2片', 'zh')).toEqual({
      values: ['1', '2'],
      optional: [],
      unparsable: [],
    })
  })

  it('zh 一起·一下처럼 단위 없는 一은 값도 선택 값도 아니다', () => {
    expect(extractForeignValues('请一起服用', 'zh')).toEqual({
      values: [],
      optional: [],
      unparsable: [],
    })
  })

  it('zh가 아닌 언어의 한자 一은 지금처럼 필수 값이다', () => {
    expect(extractForeignValues('一天三次', 'en')).toEqual({
      values: ['1', '3'],
      optional: [],
      unparsable: [],
    })
  })

  it('zh 十一처럼 一로 끝나는 다른 숫자는 필수 값이다', () => {
    expect(extractForeignValues('十一天', 'zh').values).toEqual(['11'])
  })

  it('정규화 불가 숫자는 unparsable에 둔다', () => {
    expect(extractForeignValues('一百毫克', 'zh').unparsable).toEqual(['一百'])
  })
})

describe('PR 리뷰 HIGH 4: 정수부 없는 소수·vi «0,125»', () => {
  it.each([
    ['.5정 복용', [{ category: 'dose', value: '0.5' }]],
    [
      '1회 .5정',
      [
        { category: 'count', value: '1' },
        { category: 'dose', value: '0.5' },
      ],
    ],
    // 다른 글자 뒤의 «.»는 구두점이다(«3회.5일분»의 5)
    [
      '3회.5일분',
      [
        { category: 'count', value: '3' },
        { category: 'duration', value: '5' },
      ],
    ],
  ])('extractKo(«%s»)', (text, items) => {
    expect(extractKo(text).items).toEqual(items)
  })

  it('extractKoWithUnits도 «.5»를 0.5로 읽는다', () => {
    expect(extractKoWithUnits('.5정').items).toEqual([
      { category: 'dose', value: '0.5', unit: '정' },
    ])
  })

  it.each([
    ['Take .5 tablet', 'en', ['0.5']],
    ['.5 tablet', undefined, ['0.5']],
    ['Uống 0,125mg', 'vi', ['0.125']],
    ['Uống 0,5 viên', 'vi', ['0.5']],
    ['Uống 1,5 viên', 'vi', ['1.5']],
    ['1.000 ml', 'vi', ['1000']],
    ['1,000 ml', 'en', ['1000']],
    // 0으로 시작하는 쉼표 묶음은 천 단위 쉼표가 아니다
    ['0,125', 'en', ['0', '125']],
  ] as const)('extractForeignValues(«%s», %s)', (text, lang, values) => {
    expect(extractForeignValues(text, lang).values).toEqual(values)
  })
})

describe('PR 리뷰 MEDIUM 7: sameByCategory는 확정 항목의 짝을 먼저 예약한다', () => {
  const ko = (text: string) => extractKo(text).items

  it('«기타»가 확정 항목의 짝을 가져가지 않는다(«3, 3정» ↔ «3정 3회»는 같다)', () => {
    expect(sameByCategory(ko('3, 3정'), ko('3정 3회'))).toBe(true)
  })

  // 항목별 순서 비교는 그대로다: 바꾼 «기타» 값도 제자리에서 순서를 따진다
  it('«하루 3, 1회 3정» ↔ «1회 3정 하루 3회»는 횟수 순서가 달라 다르다(알려진 거짓 빨강)', () => {
    expect(sameByCategory(ko('하루 3, 1회 3정'), ko('1회 3정 하루 3회'))).toBe(false)
  })

  it('«1정, 2» ↔ «2정 1정»은 용량 순서가 바뀌어 다르다', () => {
    expect(sameByCategory(ko('1정, 2'), ko('2정 1정'))).toBe(false)
  })

  it('예약 뒤 남은 같은 값이 없으면 다르다', () => {
    expect(sameByCategory(ko('하루 3, 1회 3정'), ko('1회 3정 하루 4회'))).toBe(false)
  })
})

describe('PR 리뷰 MEDIUM 8: 숫자 뒤 공백 너머 낱말의 첫 글자는 단위가 아니다', () => {
  it.each([
    ['3 주의하세요', 'other'],
    ['3 group', 'other'],
    ['3 grams', 'other'],
    ['3 mgs', 'other'],
    ['3 주 동안', 'duration'],
    ['3주간', 'duration'],
    ['3 주간', 'duration'],
    ['3주의', 'duration'],
    ['3 g', 'dose'],
    ['3g', 'dose'],
    ['3 mg', 'dose'],
    ['3mg씩', 'dose'],
    ['3 정씩', 'dose'],
    ['3 일분', 'duration'],
    ['3 회', 'count'],
    ['3 번째', 'count'],
    ['38 도씨', 'temperature'],
    ['3 일이 지나면', 'duration'],
    ['3 시간', 'duration'],
    ['3 캡슐', 'dose'],
  ] as const)('«%s»의 3은 %s', (text, category) => {
    expect(extractKo(text).items[0]?.category).toBe(category)
  })
})

describe('PR 2차 리뷰 LOW 5·§3: 괄호·범위·구분자 뒤 정수부 없는 소수, vi 혼합 표기', () => {
  it.each([
    ['(.5정)', [{ category: 'dose', value: '0.5' }]],
    [
      '0.25~.5정',
      [
        { category: 'dose', value: '0.25' },
        { category: 'dose', value: '0.5' },
      ],
    ],
    [
      '1정/.5정',
      [
        { category: 'dose', value: '1' },
        { category: 'dose', value: '0.5' },
      ],
    ],
    [
      '1정,.5정',
      [
        { category: 'dose', value: '1' },
        { category: 'dose', value: '0.5' },
      ],
    ],
    // 한글·영문 뒤의 «.»는 구두점이다
    [
      '3회.5일분',
      [
        { category: 'count', value: '3' },
        { category: 'duration', value: '5' },
      ],
    ],
  ] as const)('extractKo(«%s»)', (text, items) => {
    expect(extractKo(text).items).toEqual(items)
  })

  it.each([
    ['Take (.5 tablet)', 'en', ['0.5']],
    ['Take 0.25-.5 tablet', 'en', ['0.25', '0.5']],
    ['Take tab.5', 'en', ['5']],
    ['Uống 1.000,5mg', 'vi', ['1000.5']],
    ['Uống 0,500mg', 'vi', ['0.5']],
  ] as const)('extractForeignValues(«%s», %s)', (text, lang, values) => {
    expect(extractForeignValues(text, lang).values).toEqual(values)
  })
})
