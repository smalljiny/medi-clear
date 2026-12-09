import { describe, expect, it } from 'vitest'
import testDictionary from './__fixtures__/test-ingredients.json'
import { type PhraseRaw, validateParts } from './load'
import { LANG5 } from './schema'
import { remove, set, validFiles } from './testFixtures'

// 6개 부분이 모두 정상인 원본 묶음
function validRaw(): PhraseRaw {
  return { ...validFiles(), ingredients: structuredClone(testDictionary) }
}

const brokenDictionary = { bad: { atc: 'bad' } }

const langsOf = (raw: PhraseRaw) => Object.keys(validateParts(raw).languages).sort()

describe('validateParts', () => {
  it('정상 → 6개 부분 모두 있고 errors 0', () => {
    const result = validateParts(validRaw())
    expect(result.errors).toEqual([])
    expect(Object.keys(result.languages).sort()).toEqual([...LANG5].sort())
    expect(result.ingredients).toBeDefined()
  })

  it('ko 필수 키 누락 → languages.ko만 없고 오류는 ko 항목뿐', () => {
    const base = validRaw()
    const raw = { ...base, ko: remove(base.ko as Record<string, unknown>, 'fixed.menu.help') }
    const result = validateParts(raw)
    expect(langsOf(raw)).toEqual(['en', 'th', 'vi', 'zh'])
    expect(result.ingredients).toBeDefined()
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.errors.every((issue) => issue.lang === 'ko')).toBe(true)
  })

  it('en 자리에 ko 파일 → languages.en만 없고 en·meta.lang을 보고한다', () => {
    const base = validRaw()
    const raw = { ...base, en: structuredClone(base.ko) }
    const result = validateParts(raw)
    expect(langsOf(raw)).toEqual(['ko', 'th', 'vi', 'zh'])
    expect(result.errors.map(({ lang, path }) => ({ lang, path }))).toEqual([
      { lang: 'en', path: 'meta.lang' },
    ])
  })

  it('en에만 templates.doseX 추가 키 → languages.en만 없고 그 경로를 보고한다', () => {
    const base = validRaw()
    const raw = { ...base, en: set(base.en as Record<string, unknown>, 'templates.doseX', 'x') }
    const result = validateParts(raw)
    expect(langsOf(raw)).toEqual(['ko', 'th', 'vi', 'zh'])
    expect(result.errors).toContainEqual(
      expect.objectContaining({ lang: 'en', path: 'templates.doseX' }),
    )
    expect(result.errors.every((issue) => issue.lang === 'en')).toBe(true)
  })

  it('en templates.dose의 {days}가 {dayz}이면 languages.en만 없고 templates.dose를 보고한다', () => {
    const base = validRaw()
    const dose = 'Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {dayz} days.'
    const raw = { ...base, en: set(base.en as Record<string, unknown>, 'templates.dose', dose) }
    const result = validateParts(raw)
    expect(langsOf(raw)).toEqual(['ko', 'th', 'vi', 'zh'])
    expect(result.errors).toContainEqual(
      expect.objectContaining({ lang: 'en', path: 'templates.dose' }),
    )
  })

  it('사전만 위반 → ingredients 없고 오류는 전부 lang: "ingredients"', () => {
    const result = validateParts({ ...validRaw(), ingredients: brokenDictionary })
    expect(result.ingredients).toBeUndefined()
    expect(Object.keys(result.languages).sort()).toEqual([...LANG5].sort())
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.errors.every((issue) => issue.lang === 'ingredients')).toBe(true)
  })

  it('en과 사전이 함께 위반 → 두 부분의 오류가 한 목록에 있다', () => {
    const base = validRaw()
    const raw = {
      ...base,
      en: remove(base.en as Record<string, unknown>, 'templates.dose'),
      ingredients: brokenDictionary,
    }
    const result = validateParts(raw)
    const langs = new Set(result.errors.map((issue) => issue.lang))
    expect(langs).toEqual(new Set(['en', 'ingredients']))
    expect(result.languages.en).toBeUndefined()
    expect(result.ingredients).toBeUndefined()
  })

  it('원본 묶음이 객체가 아니어도 예외 없이 6개 부분 오류로 보고한다(R6)', () => {
    const notObject: unknown = null
    const result = validateParts(notObject as PhraseRaw)
    expect(result.languages).toEqual({})
    expect(result.ingredients).toBeUndefined()
    expect(new Set(result.errors.map((issue) => issue.lang))).toEqual(
      new Set([...LANG5, 'ingredients']),
    )
  })
})
