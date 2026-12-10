import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { MedicationSchema } from '../domain/medication'
import { placeholders } from './consistency'
import { fillDose, loadPhrases } from './index'
import { LANG5 } from './schema'

// 5개 언어 × 가명 예시 세트 전체 약(F3 ①)
const EXAMPLES_DIR = join(import.meta.dirname, '../../fixtures/examples')
const IndexSchema = z.array(z.object({ id: z.string() }))

const ids = IndexSchema.parse(
  JSON.parse(readFileSync(join(EXAMPLES_DIR, 'index.json'), 'utf8')),
).map((entry) => entry.id)

const meds = ids.flatMap((id) =>
  z
    .array(MedicationSchema)
    .parse(JSON.parse(readFileSync(join(EXAMPLES_DIR, id, 'meds.json'), 'utf8')))
    .map((med, index) => ({ label: `${id}#${index}`, med })),
)
const regular = meds.filter(({ med }) => !med.irregular)
const irregular = meds.filter(({ med }) => med.irregular)

describe('fillDose × 예시 세트', () => {
  it('예시 세트 10건과 실제 데이터가 준비되어 있다', () => {
    expect(ids).toHaveLength(10)
    expect(regular.length).toBeGreaterThan(0)
    expect(irregular.length).toBeGreaterThan(0)
    expect(loadPhrases().ok).toBe(true)
  })

  it.each(LANG5)('%s: irregular가 아닌 약은 모두 ok이고 남은 {자리}가 없다', (lang) => {
    for (const { label, med } of regular) {
      const result = fillDose(lang, med)
      expect(result, label).toMatchObject({ ok: true })
      if (result.ok) {
        // 검증기와 같은 규칙으로 남은 자리·형식이 깨진 중괄호 토큰을 모두 찾는다
        expect(placeholders(result.text), label).toEqual({ names: [], malformed: [] })
      }
    }
  })

  it.each(LANG5)('%s: irregular 약은 모두 reason irregular', (lang) => {
    for (const { label, med } of irregular) {
      expect(fillDose(lang, med), label).toEqual({ ok: false, reason: 'irregular' })
    }
  })
})
