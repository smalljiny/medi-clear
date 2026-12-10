import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { MedicationSchema } from '../../domain/medication'
import {
  checkLanguageFiles,
  findUnknownCodes,
  flattenKeys,
  placeholders,
} from '../../phrases/consistency'
import { findDuplicateKeys } from '../../phrases/duplicateKeys'
import {
  DEPARTMENT_CODES,
  EDUCATION_CODES,
  LANG5,
  type Lang5,
  MEAL_CODES,
  TEMPLATE_KEYS,
  UNIT_CODES,
} from '../../phrases/schema'
import en from './en.json'
import ko from './ko.json'
import th from './th.json'
import vi from './vi.json'
import zh from './zh.json'

// 배포 전 데이터 테스트. 판정은 실행 시 검증(loadPhrases)과 같은 Story 9 검사 함수만 쓴다(R14·R15)

const I18N_DIR = import.meta.dirname
const DATA_DIR = join(I18N_DIR, '..')
const EXAMPLES_DIR = join(I18N_DIR, '../../../fixtures/examples')

const FILES: Record<Lang5, unknown> = { ko, en, zh, vi, th }

const readText = (path: string): string => readFileSync(path, 'utf8')

// 객체가 아니면 빈 객체로 본다(테스트 단언이 실패로 드러나게)
const section = (file: unknown, key: string): Record<string, unknown> => {
  const value = (file as Record<string, unknown> | null)?.[key]
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

describe('언어 파일: 실행 시 검증과 같은 계약 판정', () => {
  const result = checkLanguageFiles(FILES)

  it('checkLanguageFiles 오류가 0건이다', () => {
    expect(result.errors).toEqual([])
  })

  it('5개 언어가 모두 valid에 남는다', () => {
    expect(Object.keys(result.valid).sort()).toEqual([...LANG5].sort())
  })

  it.each(LANG5)('%s education 코드 집합이 FR-02의 15개와 같다', (lang) => {
    expect(Object.keys(section(FILES[lang], 'education')).sort()).toEqual(
      [...EDUCATION_CODES].sort(),
    )
  })
})

describe('언어 파일: 언어 간 일치(F3 ③)', () => {
  const keySets = LANG5.map((lang) => [...flattenKeys(FILES[lang])].sort())

  it('5개 파일의 점 경로 키 집합이 서로 같다', () => {
    for (const keys of keySets) expect(keys).toEqual(keySets[0])
  })

  it.each(TEMPLATE_KEYS)('templates.%s 자리 표시자 집합이 5개 언어에서 같다', (template) => {
    const sets = LANG5.map((lang) => {
      const text = section(FILES[lang], 'templates')[template]
      return [...placeholders(typeof text === 'string' ? text : '').names].sort()
    })
    for (const names of sets) expect(names).toEqual(sets[0])
  })
})

describe('원본 JSON 중복 키', () => {
  it.each(LANG5)('%s.json에 같은 객체 안 중복 키가 없다', (lang) => {
    expect(findDuplicateKeys(readText(join(I18N_DIR, `${lang}.json`)))).toEqual([])
  })

  it('ingredients.json에 같은 객체 안 중복 키가 없다', () => {
    expect(findDuplicateKeys(readText(join(DATA_DIR, 'ingredients.json')))).toEqual([])
  })
})

describe('언어 파일: meta', () => {
  it.each(LANG5)('%s meta.lang이 파일 이름과 같다', (lang) => {
    expect(section(FILES[lang], 'meta').lang).toBe(lang)
  })

  it.each(LANG5)('%s meta.reviewed가 false다(Q-1 검수 전)', (lang) => {
    expect(section(FILES[lang], 'meta').reviewed).toBe(false)
  })

  it.each(['zh', 'vi'] as const)(
    '%s meta.sources에 비어 있지 않은 출처가 1개 이상 있다',
    (lang) => {
      const sources = z.array(z.string()).parse(section(FILES[lang], 'meta').sources)
      expect(sources.length).toBeGreaterThanOrEqual(1)
      for (const source of sources) expect(source.trim()).not.toBe('')
    },
  )
})

describe('복용 틀: PRD FR-06 문구', () => {
  it('en templates.dose가 PRD 문구와 글자 그대로 같다', () => {
    expect(section(en, 'templates').dose).toBe(
      'Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {days} days.',
    )
  })

  it('vi templates.dose가 PRD 문구와 글자 그대로 같다', () => {
    expect(section(vi, 'templates').dose).toBe(
      'Mỗi lần {dose} {unit}, ngày {freq} lần ({slots}, {meal}), trong {days} ngày.',
    )
  })
})

describe('예시 세트 코드 정합성', () => {
  const IndexSchema = z.array(z.object({ id: z.string(), dept: z.string() }))
  const index = IndexSchema.parse(JSON.parse(readText(join(EXAMPLES_DIR, 'index.json'))))
  const meds = readdirSync(EXAMPLES_DIR)
    .filter((name) => /^ex\d+$/.test(name))
    .flatMap((name) =>
      z.array(MedicationSchema).parse(JSON.parse(readText(join(EXAMPLES_DIR, name, 'meds.json')))),
    )

  it('예시 약을 읽었다', () => {
    expect(index).toHaveLength(10)
    expect(meds.length).toBeGreaterThan(0)
  })

  it('모든 진료과 코드가 DEPARTMENT_CODES에 있다', () => {
    expect(
      findUnknownCodes(
        index.map((entry) => entry.dept),
        DEPARTMENT_CODES,
      ),
    ).toEqual([])
  })

  it('모든 단위 코드가 UNIT_CODES에 있다', () => {
    const units = meds.flatMap((med) => (med.unitCode === undefined ? [] : [med.unitCode]))
    expect(findUnknownCodes(units, UNIT_CODES)).toEqual([])
  })

  it('모든 식사 코드가 MEAL_CODES에 있다', () => {
    const mealCodes = meds.flatMap((med) =>
      med.slots.flatMap((slot) => (slot.mealCode === undefined ? [] : [slot.mealCode])),
    )
    expect(mealCodes.length).toBeGreaterThan(0)
    expect(findUnknownCodes(mealCodes, MEAL_CODES)).toEqual([])
  })
})
