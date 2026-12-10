import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import realDictionary from '../data/ingredients.json'
import { type Medication, MedicationSchema } from '../domain/medication'
import testDictionary from './__fixtures__/test-ingredients.json'
import {
  EDI_PRODUCT_NAME,
  IngredientDictionarySchema,
  IngredientEntrySchema,
  type IngredientIndex,
  lookupIngredient,
  lookupIngredientIn,
  normalizeProductName,
  validateIngredients,
} from './ingredients'
import type { Raw } from './testFixtures'

// 조회 입력은 모두 MedicationSchema를 통과한 실제 Medication으로 만든다
function med(fields: Partial<Medication> & { productName: string }): Medication {
  return MedicationSchema.parse({
    slots: [],
    irregular: false,
    confirmed: false,
    manualFields: [],
    source: 'text',
    ...fields,
  })
}

const clone = (value: unknown): Raw => structuredClone(value) as Raw

const entry = (atc: string, productNames: string[], ediCodes: string[] = []) => ({
  atc,
  aliases: { productNames, ediCodes },
  names: { ko: '성분', inn: 'inn', innZh: '成分' },
})

function testIndex(): IngredientIndex {
  const result = validateIngredients(testDictionary)
  if (!result.ok) expect.fail(JSON.stringify(result.errors))
  return result.dict
}

function errorsOf(raw: unknown) {
  const result = validateIngredients(raw)
  if (result.ok) expect.fail('검증이 실패해야 한다')
  return result.errors
}

const pathsOf = (raw: unknown) => errorsOf(raw).map((issue) => issue.path)

describe('normalizeProductName', () => {
  it('모든 공백을 지우고 NFC로 맞춘다', () => {
    expect(normalizeProductName(' 테스트정 500\t밀리그램 \n')).toBe('테스트정500밀리그램')
    expect(normalizeProductName('테스트정'.normalize('NFD'))).toBe('테스트정'.normalize('NFC'))
  })
})

describe('EDI_PRODUCT_NAME', () => {
  it('"EDI <코드>" 형식만 잡는다', () => {
    expect(EDI_PRODUCT_NAME.exec('EDI 641900010')?.[1]).toBe('641900010')
    expect(EDI_PRODUCT_NAME.exec('EDI  641900010')?.[1]).toBe('641900010')
    expect(EDI_PRODUCT_NAME.test('EDI')).toBe(false)
    expect(EDI_PRODUCT_NAME.test('EDIX 641900010')).toBe(false)
  })
})

describe('IngredientEntrySchema', () => {
  it('정상 항목을 받는다(ediCodes 빈 배열 허용)', () => {
    expect(IngredientEntrySchema.safeParse(entry('A02BC05', ['넥시움정20밀리그램'])).success).toBe(
      true,
    )
  })

  it('항목·aliases·names의 정의되지 않은 키를 거부한다', () => {
    const base = entry('A02BC05', ['넥시움정20밀리그램'])
    expect(IngredientEntrySchema.safeParse({ ...base, extra: 1 }).success).toBe(false)
    expect(
      IngredientEntrySchema.safeParse({ ...base, aliases: { ...base.aliases, x: [] } }).success,
    ).toBe(false)
    expect(
      IngredientEntrySchema.safeParse({ ...base, names: { ...base.names, vi: 'x' } }).success,
    ).toBe(false)
  })

  it('ATC 5단계 형식이 아니면 거부한다', () => {
    for (const atc of ['a02bc05', 'A02BC5', 'A02BC055', 'A02B05', '']) {
      expect(IngredientEntrySchema.safeParse(entry(atc, ['약'])).success).toBe(false)
    }
  })

  it('이름이 공백뿐이거나 productNames가 비면 거부한다', () => {
    const base = entry('A02BC05', ['약'])
    for (const key of ['ko', 'inn', 'innZh']) {
      const names = { ...base.names, [key]: '  ' }
      expect(IngredientEntrySchema.safeParse({ ...base, names }).success).toBe(false)
    }
    expect(IngredientEntrySchema.safeParse(entry('A02BC05', [])).success).toBe(false)
  })
})

describe('IngredientDictionarySchema', () => {
  it('테스트 사전을 받는다', () => {
    expect(IngredientDictionarySchema.safeParse(testDictionary).success).toBe(true)
  })

  it('키와 항목 atc가 다르면 거부한다', () => {
    expect(
      IngredientDictionarySchema.safeParse({ A02BC05: entry('N02BE01', ['약']) }).success,
    ).toBe(false)
  })

  it('정규화 후 같은 제품명이 두 항목에 있으면 거부한다', () => {
    const dict = {
      A02BC05: entry('A02BC05', ['테스트정 500밀리그램']),
      N02BE01: entry('N02BE01', ['테스트정500밀리그램']),
    }
    expect(IngredientDictionarySchema.safeParse(dict).success).toBe(false)
  })

  it('같은 EDI 코드가 두 항목에 있으면 거부한다', () => {
    const dict = {
      A02BC05: entry('A02BC05', ['가약'], ['641900010']),
      N02BE01: entry('N02BE01', ['나약'], ['641900010']),
    }
    expect(IngredientDictionarySchema.safeParse(dict).success).toBe(false)
  })
})

describe('validateIngredients', () => {
  it('정상 사전 → { ok: true, dict }', () => {
    const result = validateIngredients(testDictionary)
    expect(result.ok).toBe(true)
    if (result.ok) expect(Object.keys(result.dict.entries)).toEqual(['N02BE01', 'M01AE01'])
  })

  it('객체가 아닌 입력에도 예외 없이 ingredients 오류를 돌려준다', () => {
    for (const raw of [null, undefined, 1, 'x', [], [1]]) {
      const errors = errorsOf(raw)
      expect(errors.length).toBeGreaterThan(0)
      for (const issue of errors) expect(issue.lang).toBe('ingredients')
    }
  })

  it('오류는 { lang: "ingredients", path, message } 점 경로로 보고한다', () => {
    const raw = clone(testDictionary)
    const target = raw.N02BE01 as { names: Raw }
    target.names.ko = ' '
    const errors = errorsOf(raw)
    expect(errors).toContainEqual({
      lang: 'ingredients',
      path: 'N02BE01.names.ko',
      message: expect.any(String),
    })
    for (const issue of errors)
      expect(Object.keys(issue).sort()).toEqual(['lang', 'message', 'path'])
  })

  it('정의되지 않은 키는 그 키의 점 경로로 보고한다', () => {
    const raw = clone(testDictionary)
    ;(raw.N02BE01 as Raw).extra = 1
    ;((raw.M01AE01 as Raw).aliases as Raw).other = []
    expect(pathsOf(raw)).toEqual(expect.arrayContaining(['N02BE01.extra', 'M01AE01.aliases.other']))
  })

  it('키·atc 불일치, 별칭 중복을 각 경로로 보고한다', () => {
    const raw = {
      A02BC05: entry('N02BE01', ['가약']),
      N02BE01: entry('N02BE01', ['테스트정 500밀리그램'], ['641900010']),
      M01AE01: entry('M01AE01', ['테스트정500밀리그램'], ['641900010']),
    }
    expect(pathsOf(raw)).toEqual(
      expect.arrayContaining([
        'A02BC05.atc',
        'M01AE01.aliases.productNames.0',
        'M01AE01.aliases.ediCodes.0',
      ]),
    )
  })

  it('형식이 잘못된 ATC 키를 보고한다', () => {
    expect(pathsOf({ bad: entry('bad', ['약']) })).toContain('bad')
  })

  it('JSON 원본의 "__proto__" 키를 건너뛰지 않고 오류로 보고한다', () => {
    const raw = JSON.parse(
      `{"__proto__": ${JSON.stringify(entry('A02BC05', ['약']))}, "N02BE01": ${JSON.stringify(entry('N02BE01', ['가약']))}}`,
    )
    expect(pathsOf(raw)).toEqual(['__proto__'])
  })

  it('일부 항목이 깨져 있어도 예외 없이 오류를 모은다', () => {
    const raw = {
      N02BE01: entry('N02BE01', ['가약'], ['1']),
      M01AE01: { atc: 'M01AE01', aliases: 'x', names: null },
      A02BC05: entry('A02BC05', ['가약'], ['1']),
    }
    expect(errorsOf(raw).length).toBeGreaterThan(0)
  })
})

describe('lookupIngredientIn (R8)', () => {
  const dict = testIndex()
  const testEntry = testDictionary.N02BE01
  const syrupEntry = testDictionary.M01AE01
  const unknown = (productName: string) => ({
    found: false,
    ingredientUnknown: true,
    displayName: productName,
  })

  describe('① ATC', () => {
    it('ingredientCode가 사전 키와 같으면 그 항목', () => {
      expect(
        lookupIngredientIn(dict, med({ productName: '아무 약', ingredientCode: 'N02BE01' })),
      ).toEqual({ found: true, entry: testEntry })
    })

    it('사전에 없는 ATC면 제품명으로 찾는다', () => {
      expect(
        lookupIngredientIn(dict, med({ productName: '시험시럽', ingredientCode: 'A10BA02' })),
      ).toEqual({ found: true, entry: syrupEntry })
    })

    it('사전에 없는 ATC이고 제품명도 없으면 미등재', () => {
      expect(
        lookupIngredientIn(dict, med({ productName: '없는약', ingredientCode: 'A10BA02' })),
      ).toEqual(unknown('없는약'))
    })

    it('프로토타입 키 같은 ingredientCode는 사전 키로 보지 않는다', () => {
      expect(
        lookupIngredientIn(dict, med({ productName: '없는약', ingredientCode: 'toString' })),
      ).toEqual(unknown('없는약'))
    })

    it('ATC가 제품명보다 우선한다', () => {
      const input = med({ productName: '테스트정 500밀리그램', ingredientCode: 'M01AE01' })
      expect(lookupIngredientIn(dict, input)).toEqual({ found: true, entry: syrupEntry })
    })
  })

  describe('② "EDI <코드>"', () => {
    it('EDI 코드가 일치하면 그 항목', () => {
      expect(lookupIngredientIn(dict, med({ productName: 'EDI 641900010' }))).toEqual({
        found: true,
        entry: testEntry,
      })
    })

    it('공백이 여러 개여도 일치한다', () => {
      expect(lookupIngredientIn(dict, med({ productName: 'EDI  641900010' }))).toEqual({
        found: true,
        entry: testEntry,
      })
    })

    it('EDI 형식인데 코드가 없으면 제품명 비교로 넘어가지 않고 미등재(displayName은 원문)', () => {
      // 사전에 제품명 "EDI 999999999"가 있어도 ③으로 넘어가지 않는다
      expect(lookupIngredientIn(dict, med({ productName: 'EDI 999999999' }))).toEqual(
        unknown('EDI 999999999'),
      )
    })

    it('"EDI"·"EDIX <코드>"는 EDI 형식이 아니므로 제품명으로 비교한다', () => {
      expect(lookupIngredientIn(dict, med({ productName: 'EDI' }))).toEqual({
        found: true,
        entry: syrupEntry,
      })
      expect(lookupIngredientIn(dict, med({ productName: 'EDIX 641900010' }))).toEqual({
        found: true,
        entry: syrupEntry,
      })
    })
  })

  describe('③ 정규화 제품명', () => {
    it.each([
      '테스트정500밀리그램',
      ' 테스트정 500밀리그램 ',
      '테스트정 500밀리그램'.normalize('NFD'),
    ])('%s → 찾음', (productName) => {
      expect(lookupIngredientIn(dict, med({ productName }))).toEqual({
        found: true,
        entry: testEntry,
      })
    })

    it('부분 문자열은 일치하지 않는다', () => {
      expect(lookupIngredientIn(dict, med({ productName: '테스트정' }))).toEqual(
        unknown('테스트정'),
      )
    })
  })
})

describe('실사전과 예시 세트 (F3 ④)', () => {
  const MedsSchema = z.array(MedicationSchema)
  const root = join(import.meta.dirname, '..', '..')

  function readMeds(relative: string): Medication[] {
    return MedsSchema.parse(JSON.parse(readFileSync(join(root, relative), 'utf8')))
  }

  it('실사전이 검증을 통과하고 EDI 코드는 비어 있다(R10)', () => {
    const result = validateIngredients(realDictionary)
    if (!result.ok) expect.fail(JSON.stringify(result.errors))
    for (const value of Object.values(result.dict.entries)) {
      expect(value.aliases.ediCodes).toEqual([])
    }
  })

  const ids = Array.from({ length: 10 }, (_, i) => `ex${String(i + 1).padStart(2, '0')}`)
  it.each(ids)('%s의 모든 약이 found: true', (id) => {
    const meds = readMeds(`fixtures/examples/${id}/meds.json`)
    expect(meds.length).toBeGreaterThan(0)
    const missing = meds.filter((m) => !lookupIngredient(m).found).map((m) => m.productName)
    expect(missing).toEqual([])
  })

  it('미등재 제품 픽스처의 모든 약은 ingredientUnknown: true, displayName === productName', () => {
    const meds = readMeds('fixtures/phrases/unknown-product.json')
    expect(meds.length).toBeGreaterThan(0)
    for (const m of meds) {
      expect(lookupIngredient(m)).toEqual({
        found: false,
        ingredientUnknown: true,
        displayName: m.productName,
      })
    }
  })
})

describe('lookupIngredient — 깨진 사전 (R6)', () => {
  afterEach(() => {
    vi.doUnmock('../data/ingredients.json')
    vi.resetModules()
  })

  it.each([
    ['형식 위반', { default: { bad: { atc: 'bad' } } }],
    ['객체 아님', { default: null }],
  ])('%s: 예외 없이 미등재 유니온을 돌려준다', async (_label, mocked) => {
    vi.resetModules()
    vi.doMock('../data/ingredients.json', () => mocked)
    const mod = await import('./ingredients')
    const input = med({ productName: '타이레놀정500밀리그램', ingredientCode: 'N02BE01' })
    expect(() => mod.lookupIngredient(input)).not.toThrow()
    expect(mod.lookupIngredient(input)).toEqual({
      found: false,
      ingredientUnknown: true,
      displayName: '타이레놀정500밀리그램',
    })
  })
})
