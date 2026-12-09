import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import koJson from '../../src/data/i18n/ko.json'
import { type Medication, MedicationSchema } from '../../src/domain/medication.ts'
import { DEPARTMENT_CODES, MEAL_CODES, UNIT_CODES } from '../../src/phrases/schema.ts'

// 가명 예시 세트(스펙 §3.8)의 데이터 검증. 이후 토픽의 검증 기준이므로 모양·다양성·개인정보 부재를 고정한다

const EXAMPLES_DIR = import.meta.dirname
const EXPECTED_IDS = Array.from({ length: 10 }, (_, i) => `ex${String(i + 1).padStart(2, '0')}`)

const MedsFileSchema = z.array(MedicationSchema).min(1)
const IndexFileSchema = z.array(
  z
    .object({
      id: z.string(),
      dept: z.enum(DEPARTMENT_CODES),
      summary: z.string().min(1),
    })
    .strict(),
)

interface Example {
  id: string
  memo: string
  meds: Medication[]
}

function exampleDirs(): string[] {
  return readdirSync(EXAMPLES_DIR)
    .filter((name) => /^ex\d+$/.test(name))
    .filter((name) => statSync(join(EXAMPLES_DIR, name)).isDirectory())
    .sort()
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function loadExamples(): Example[] {
  return exampleDirs().map((id) => ({
    id,
    memo: readFileSync(join(EXAMPLES_DIR, id, 'memo.txt'), 'utf8'),
    meds: MedsFileSchema.parse(readJson(join(EXAMPLES_DIR, id, 'meds.json'))),
  }))
}

function allMeds(): Medication[] {
  return loadExamples().flatMap((ex) => ex.meds)
}

describe('가명 예시 세트: 파일 구성', () => {
  it('ex01~ex10 폴더 10개가 있다', () => {
    expect(exampleDirs()).toEqual(EXPECTED_IDS)
  })

  it.each(EXPECTED_IDS)('%s에 비어 있지 않은 memo.txt와 meds.json이 있다', (id) => {
    const memoPath = join(EXAMPLES_DIR, id, 'memo.txt')
    expect(existsSync(memoPath)).toBe(true)
    expect(readFileSync(memoPath, 'utf8').trim().length).toBeGreaterThan(0)
    expect(existsSync(join(EXAMPLES_DIR, id, 'meds.json'))).toBe(true)
  })
})

describe('가명 예시 세트: meds.json 스키마', () => {
  it.each(EXPECTED_IDS)('%s의 meds.json이 MedicationSchema 배열(1개 이상)을 통과한다', (id) => {
    const result = MedsFileSchema.safeParse(readJson(join(EXAMPLES_DIR, id, 'meds.json')))
    expect(result.success, result.error?.message).toBe(true)
  })

  it('모든 약이 source "text"이고 확인 전 상태다', () => {
    for (const med of allMeds()) {
      expect(med.source).toBe('text')
      expect(med.confirmed).toBe(false)
      expect(med.manualFields).toEqual([])
    }
  })

  it('단위·식사 코드는 선언된 코드 목록 안에 있다', () => {
    const units: readonly string[] = UNIT_CODES
    const meals: readonly string[] = MEAL_CODES
    for (const med of allMeds()) {
      if (med.unitCode !== undefined) expect(units).toContain(med.unitCode)
      for (const slot of med.slots) {
        if (slot.mealCode !== undefined) expect(meals).toContain(slot.mealCode)
      }
    }
  })

  it('productName은 "EDI <코드>" 형식을 쓰지 않는다', () => {
    for (const med of allMeds()) {
      expect(med.productName).not.toMatch(/^EDI\s/)
    }
  })

  it('ingredientCode는 일부 약에만 있고, 있으면 ATC 형식이다', () => {
    const meds = allMeds()
    const withCode = meds.filter((med) => med.ingredientCode !== undefined)
    expect(withCode.length).toBeGreaterThanOrEqual(1)
    expect(withCode.length).toBeLessThan(meds.length)
    for (const med of withCode) {
      expect(med.ingredientCode).toMatch(/^[A-Z]\d{2}[A-Z]{2}\d{2}$/)
    }
  })
})

describe('가명 예시 세트: 복용 틀에 넣을 수 있는 모양', () => {
  it('정기 복용 약은 dose·unitCode·frequency·days가 모두 있고 칸 수가 frequency와 같다', () => {
    for (const med of allMeds().filter((m) => !m.irregular)) {
      expect(med.dose, med.productName).toBeDefined()
      expect(med.unitCode, med.productName).toBeDefined()
      expect(med.frequency, med.productName).toBeDefined()
      expect(med.days, med.productName).toBeDefined()
      expect(med.slots, med.productName).toHaveLength(med.frequency ?? -1)
      expect(new Set(med.slots.map((s) => s.slot)).size, med.productName).toBe(med.slots.length)
    }
  })

  it('필요시 약은 복용 칸과 frequency가 없다', () => {
    for (const med of allMeds().filter((m) => m.irregular)) {
      expect(med.slots, med.productName).toEqual([])
      expect(med.frequency, med.productName).toBeUndefined()
    }
  })
})

describe('가명 예시 세트: 처방 유형 다양성', () => {
  it('정기 복용 약의 frequency가 1·2·3·4회를 모두 포함한다', () => {
    const frequencies = new Set(
      allMeds()
        .filter((med) => !med.irregular)
        .map((med) => med.frequency),
    )
    for (const n of [1, 2, 3, 4]) {
      expect(frequencies.has(n)).toBe(true)
    }
  })

  it('칸마다 mealCode가 다른 약이 1개 이상 있다', () => {
    // 식사 조건이 없는 칸(undefined)은 세지 않는다. 정의된 식사 코드끼리 달라야 한다
    const mixed = allMeds().filter(
      (med) => new Set(med.slots.flatMap((s) => (s.mealCode ? [s.mealCode] : []))).size > 1,
    )
    expect(mixed.length).toBeGreaterThanOrEqual(1)
  })

  it('freeText가 있는 필요시 약(irregular: true)이 1개 이상 있다', () => {
    const irregular = allMeds().filter(
      (med) => med.irregular && (med.freeText ?? '').trim().length > 0,
    )
    expect(irregular.length).toBeGreaterThanOrEqual(1)
  })

  it('모든 칸에 mealCode가 없는 정기 복용 약이 1개 이상 있다', () => {
    const noMeal = allMeds().filter(
      (med) =>
        !med.irregular && med.slots.length > 0 && med.slots.every((s) => s.mealCode === undefined),
    )
    expect(noMeal.length).toBeGreaterThanOrEqual(1)
  })
})

describe('가명 예시 세트: 메모 내용', () => {
  it('금지 표현이 든 메모가 1건 이상 있다', () => {
    const memos = loadExamples().filter((ex) => /금지|하지 마|마시지 마|피하세요/.test(ex.memo))
    expect(memos.length).toBeGreaterThanOrEqual(1)
  })

  it('기간 숫자가 든 메모가 1건 이상 있다', () => {
    const memos = loadExamples().filter((ex) => /\d+\s*(일|주)/.test(ex.memo))
    expect(memos.length).toBeGreaterThanOrEqual(1)
  })
})

describe('가명 예시 세트: 개인정보 부재', () => {
  const PII_PATTERNS = [/\d{6}-\d{7}/, /성명/, /등록번호/, /환자명/]

  it.each(EXPECTED_IDS)('%s의 메모에 주민등록번호 형식·성명·등록번호·환자명이 없다', (id) => {
    const memo = readFileSync(join(EXAMPLES_DIR, id, 'memo.txt'), 'utf8')
    for (const pattern of PII_PATTERNS) {
      expect(memo).not.toMatch(pattern)
    }
  })

  it('약 표의 freeText·sourceText와 index.json 요약에도 개인정보 형식이 없다', () => {
    const texts = [
      ...allMeds().flatMap((med) => [med.freeText ?? '', med.sourceText ?? '']),
      ...IndexFileSchema.parse(readJson(join(EXAMPLES_DIR, 'index.json'))).map((e) => e.summary),
    ]
    for (const text of texts) {
      for (const pattern of PII_PATTERNS) {
        expect(text).not.toMatch(pattern)
      }
    }
  })
})

describe('가명 예시 세트: index.json', () => {
  const index = () => IndexFileSchema.parse(readJson(join(EXAMPLES_DIR, 'index.json')))

  it('10개 항목의 id 집합이 폴더 집합과 같다', () => {
    const entries = index()
    expect(entries).toHaveLength(10)
    expect(entries.map((e) => e.id).sort()).toEqual(exampleDirs())
  })

  it('서로 다른 진료과가 4개 이상이다', () => {
    expect(new Set(index().map((e) => e.dept)).size).toBeGreaterThanOrEqual(4)
  })

  it('메모에 적힌 외래 진료과는 index.json의 dept와 같은 진료과다', () => {
    // 진료과를 적지 않은 예시만 건너뛴다(문구가 바뀌어 대조가 조용히 빠지지 않게 고정)
    const NO_DEPT_IN_MEMO = new Set(['ex02'])
    const deptOf = new Map(index().map((e) => [e.id, e.dept]))
    const compared = loadExamples().filter((ex) => !NO_DEPT_IN_MEMO.has(ex.id))
    expect(compared).toHaveLength(9)
    for (const ex of compared) {
      const named = /(\S+과) 외래/.exec(ex.memo)?.[1]
      const dept = deptOf.get(ex.id)
      expect({ id: ex.id, dept: named }).toEqual({
        id: ex.id,
        dept: dept === undefined ? undefined : koJson.departments[dept],
      })
    }
  })
})
