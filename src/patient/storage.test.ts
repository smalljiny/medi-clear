// 복용 체크 저장(storage) 테스트: 책자 id(해시 SHA-256 앞 8자리), localStorage 기록 읽기·쓰기·토글
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addQuestion,
  bookletIdOf,
  type DoseRecord,
  doseKey,
  dosesStorageKey,
  loadDoses,
  loadQuestions,
  QUESTIONS_MAX,
  questionsStorageKey,
  type SavedQuestion,
  saveDoses,
  saveQuestions,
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

describe('질문 저장', () => {
  const item = (index: number): SavedQuestion => ({ text: `Q${index}`, ko: `질문${index}` })
  const many = (count: number): SavedQuestion[] => Array.from({ length: count }, (_, i) => item(i))

  it('저장 키는 mediclear.questions.<id>다', () => {
    expect(questionsStorageKey('ba7816bf')).toBe('mediclear.questions.ba7816bf')
  })

  it('addQuestion은 끝에 더하고 원래 목록을 바꾸지 않는다', () => {
    const list = many(2)
    const next = addQuestion(list, item(9))
    expect(next).toEqual([item(0), item(1), item(9)])
    expect(list).toHaveLength(2)
  })

  it('addQuestion은 20개를 넘으면 가장 오래된 것부터 지운다', () => {
    const next = addQuestion(many(QUESTIONS_MAX), item(99))
    expect(QUESTIONS_MAX).toBe(20)
    expect(next).toHaveLength(20)
    expect(next[0]).toEqual(item(1))
    expect(next[19]).toEqual(item(99))
  })

  it('저장한 목록을 다시 읽는다', () => {
    expect(saveQuestions('id1', many(3))).toBe(true)
    expect(loadQuestions('id1')).toEqual(many(3))
  })

  it.each([
    ['없음', null],
    ['깨진 JSON', '{'],
    ['배열 아님', '{"text":"a","ko":"b"}'],
  ])('저장 값이 %s이면 빈 목록이다', (_label, raw) => {
    if (raw !== null) localStorage.setItem(questionsStorageKey('id1'), raw)
    expect(loadQuestions('id1')).toEqual([])
  })

  it('형식이 틀린 항목은 버리고 남은 것 중 최근 20개만 읽는다', () => {
    const raw = [
      { text: 'ok', ko: '좋음' },
      { text: 1, ko: 'x' },
      null,
      'str',
      { text: 'no-ko' },
      { text: '', ko: '빈 원문' },
      { text: 'extra', ko: '여분', other: 1 },
    ]
    localStorage.setItem(questionsStorageKey('id1'), JSON.stringify(raw))
    expect(loadQuestions('id1')).toEqual([
      { text: 'ok', ko: '좋음' },
      { text: 'extra', ko: '여분' },
    ])

    localStorage.setItem(questionsStorageKey('id2'), JSON.stringify(many(25)))
    const loaded = loadQuestions('id2')
    expect(loaded).toHaveLength(20)
    expect(loaded[0]).toEqual(item(5))
  })

  it('localStorage 읽기가 예외를 던지면 빈 목록이다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(loadQuestions('id1')).toEqual([])
  })

  it('localStorage 쓰기가 예외를 던지면 false를 돌려주고 던지지 않는다', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(saveQuestions('id1', many(1))).toBe(false)
  })
})
