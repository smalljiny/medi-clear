import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { type Medication, MedicationSchema } from '../../src/domain/medication.ts'
import { type ParseKrCoreResult, parseKrCore } from '../../src/prescription/krcore.ts'

// KR Core 예시 처방 파일 3종(spec §3.5)과 기대 약 표. parseKrCore 결과를 필드 단위로 고정한다(P1)

const KRCORE_DIR = import.meta.dirname
const CASES = ['bundle-reference', 'single-codeable', 'missing-values'] as const
type CaseName = (typeof CASES)[number]

// 기대 약 표에서 비교하는 필드(sourceText는 원문이라 비교하지 않는다)
const COMPARED_FIELDS = [
  'productName',
  'ingredientCode',
  'dose',
  'unitCode',
  'frequency',
  'slots',
  'days',
  'irregular',
  'freeText',
  'slotsDefaulted',
  'confirmed',
  'manualFields',
  'source',
] as const satisfies readonly (keyof Medication)[]

const ExpectedFileSchema = z
  .object({
    meds: z.array(MedicationSchema.omit({ sourceText: true }).strict()),
    errors: z.array(
      z
        .object({
          index: z.number().int().min(0),
          reason: z.enum(['invalidStructure', 'invalidMedication']),
        })
        .strict(),
    ),
  })
  .strict()
type ExpectedFile = z.infer<typeof ExpectedFileSchema>

function readText(name: string): string {
  return readFileSync(join(KRCORE_DIR, name), 'utf8')
}

function readInput(name: CaseName): unknown {
  return JSON.parse(readText(`${name}.json`))
}

function readExpected(name: CaseName): ExpectedFile {
  return ExpectedFileSchema.parse(JSON.parse(readText(`${name}.expected.json`)))
}

/** 파서 결과에서 비교 대상이 아닌 sourceText를 뺀다 */
function withoutSourceText(med: Medication): Omit<Medication, 'sourceText'> {
  const { sourceText: _ignored, ...rest } = med
  return rest
}

function parsedMeds(name: CaseName): Extract<ParseKrCoreResult, { ok: true }> {
  const result = parseKrCore(readInput(name))
  if (!result.ok) throw new Error(`${name}: parseKrCore 실패 ${result.reason}`)
  return result
}

describe('KR Core 예시 파일: 구성', () => {
  it.each(CASES)('%s.json과 %s.expected.json이 있다', (name) => {
    expect(existsSync(join(KRCORE_DIR, `${name}.json`))).toBe(true)
    expect(existsSync(join(KRCORE_DIR, `${name}.expected.json`))).toBe(true)
  })

  it.each(CASES)('%s.expected.json의 약 행이 모두 MedicationSchema를 통과한다', (name) => {
    const expected = readExpected(name)
    expect(expected.meds.length).toBeGreaterThan(0)
    for (const med of expected.meds) {
      expect(MedicationSchema.safeParse(med).success).toBe(true)
    }
  })
})

describe('KR Core 예시 파일: 파서 결과 = 기대 약 표', () => {
  it.each(CASES)('%s: 행 수와 실패 목록이 같다', (name) => {
    const result = parsedMeds(name)
    const expected = readExpected(name)
    expect(result.meds).toHaveLength(expected.meds.length)
    expect(result.errors).toStrictEqual(expected.errors)
  })

  it.each(CASES)('%s: 모든 행의 비교 필드가 같다', (name) => {
    const result = parsedMeds(name)
    const expected = readExpected(name)
    expected.meds.forEach((want, row) => {
      const got = result.meds[row]
      for (const field of COMPARED_FIELDS) {
        expect(got?.[field], `${name} 행 ${row} ${field}`).toStrictEqual(want[field])
      }
    })
  })

  it.each(CASES)('%s: sourceText 말고 다른 필드가 더 있지 않다', (name) => {
    const result = parsedMeds(name)
    expect(result.meds.map(withoutSourceText)).toStrictEqual(readExpected(name).meds)
  })
})

describe('KR Core 예시 파일: 빠진 값 행(missing-values)', () => {
  // 기대 파일은 한 번만 읽는다
  const expected: ExpectedFile = readExpected('missing-values')
  const row = (productName: string) => {
    const found = expected.meds.find((med) => med.productName === productName)
    if (found === undefined) throw new Error(`행 없음: ${productName}`)
    return found
  }

  it('1회량이 빠진 행은 dose가 없다', () => {
    expect(row('타이레놀정500밀리그램')).not.toHaveProperty('dose')
  })

  it('일수가 빠진 행은 days가 없다', () => {
    expect(row('노바스크정5밀리그램')).not.toHaveProperty('days')
  })

  it('EDI 코드만 있는 행은 "EDI <코드>" 이름이고 ingredientCode가 없다', () => {
    const edi = expected.meds.find((med) => med.productName.startsWith('EDI '))
    expect(edi).toBeDefined()
    expect(edi).not.toHaveProperty('ingredientCode')
  })

  it('복합제 행은 ingredientCode가 없다', () => {
    expect(row('카듀엣정5/10밀리그램')).not.toHaveProperty('ingredientCode')
  })

  it('doseRange 행은 자유 용법이고 원문이 없어 문장을 만든다', () => {
    const med = row('부루펜정400밀리그램')
    expect(med.irregular).toBe(true)
    expect(med.freeText).toMatch(/^1회 1~2정/)
    expect(med.slots).toStrictEqual([])
  })

  it('periodUnit wk 행은 자유 용법이고 freeText가 용법 원문 그대로다', () => {
    const med = row('씬지로이드정0.1밀리그램')
    const input = JSON.stringify(readInput('missing-values'))
    expect(med.irregular).toBe(true)
    expect(med.freeText).toBeDefined()
    expect(input).toContain(JSON.stringify(med.freeText))
  })

  it('형식이 깨진 항목 1개가 실패 목록에 있다', () => {
    expect(expected.errors).toHaveLength(1)
  })
})

/** JSON 전체에서 subject 객체의 display 값을 모은다 */
function subjectDisplays(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(subjectDisplays)
  if (typeof value !== 'object' || value === null) return []
  const entries = Object.entries(value)
  const own = entries.flatMap(([key, child]) =>
    key === 'subject' && typeof child === 'object' && child !== null && 'display' in child
      ? [child.display]
      : [],
  )
  return [...own, ...entries.flatMap(([, child]) => subjectDisplays(child))]
}

describe('KR Core 예시 파일: 개인정보 없음', () => {
  const RESIDENT_NUMBER = /[0-9]{6}-[1-8]/

  it.each(CASES)('%s 두 파일에 주민번호 형식이 없다', (name) => {
    expect(readText(`${name}.json`)).not.toMatch(RESIDENT_NUMBER)
    expect(readText(`${name}.expected.json`)).not.toMatch(RESIDENT_NUMBER)
  })

  it.each(CASES)('%s.json에 Patient 이름 값이 없다', (name) => {
    // Patient 리소스를 두더라도 name 필드를 두지 않는다
    expect(readText(`${name}.json`)).not.toMatch(/"name"\s*:/)
    // 환자 참조(subject)에 표시 이름(display)을 두지 않는다
    expect(subjectDisplays(readInput(name))).toStrictEqual([])
  })
})
