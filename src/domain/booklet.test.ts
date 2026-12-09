import { describe, expect, it } from 'vitest'
import { BookletInputSchema } from './booklet.ts'

const validInput = {
  lang: 'en',
  memo: '퇴원 후 하루 30분 걷기',
  wardPhone: '02-1234-5678',
  dischargeDate: '2026-12-09',
  patientName: 'John Doe',
  nextVisit: { date: '2026-12-23', time: '09:30', deptCode: 'cardiology' },
  allergies: '페니실린',
  procedures: '스텐트 시술',
  checkedCodes: ['walk30'],
  meds: [
    {
      productName: '아스피린',
      dose: 1,
      unitCode: 'tablet',
      frequency: 1,
      slots: [{ slot: 'morning' }],
      days: 30,
      irregular: false,
      confirmed: true,
      manualFields: [],
      source: 'pdf',
    },
  ],
}

function parseWith(patch: Record<string, unknown>) {
  return BookletInputSchema.safeParse({ ...validInput, ...patch })
}

describe('BookletInputSchema', () => {
  it('유효한 입력을 허용한다', () => {
    expect(BookletInputSchema.safeParse(validInput).success).toBe(true)
  })

  it('선택 필드 없이 허용한다', () => {
    const minimal = {
      lang: 'th',
      memo: '',
      wardPhone: '',
      dischargeDate: '2026-12-09',
      checkedCodes: [],
      meds: [],
    }
    expect(BookletInputSchema.safeParse(minimal).success).toBe(true)
  })

  it.each(['lang', 'memo', 'wardPhone', 'dischargeDate', 'checkedCodes', 'meds'])(
    '필수 필드 %s 누락을 거부한다',
    (key) => {
      const { [key as keyof typeof validInput]: _omitted, ...rest } = validInput
      expect(BookletInputSchema.safeParse(rest).success).toBe(false)
    },
  )

  it.each(['ko', 'ja'])('허용 밖 lang %s를 거부한다', (lang) => {
    expect(parseWith({ lang }).success).toBe(false)
  })

  it('범위 밖 숫자를 가진 약 행을 거부한다', () => {
    const [med] = validInput.meds
    expect(parseWith({ meds: [{ ...med, dose: 0 }] }).success).toBe(false)
  })

  describe('dischargeDate', () => {
    it.each(['2026-12-09', '2028-02-29', '2026-01-31', '0050-01-01'])(
      '%s를 허용한다',
      (dischargeDate) => {
        expect(parseWith({ dischargeDate }).success).toBe(true)
      },
    )

    it.each([
      '2026-13-01',
      '2026-02-30',
      '2027-02-29',
      '2026-04-31',
      '2026-00-10',
      '2026-12-00',
      '20261209',
      '2026-1-09',
      '2026-12-09T00:00',
      '',
    ])('%s를 거부한다', (dischargeDate) => {
      expect(parseWith({ dischargeDate }).success).toBe(false)
    })
  })

  describe('nextVisit', () => {
    it('date만 있는 다음 진료를 허용한다', () => {
      expect(parseWith({ nextVisit: { date: '2027-01-05' } }).success).toBe(true)
    })

    it('date 누락을 거부한다', () => {
      expect(parseWith({ nextVisit: { time: '09:30' } }).success).toBe(false)
    })

    it.each(['2026-02-30', '2026-13-01', '20261209'])('형식이 틀린 date %s를 거부한다', (date) => {
      expect(parseWith({ nextVisit: { date } }).success).toBe(false)
    })

    it.each(['00:00', '09:30', '23:59'])('time %s를 허용한다', (time) => {
      expect(parseWith({ nextVisit: { date: '2026-12-23', time } }).success).toBe(true)
    })

    it.each(['24:00', '9:30', '09:60', '0930', '09:30:00'])('time %s를 거부한다', (time) => {
      expect(parseWith({ nextVisit: { date: '2026-12-23', time } }).success).toBe(false)
    })
  })
})
