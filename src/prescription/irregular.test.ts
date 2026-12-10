import { describe, expect, it } from 'vitest'
import {
  buildFreeText,
  type DosageInput,
  hasRangeMarker,
  isIrregularDosage,
  isIrregularText,
  isIrregularUsageText,
  isRangeDoseText,
  matchRange,
  type QuantityInput,
} from './irregular'

const tbl = (value: number): QuantityInput => ({ value, unit: 'tablet', code: '{tbl}' })

/** doseAndRate[0].doseRange만 있는 용법 */
const range = (low?: QuantityInput, high?: QuantityInput): DosageInput => ({
  doseAndRate: [{ doseRange: { low, high } }],
})

/** timing.repeat만 있는 용법 */
const every = (frequency?: number, period?: number, periodUnit?: string): DosageInput => ({
  timing: { repeat: { frequency, period, periodUnit } },
})

// spec §3.2 자유 용법 — FHIR 용법(계획 G4)
const dosageRows: ReadonlyArray<readonly [string, DosageInput, boolean]> = [
  // 범위
  ['doseRange → true', range(tbl(1), tbl(2)), true],
  ['doseQuantity만 → false', { doseAndRate: [{ doseQuantity: tbl(1) }] }, false],
  // 주기
  ['periodUnit wk → true', every(2, 1, 'wk'), true],
  ['periodUnit mo → true', every(1, 1, 'mo'), true],
  ['periodUnit h → true', every(1, 8, 'h'), true],
  ['period 2 + d → true', every(1, 2, 'd'), true],
  ['period 1 + d → false', every(3, 1, 'd'), false],
  ['period 없음 + d → false', every(3, undefined, 'd'), false],
  ['periodUnit 없음 → false(G4)', every(3, 2), false],
  // 필요시
  ['asNeededBoolean true → true', { asNeededBoolean: true }, true],
  ['asNeededBoolean false → false', { asNeededBoolean: false }, false],
  ['asNeededCodeableConcept → true', { asNeededCodeableConcept: { text: '통증 시' } }, true],
  ['asNeededCodeableConcept null → false', { asNeededCodeableConcept: null }, false],
  // 원문(dosage.text)의 자유 용법 낱말(H3)
  [
    'asNeeded 없이 원문에만 필요시 → true',
    { text: '통증 시 필요시 1정', ...every(3, 1, 'd') },
    true,
  ],
  ['원문 «격일 1정» → true', { text: '격일 1정' }, true],
  ['원문이 정규 용법이면 → false', { text: '1일 3회 식후', ...every(3, 1, 'd') }, false],
  ['원문 «1~2정»(범위 글자)만으로는 → false', { text: '1~2정' }, false],
  [
    '원문 «1일에 1회 식후»(매일 1회) → false(R2-H1)',
    { text: '1일에 1회 식후', ...every(1, 1, 'd') },
    false,
  ],
  ['원문 «2일에 1회 식후» → true', { text: '2일에 1회 식후' }, true],
  // 그 밖
  ['빈 용법 → false', {}, false],
  [
    '두 번째 doseAndRate의 doseRange는 보지 않는다(G5)',
    { doseAndRate: [{ doseQuantity: tbl(1) }, { doseRange: { low: tbl(1), high: tbl(2) } }] },
    false,
  ],
]

describe('isIrregularDosage', () => {
  it.each(dosageRows)('%s', (_label, input, expected) => {
    expect(isIrregularDosage(input)).toBe(expected)
  })
})

// spec §3.2 자유 용법 — 한국어 용량 글자의 범위(계획 G12 doseText)
const rangeRows: ReadonlyArray<readonly [string, boolean]> = [
  ['1~2', true],
  ['1-2', true],
  ['1-2정', true],
  ['1회 1 ~ 2정', true],
  ['0.5~1', true],
  ['1∼2', true],
  ['1～2', true],
  ['1–2', true],
  ['1정', false],
  ['2026-12-09', false],
  ['필요시', false],
]

// 양 끝을 숫자로 읽지 못하는 범위(분수). 범위 표시는 있지만 matchRange는 받지 않는다(M3)
const unreadableRanges: readonly string[] = ['1/2~1정', '1⁄2~1정', '½~1정', '1/2-1정', '1~1/2정']

describe('isRangeDoseText', () => {
  it.each(rangeRows)('«%s» → %s', (input, expected) => {
    expect(isRangeDoseText(input)).toBe(expected)
  })

  it.each(unreadableRanges)('양 끝을 읽지 못해도 «%s»는 범위다', (input) => {
    expect(isRangeDoseText(input)).toBe(true)
    expect(matchRange(input)).toBeUndefined()
  })
})

describe('hasRangeMarker', () => {
  const markerRows: ReadonlyArray<readonly [string, boolean]> = [
    ...rangeRows,
    ...unreadableRanges.map((input): readonly [string, boolean] => [input, true]),
    ['-1', false],
    ['1/2정', false],
    ['1-2-3', false],
  ]
  it.each(markerRows)('«%s» → %s', (input, expected) => {
    expect(hasRangeMarker(input)).toBe(expected)
  })
})

describe('matchRange — 판정과 읽기가 같은 매처(M3)', () => {
  it.each(rangeRows)('«%s»: 범위 판정과 매치 여부가 같다', (input, expected) => {
    expect(matchRange(input) !== undefined).toBe(expected)
  })

  it.each([
    ['1~2', { low: 1, high: 2, rest: '' }],
    ['1-2정', { low: 1, high: 2, rest: '정' }],
    ['1회 1 ~ 2 정 ', { low: 1, high: 2, rest: '정 ' }],
    ['0.5～1포', { low: 0.5, high: 1, rest: '포' }],
  ])('«%s»의 양 끝과 뒤 글자', (input, expected) => {
    expect(matchRange(input)).toEqual(expected)
  })
})

// spec §3.2 자유 용법 — 한국어 용법 글자의 주기·필요시 낱말(계획 G12 usageText)
const usageRows: ReadonlyArray<readonly [string, boolean]> = [
  // 주기
  ['격일', true],
  ['격일 아침 식후', true],
  ['주 2회', true],
  ['주2회', true],
  ['3일마다', true],
  ['3 일 마다 1회', true],
  ['12일마다', true],
  ['1일마다 1회', false],
  // 비-일간 주기(C1)
  ['월 1회', true],
  ['월1회', true],
  ['2주마다', true],
  ['1개월마다', true],
  ['3달마다', true],
  ['8시간마다', true],
  ['2일에 한 번', true],
  ['2일에 1회', true],
  ['Q8H', true],
  ['q1w', true],
  ['Q2D', true],
  ['QOD', true],
  ['qod 아침', true],
  ['QID', false],
  ['QD', false],
  // 매일 1회는 정규 용법(R2-H1, «1일마다»와 같은 기준)
  ['1일에 1회', false],
  ['1일에 한 번', false],
  ['1일에 1회 아침 식후', false],
  ['Q1D', false],
  ['q1d 아침', false],
  ['3일에 한 번', true],
  ['q3d', true],
  ['Q1H', true],
  ['Q1W', true],
  // 필요시
  ['필요시', true],
  ['필요 시', true],
  ['prn', true],
  ['PRN', true],
  ['Prn 복용', true],
  ['prn복용', true],
  ['통증 시', true],
  ['통증시 1정', true],
  ['열날 때', true],
  ['열 날 때', true],
  ['필요시간', false],
  // 정규 용법
  ['1일 3회 식후', false],
  ['아침 저녁 식후 30분', false],
  ['식후 30-60분 이내', false],
  ['1~2', false],
  ['', false],
]

describe('isIrregularUsageText', () => {
  it.each(usageRows)('«%s» → %s', (input, expected) => {
    expect(isIrregularUsageText(input)).toBe(expected)
  })
})

describe('isIrregularText — 범위 또는 낱말', () => {
  it.each([
    ['1~2', true],
    ['필요시', true],
    ['1일 3회 식후', false],
    ['1', false],
  ] as const)('«%s» → %s', (input, expected) => {
    expect(isIrregularText(input)).toBe(expected)
  })
})

const ORIGINAL = '  통증 시  1정씩\n하루 최대 3회 '

const builtRows: ReadonlyArray<readonly [string, DosageInput, string]> = [
  // 원문 있음 → 원문 그대로
  [
    '원문을 공백 포함 그대로 돌려준다',
    { ...range(tbl(1), tbl(2)), ...every(2, 1, 'wk'), text: ORIGINAL },
    ORIGINAL,
  ],
  [
    '필요시만 있어도 원문이 있으면 원문',
    { text: '필요시 복용', asNeededBoolean: true },
    '필요시 복용',
  ],
  // 원문 없음 → 자동 문장
  ['doseRange 1~2 {tbl} → 1회 1~2정', range(tbl(1), tbl(2)), '1회 1~2정'],
  [
    'unit만 있는 정 → 언어 파일 이름 정',
    range({ value: 1, unit: '정' }, { value: 2 }),
    '1회 1~2정',
  ],
  ['code {cap}만 있음 → 캡슐', range({ value: 1, code: '{cap}' }, { value: 2 }), '1회 1~2캡슐'],
  [
    '단위 매핑 실패 → 입력 단위 글자',
    range({ value: 1, unit: '방울', code: '{drop}' }, { value: 3 }),
    '1회 1~3방울',
  ],
  ['소수 용량', range({ value: 0.5, unit: 'mg' }, { value: 1.5 }), '1회 0.5~1.5mg'],
  ['period 1 wk frequency 2 → 1주마다 2회', every(2, 1, 'wk'), '1주마다 2회'],
  ['period 1 d frequency 3 → 1일 3회(G7 사용자 결정)', every(3, 1, 'd'), '1일 3회'],
  [
    '범위 + 매일 → 1회 1~2정, 1일 3회',
    { ...range(tbl(1), tbl(2)), ...every(3, 1, 'd') },
    '1회 1~2정, 1일 3회',
  ],
  ['period 2 d frequency 1 → 2일마다 1회', every(1, 2, 'd'), '2일마다 1회'],
  ['period 1 mo frequency 1 → 1개월마다 1회', every(1, 1, 'mo'), '1개월마다 1회'],
  [
    '범위와 주기가 모두 있으면 두 문장을 쉼표로 잇는다',
    { ...range(tbl(1), tbl(2)), ...every(2, 1, 'wk') },
    '1회 1~2정, 1주마다 2회',
  ],
  ['공백뿐인 원문은 없는 것으로 본다', { ...every(1, 2, 'd'), text: '   ' }, '2일마다 1회'],
  [
    'high에만 단위가 있으면 high 단위를 쓴다(H3)',
    range({ value: 1 }, { value: 2, code: '{tbl}' }),
    '1회 1~2정',
  ],
  [
    '양 끝 단위가 같은 의미면 만든다(code·unit 표기 차이)',
    range({ value: 1, code: '{tbl}' }, { value: 2, unit: '정' }),
    '1회 1~2정',
  ],
  [
    '양 끝 code가 같으면 unit 표기가 달라도 만든다(R4-M1)',
    range({ value: 1, code: 'mg', unit: '밀리그램' }, { value: 2, code: 'mg', unit: 'mg' }),
    '1회 1~2밀리그램',
  ],
  [
    '양 끝 unit이 같으면 만든다',
    range({ value: 1, unit: 'mg' }, { value: 2, unit: ' mg ' }),
    '1회 1~2mg',
  ],
  [
    '주기 문장을 못 만들어도 범위 문장은 만든다',
    { ...range(tbl(1), tbl(2)), ...every(1, 8, 'h') },
    '1회 1~2정',
  ],
]

describe('buildFreeText — 출처 선택과 자동 문장', () => {
  it.each(builtRows)('%s', (_label, input, expected) => {
    expect(buildFreeText(input)).toBe(expected)
  })
})

const emptyRows: ReadonlyArray<readonly [string, DosageInput]> = [
  ['high 없음', range(tbl(1))],
  ['low 없음', range(undefined, tbl(2))],
  ['low 값 없음', range({ unit: '정' }, { value: 2 })],
  ['단위 글자 없음(매핑 안 되는 code만)', range({ value: 1, code: 'mg' }, { value: 2 })],
  ['단위 정보 전혀 없음', range({ value: 1 }, { value: 2 })],
  ['low > high(역순)', range(tbl(3), tbl(1))],
  ['양 끝 단위가 다름(mg~g, H3)', range({ value: 1, unit: 'mg' }, { value: 2, unit: 'g' })],
  [
    '양 끝 code가 다름(정~캡슐, H3)',
    range({ value: 1, code: '{tbl}' }, { value: 2, code: '{cap}' }),
  ],
  [
    '양 끝 unit이 같아도 code가 다르면 만들지 않는다(R4-M1)',
    range({ value: 1, code: 'mg', unit: '단위' }, { value: 2, code: 'g', unit: '단위' }),
  ],
  ['low 0', range(tbl(0), tbl(2))],
  ['periodUnit h', every(1, 8, 'h')],
  ['period 없음', every(1, undefined, 'wk')],
  ['frequency 없음', every(undefined, 1, 'wk')],
  ['period 음수', every(1, -1, 'd')],
  ['frequency 0', every(0, 2, 'd')],
  ['필요시만(asNeededBoolean)', { asNeededBoolean: true }],
  ['필요시만(asNeededCodeableConcept)', { asNeededCodeableConcept: { text: '통증 시' } }],
  ['빈 용법', {}],
  ['빈 원문', { text: '' }],
]

describe('buildFreeText — 만들 수 없으면 비움', () => {
  it.each(emptyRows)('%s → undefined', (_label, input) => {
    expect(buildFreeText(input)).toBeUndefined()
  })
})

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

describe('불변성', () => {
  it('깊게 동결한 입력으로 불러도 예외가 없고 입력이 그대로다', () => {
    const make = (): DosageInput => ({
      text: '격일 1~2정',
      ...range(tbl(1), tbl(2)),
      ...every(1, 2, 'd'),
      asNeededBoolean: true,
      asNeededCodeableConcept: { text: '통증 시' },
    })
    const makeWithoutText = (): DosageInput => ({ ...make(), text: undefined })
    const input = deepFreeze(make())
    const withoutText = deepFreeze(makeWithoutText())
    isIrregularDosage(input)
    buildFreeText(input)
    buildFreeText(withoutText)
    expect(input).toEqual(make())
    expect(withoutText).toEqual(makeWithoutText())
  })
})
