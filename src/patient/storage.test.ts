// 복용 체크 저장(storage) 테스트: 책자 id(해시 SHA-256 앞 8자리), localStorage 기록 읽기·쓰기·토글
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bookletIdOf,
  type DoseRecord,
  doseKey,
  dosesStorageKey,
  loadDoses,
  saveDoses,
  toggleDose,
} from './storage.ts'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('bookletIdOf', () => {
  it('해시 SHA-256의 앞 8자리 16진수를 돌려준다', async () => {
    // SHA-256("abc") = ba7816bf...
    await expect(bookletIdOf('abc')).resolves.toBe('ba7816bf')
  })

  it('같은 해시는 같은 id, 다른 해시는 다른 id다', async () => {
    const first = await bookletIdOf('#payload-1')
    const again = await bookletIdOf('#payload-1')
    const other = await bookletIdOf('#payload-2')
    expect(first).toMatch(/^[0-9a-f]{8}$/)
    expect(again).toBe(first)
    expect(other).not.toBe(first)
  })
})

describe('doseKey·dosesStorageKey', () => {
  it('기록 키는 날짜|약 순번|시점이다', () => {
    expect(doseKey('2026-12-09', 1, 'evening')).toBe('2026-12-09|1|evening')
  })

  it('저장 키는 mediclear.doses.<id>다', () => {
    expect(dosesStorageKey('ba7816bf')).toBe('mediclear.doses.ba7816bf')
  })
})

describe('toggleDose', () => {
  it('없는 키는 true로 더하고 원래 기록을 바꾸지 않는다', () => {
    const before: DoseRecord = {}
    const after = toggleDose(before, '2026-12-09|0|morning')
    expect(after).toEqual({ '2026-12-09|0|morning': true })
    expect(before).toEqual({})
  })

  it('있는 키는 지운다(false로 남기지 않는다)', () => {
    const before: DoseRecord = { '2026-12-09|0|morning': true, '2026-12-10|0|morning': true }
    const after = toggleDose(before, '2026-12-09|0|morning')
    expect(after).toEqual({ '2026-12-10|0|morning': true })
    expect(Object.hasOwn(after, '2026-12-09|0|morning')).toBe(false)
    expect(before).toHaveProperty(['2026-12-09|0|morning'], true)
  })
})

describe('saveDoses·loadDoses', () => {
  it('저장한 기록을 다시 읽는다', () => {
    const record: DoseRecord = { '2026-12-09|0|morning': true, '2026-12-09|1|evening': true }
    expect(saveDoses('ba7816bf', record)).toBe(true)
    expect(JSON.parse(localStorage.getItem('mediclear.doses.ba7816bf') ?? '')).toEqual(record)
    expect(loadDoses('ba7816bf')).toEqual(record)
  })

  it('저장 값에는 기록 키와 true만 있다(책자 문장·약 이름 없음)', () => {
    saveDoses('ba7816bf', toggleDose({}, doseKey('2026-12-09', 0, 'morning')))
    expect(localStorage.getItem('mediclear.doses.ba7816bf')).toBe('{"2026-12-09|0|morning":true}')
  })

  it('기록이 없으면 빈 기록이다', () => {
    expect(loadDoses('00000000')).toEqual({})
  })

  it.each([
    ['깨진 JSON', '{not json'],
    ['배열', '["2026-12-09|0|morning"]'],
    ['문자열', '"x"'],
    ['null', 'null'],
  ])('%s이면 빈 기록으로 시작한다', (_name, raw) => {
    localStorage.setItem('mediclear.doses.ba7816bf', raw)
    expect(loadDoses('ba7816bf')).toEqual({})
  })

  it('값이 true가 아니거나 형식이 틀린 키는 버린다', () => {
    localStorage.setItem(
      'mediclear.doses.ba7816bf',
      JSON.stringify({
        '2026-12-09|0|morning': true,
        '2026-12-09|1|noon': false,
        '2026-12-09|2|evening': 'yes',
        'amlodipine 5mg': true,
        '2026-12-09|0|lunch': true,
      }),
    )
    expect(loadDoses('ba7816bf')).toEqual({ '2026-12-09|0|morning': true })
  })

  it('localStorage 읽기가 예외를 던지면 빈 기록이다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(loadDoses('ba7816bf')).toEqual({})
  })

  it('localStorage 쓰기가 예외를 던지면 false를 돌려주고 던지지 않는다', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(saveDoses('ba7816bf', { '2026-12-09|0|morning': true })).toBe(false)
  })

  it('빈 기록을 저장하면 저장 키를 지운다', () => {
    saveDoses('ba7816bf', { '2026-12-09|0|morning': true })
    expect(saveDoses('ba7816bf', {})).toBe(true)
    expect(localStorage.getItem('mediclear.doses.ba7816bf')).toBeNull()
  })
})
