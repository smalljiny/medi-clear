import { describe, expect, it } from 'vitest'
import { loadPhrases } from '../phrases'
import { unitCodeFromQuantity, unitCodeFromText } from './units'

// spec §3.2 단위 표 8행(출력은 언어 파일 units 키를 따른다, 계획 S1)
const quantityRows: ReadonlyArray<
  readonly [string, { code?: string; unit?: string }, string | undefined]
> = [
  ['{tbl} → TAB', { code: '{tbl}', unit: 'tablet' }, 'TAB'],
  ['{cap} → CAP', { code: '{cap}', unit: 'capsule' }, 'CAP'],
  ['mL → ML', { code: 'mL', unit: 'mL' }, 'ML'],
  ['mg → 비움', { code: 'mg', unit: 'mg' }, undefined],
  ['g → 비움', { code: 'g', unit: 'g' }, undefined],
  ['{packet} → PACK', { code: '{packet}', unit: 'packet' }, 'PACK'],
  ['{drop} → 비움', { code: '{drop}', unit: 'drop' }, undefined],
  ['알 수 없는 코드 → 비움', { code: '{bottle}', unit: 'bottle' }, undefined],
  ['code 없음 + unit {tbl} → TAB', { unit: '{tbl}' }, 'TAB'],
  ['code 없음 + unit 정 → TAB', { unit: '정' }, 'TAB'],
  ['code 없음 + unit mL → ML', { unit: 'mL' }, 'ML'],
  ['code 없음 + unit 캡슐 → CAP', { unit: '캡슐' }, 'CAP'],
  ['code 없음 + unit mg → 비움', { unit: 'mg' }, undefined],
  ['code·unit 모두 없음 → 비움', {}, undefined],
  ['알 수 없는 code는 unit으로 넘어가지 않는다', { code: 'xyz', unit: '정' }, undefined],
  ['빈 code는 code 없음으로 보고 unit으로 판정', { code: '  ', unit: '정' }, 'TAB'],
]

const textRows: ReadonlyArray<readonly [string, string | undefined]> = [
  ['정', 'TAB'],
  ['알', 'TAB'],
  ['캡슐', 'CAP'],
  ['캅셀', 'CAP'],
  ['mL', 'ML'],
  ['ml', 'ML'],
  ['밀리리터', 'ML'],
  ['mg', undefined],
  ['g', undefined],
  ['포', 'PACK'],
  ['방울', undefined],
  ['병', undefined],
  ['', undefined],
  ['  정 ', 'TAB'],
  ['\t캡슐\n', 'CAP'],
]

describe('unitCodeFromQuantity', () => {
  it.each(quantityRows)('%s', (_label, input, expected) => {
    expect(unitCodeFromQuantity(input)).toBe(expected)
  })
})

describe('unitCodeFromText', () => {
  it.each(textRows)('«%s» → %s', (input, expected) => {
    expect(unitCodeFromText(input)).toBe(expected)
  })
})

describe('출력 코드와 언어 파일', () => {
  it('모든 출력 코드가 ko 언어 파일 units 키에 있다', () => {
    const loaded = loadPhrases()
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    const keys = Object.keys(loaded.data.languages.ko.units)
    const outputs = [
      ...quantityRows.map(([, input]) => unitCodeFromQuantity(input)),
      ...textRows.map(([input]) => unitCodeFromText(input)),
    ].filter((code): code is string => code !== undefined)
    expect(new Set(outputs)).toEqual(new Set(['TAB', 'CAP', 'ML', 'PACK']))
    for (const code of outputs) expect(keys).toContain(code)
  })
})

describe('불변성', () => {
  it('동결한 입력으로 불러도 예외가 없고 입력이 그대로다', () => {
    const input = Object.freeze({ code: '{tbl}', unit: 'tablet' })
    expect(() => unitCodeFromQuantity(input)).not.toThrow()
    expect(input).toEqual({ code: '{tbl}', unit: 'tablet' })
  })
})
