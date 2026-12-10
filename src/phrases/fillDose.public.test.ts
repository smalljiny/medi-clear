import { afterEach, describe, expect, it, vi } from 'vitest'
import enJson from '../data/i18n/en.json'
import { type Medication, MedicationSchema } from '../domain/medication'
import { fillDose, loadPhrases } from './index'
import { set } from './testFixtures'

const valid: Medication = MedicationSchema.parse({
  productName: '테스트정',
  dose: 1,
  unitCode: 'TAB',
  frequency: 2,
  slots: [
    { slot: 'morning', mealCode: 'AFTER_MEAL' },
    { slot: 'evening', mealCode: 'AFTER_MEAL' },
  ],
  days: 7,
  irregular: false,
  confirmed: false,
  manualFields: [],
  source: 'text',
})

const { days: _days, ...noDays } = valid
const irregular: Medication = { ...valid, irregular: true }
const irregularNoDays: Medication = { ...noDays, irregular: true }

describe('fillDose — 실제 데이터', () => {
  it('loadPhrases가 ok이고 missing과 irregular를 구별한다', () => {
    expect(loadPhrases().ok).toBe(true)
    expect(fillDose('en', noDays)).toEqual({ ok: false, reason: 'missing', missing: ['days'] })
    expect(fillDose('en', irregular)).toEqual({ ok: false, reason: 'irregular' })
    expect(fillDose('en', irregularNoDays)).toEqual({ ok: false, reason: 'irregular' })
    const result = fillDose('en', valid)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.text).toContain('Take 1 ')
  })

  it('알 수 없는 언어(계약 위반 호출)도 예외 없이 missing: []', () => {
    const unknownLang: unknown = 'xx'
    expect(fillDose(unknownLang as 'en', valid)).toEqual({
      ok: false,
      reason: 'missing',
      missing: [],
    })
  })
})

describe('fillDose — loadPhrases 실패 뒤 계약 위반 호출(R6)', () => {
  afterEach(() => {
    vi.doUnmock('../data/i18n/en.json')
    vi.resetModules()
  })

  it('깨진 언어는 missing: [], irregular는 그대로, 다른 언어는 ok', async () => {
    vi.resetModules()
    const brokenEn = set(
      enJson,
      'templates.dose',
      'Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {dayz} days.',
    )
    vi.doMock('../data/i18n/en.json', () => ({ default: brokenEn }))
    const api = await import('./index')
    expect(api.loadPhrases().ok).toBe(false)
    expect(api.fillDose('en', valid)).toEqual({ ok: false, reason: 'missing', missing: [] })
    expect(api.fillDose('en', irregular)).toEqual({ ok: false, reason: 'irregular' })
    expect(api.fillDose('vi', valid).ok).toBe(true)
  })
})
