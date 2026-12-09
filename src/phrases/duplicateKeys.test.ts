import { describe, expect, it } from 'vitest'
import { findDuplicateKeys } from './duplicateKeys'

describe('findDuplicateKeys', () => {
  it('같은 객체 안의 중복 키 1개를 경로와 함께 1건으로 보고한다', () => {
    const text = '{"fixed": {"menu": {"help": "a", "review": "b", "help": "c"}}}'
    expect(findDuplicateKeys(text)).toEqual([{ path: 'fixed.menu.help', key: 'help' }])
  })

  it('최상위 객체의 중복 키는 키 이름이 곧 경로다', () => {
    expect(findDuplicateKeys('{"a": 1, "a": 2}')).toEqual([{ path: 'a', key: 'a' }])
  })

  it('같은 키가 세 번 나오면 두 번째와 세 번째를 각각 보고한다', () => {
    expect(findDuplicateKeys('{"a": 1, "a": 2, "a": 3}')).toHaveLength(2)
  })

  it('다른 객체에 있는 같은 이름의 키는 중복이 아니다', () => {
    const text = '{"a": {"x": 1}, "b": {"x": 2}, "x": 3}'
    expect(findDuplicateKeys(text)).toEqual([])
  })

  it('배열 안 객체의 중복 키를 인덱스가 든 경로로 보고한다', () => {
    const text = '{"items": [{"k": 1}, {"k": 2, "k": 3}]}'
    expect(findDuplicateKeys(text)).toEqual([{ path: 'items.1.k', key: 'k' }])
  })

  it('배열의 서로 다른 객체가 같은 키를 가져도 중복이 아니다', () => {
    expect(findDuplicateKeys('[{"k": 1}, {"k": 2}]')).toEqual([])
  })

  it('중첩 객체를 빠져나온 뒤 부모 객체의 키 집합으로 돌아간다', () => {
    const text = '{"a": {"b": {"c": 1}, "d": 2}, "e": 3, "a": 4}'
    expect(findDuplicateKeys(text)).toEqual([{ path: 'a', key: 'a' }])
  })

  it('문자열 값 안의 "key": 형태는 키로 보지 않는다', () => {
    const text = '{"a": "\\"a\\": 1", "b": "{\\"b\\": 2}"}'
    expect(findDuplicateKeys(text)).toEqual([])
  })

  it('이스케이프된 따옴표가 든 키를 정확히 읽는다', () => {
    const text = '{"x\\"y": 1, "x": 2, "x\\"y": 3}'
    expect(findDuplicateKeys(text)).toEqual([{ path: 'x"y', key: 'x"y' }])
  })

  it('이스케이프 표기가 달라도 같은 키면 중복이다', () => {
    expect(findDuplicateKeys('{"A": 1, "\\u0041": 2}')).toEqual([{ path: 'A', key: 'A' }])
  })

  it('숫자·불리언·null 값과 빈 객체·빈 배열을 처리한다', () => {
    const text = '{"n": -1.5e+3, "t": true, "f": false, "z": null, "o": {}, "l": []}'
    expect(findDuplicateKeys(text)).toEqual([])
  })

  it('최상위가 객체가 아니어도 동작한다', () => {
    expect(findDuplicateKeys('"text"')).toEqual([])
    expect(findDuplicateKeys(' 42 ')).toEqual([])
  })

  it.each([
    ['빈 텍스트', ''],
    ['닫히지 않은 객체', '{"a": 1'],
    ['끝에 남은 쉼표', '{"a": 1,}'],
    ['따옴표 없는 키', '{a: 1}'],
    ['닫히지 않은 문자열', '{"a": "x}'],
    ['잘못된 리터럴', '{"a": tru}'],
    ['뒤에 남은 문자', '{"a": 1} x'],
    ['콜론 없음', '{"a" 1}'],
    ['닫히지 않은 배열', '[1, 2'],
    ['잘못된 숫자', '{"a": -}'],
    ['잘못된 이스케이프', '{"a": "\\q"}'],
    ['문자열 안 제어 문자', '{"a": "x\ny"}'],
  ])('깨진 JSON(%s)이면 예외를 던진다', (_label, text) => {
    expect(() => findDuplicateKeys(text)).toThrow()
  })
})
