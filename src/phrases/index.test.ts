import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '../data/i18n/en.json'
import ko from '../data/i18n/ko.json'
import viFile from '../data/i18n/vi.json'
import { type Medication, MedicationSchema } from '../domain/medication'
import { LANG5 } from './schema'
import { remove, set } from './testFixtures'

// 테스트마다 JSON 모듈을 바꾼 뒤 공개 API를 새로 불러온다
const MOCKED = [
  '../data/i18n/ko.json',
  '../data/i18n/en.json',
  '../data/i18n/zh.json',
  '../data/i18n/vi.json',
  '../data/i18n/th.json',
  '../data/ingredients.json',
] as const

type Mocked = (typeof MOCKED)[number]

async function freshApi(mocks: Partial<Record<Mocked, unknown>> = {}) {
  vi.resetModules()
  for (const [path, value] of Object.entries(mocks)) {
    vi.doMock(path, () => ({ default: value }))
  }
  return import('./index')
}

afterEach(() => {
  for (const path of MOCKED) vi.doUnmock(path)
  vi.resetModules()
})

const brokenDictionary = { bad: { atc: 'bad' } }
const unknownDose = 'Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {dayz} days.'
const brokenEn = set(en, 'templates.dose', unknownDose)

const tylenol: Medication = MedicationSchema.parse({
  productName: '타이레놀정500밀리그램',
  ingredientCode: 'N02BE01',
  slots: [],
  irregular: false,
  confirmed: false,
  manualFields: [],
  source: 'text',
})

describe('loadPhrases — 정상 데이터', () => {
  it('{ ok: true, data }이고 두 번 불러도 같은 결과 객체다(한 번만 검증)', async () => {
    const api = await freshApi()
    const first = api.loadPhrases()
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(Object.keys(first.data.languages).sort()).toEqual([...LANG5].sort())
    expect(api.loadPhrases()).toBe(first)
  })

  it('phraseText가 5개 언어 파일 값을 돌려준다', async () => {
    const api = await freshApi()
    expect(api.phraseText('en', 'NO_ALCOHOL')).toBe(en.education.NO_ALCOHOL)
    for (const lang of LANG5) {
      expect(typeof api.phraseText(lang, 'NO_ALCOHOL')).toBe('string')
    }
  })

  it('없는 교육 코드·프로토타입 키·없는 언어 → undefined', async () => {
    const api = await freshApi()
    expect(api.phraseText('en', 'NOT_A_CODE')).toBeUndefined()
    expect(api.phraseText('en', 'toString')).toBeUndefined()
    expect(api.phraseText('en', '__proto__')).toBeUndefined()
    const unknownLang: unknown = 'xx'
    expect(api.phraseText(unknownLang as 'en', 'NO_ALCOHOL')).toBeUndefined()
  })

  it('lookupIngredient가 실사전으로 찾는다', async () => {
    const api = await freshApi()
    expect(api.lookupIngredient(tylenol).found).toBe(true)
  })
})

describe('loadPhrases — 깨진 데이터 (R6·R7)', () => {
  it('en templates.dose에 알 수 없는 자리 표시자 → ok: false, en·templates.dose 오류만', async () => {
    const api = await freshApi({ '../data/i18n/en.json': brokenEn })
    const result = api.loadPhrases()
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors).toContainEqual(
      expect.objectContaining({ lang: 'en', path: 'templates.dose', message: expect.any(String) }),
    )
    expect(result.errors.filter((issue) => issue.lang === 'ingredients')).toEqual([])
  })

  it('en에만 templates.doseX 추가 키 → 그 언어·경로를 보고한다', async () => {
    const api = await freshApi({ '../data/i18n/en.json': set(en, 'templates.doseX', 'x') })
    const result = api.loadPhrases()
    if (result.ok) expect.fail('검증이 실패해야 한다')
    expect(result.errors).toContainEqual(
      expect.objectContaining({ lang: 'en', path: 'templates.doseX' }),
    )
  })

  it('ko 필수 키 누락 → 오류는 ko 항목뿐, 다른 언어 phraseText는 정상', async () => {
    const api = await freshApi({ '../data/i18n/ko.json': remove(ko, 'fixed.menu.help') })
    const result = api.loadPhrases()
    if (result.ok) expect.fail('검증이 실패해야 한다')
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.errors.every((issue) => issue.lang === 'ko')).toBe(true)
    expect(api.phraseText('vi', 'NO_ALCOHOL')).toBe(viFile.education.NO_ALCOHOL)
    expect(api.phraseText('ko', 'NO_ALCOHOL')).toBeUndefined()
  })

  it('사전만 깨짐 → ok: false, 오류는 전부 lang: "ingredients"', async () => {
    const api = await freshApi({ '../data/ingredients.json': brokenDictionary })
    let result: ReturnType<typeof api.loadPhrases> | undefined
    expect(() => {
      result = api.loadPhrases()
    }).not.toThrow()
    if (result === undefined || result.ok) expect.fail('검증이 실패해야 한다')
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.errors.every((issue) => issue.lang === 'ingredients')).toBe(true)
  })

  it('en과 사전이 함께 깨짐 → 두 부분의 오류가 한 목록에 있다', async () => {
    const api = await freshApi({
      '../data/i18n/en.json': brokenEn,
      '../data/ingredients.json': brokenDictionary,
    })
    const result = api.loadPhrases()
    if (result.ok) expect.fail('검증이 실패해야 한다')
    const langs = result.errors.map((issue) => issue.lang)
    expect(langs).toContain('en')
    expect(langs).toContain('ingredients')
  })

  it('깨진 데이터에서도 phraseText·lookupIngredient는 예외 없이 스펙 반환형을 돌려준다', async () => {
    const api = await freshApi({
      '../data/i18n/en.json': brokenEn,
      '../data/ingredients.json': null,
    })
    expect(() => api.phraseText('en', 'NO_ALCOHOL')).not.toThrow()
    expect(api.phraseText('en', 'NO_ALCOHOL')).toBeUndefined()
    expect(() => api.lookupIngredient(tylenol)).not.toThrow()
    expect(api.lookupIngredient(tylenol)).toEqual({
      found: false,
      ingredientUnknown: true,
      displayName: tylenol.productName,
    })
  })
})
