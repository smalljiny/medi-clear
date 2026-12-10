import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { type CheckState, CheckStateSchema } from '../../src/check/index.ts'
import { LangSchema } from '../../src/domain/common.ts'
import { MedicationSchema } from '../../src/domain/medication.ts'
import { phraseText } from '../../src/phrases/index.ts'
import {
  CLEAN_IDS,
  cleanPath,
  EXAMPLES_DIR,
  loadClean,
  needsStageB,
  type RunAllResult,
  readJson,
  runAll,
} from './checkFixtures.ts'

// 원본 상태 파일(clean.json) 10건: 오류를 넣지 않은 정리·번역·역번역 결과는 빨강 0이어야 한다
// (spec C5, 변경표 A-13). 노랑은 허용한다

const MedsFileSchema = z.array(MedicationSchema)

function readMemo(id: string): string {
  return readFileSync(join(EXAMPLES_DIR, id, 'memo.txt'), 'utf8')
}

function readMeds(id: string): z.infer<typeof MedsFileSchema> {
  return MedsFileSchema.parse(readJson(join(EXAMPLES_DIR, id, 'meds.json')))
}

// sourceText만 뺀 약 표 행(meds.json에는 sourceText가 없다)
function withoutSourceText<T extends { sourceText?: string }>(med: T): Omit<T, 'sourceText'> {
  const { sourceText: _omitted, ...rest } = med
  return rest
}

const THAI_DIGIT = /[๐-๙]/u

// 단계 B 대상: 번역이 필요한 free 문장 id(문장 순서). clean.json에는 합쳐져 빠지는 free 문장이 없으므로 입력 순서와 같다
function stageBTargets(state: CheckState): string[] {
  return state.sentences.filter(needsStageB).map((s) => s.id)
}

// 예시별 원본 상태와 runAll 결과를 처음 쓸 때 한 번만 만든다(수집 단계에서 읽지 않아 형식 오류가 한 테스트의 실패로 남는다)
// runAll은 입력을 바꾸지 않으므로 테스트끼리 공유해도 된다
const cleanCache = new Map<string, CheckState>()
const runCache = new Map<string, RunAllResult>()

function clean(id: string): CheckState {
  const cached = cleanCache.get(id)
  if (cached) return cached
  const state = loadClean(id)
  cleanCache.set(id, state)
  return state
}

function ran(id: string): RunAllResult {
  const cached = runCache.get(id)
  if (cached) return cached
  const result = runAll(clean(id))
  runCache.set(id, result)
  return result
}

describe('원본 상태 파일: 파일별', () => {
  describe.each(CLEAN_IDS)('%s', (id) => {
    it('CheckStateSchema를 통과한다', () => {
      const parsed = CheckStateSchema.safeParse(readJson(cleanPath(id)))
      expect(parsed.success, parsed.error?.message).toBe(true)
    })

    it('input.memo가 memo.txt와 같다', () => {
      expect(clean(id).input.memo).toBe(readMemo(id))
    })

    it('input.meds가 sourceText를 뺀 나머지에서 meds.json과 같고, 모든 행에 sourceText가 있다', () => {
      const { meds } = clean(id).input
      expect(meds.map(withoutSourceText)).toEqual(readMeds(id))
      for (const med of meds) expect(med.sourceText?.trim(), med.productName).toBeTruthy()
    })

    it('비어 있지 않은 메모 줄마다 그 줄을 근거로 쓰는 문장이 있다(0부터 센 줄 번호)', () => {
      const state = clean(id)
      const used = new Set(
        state.sentences.flatMap((s) => (s.evidence.type === 'memo' ? s.evidence.lines : [])),
      )
      const lines = state.input.memo.split('\n')
      const filled = lines.flatMap((text, i) => (text.trim() === '' ? [] : [i]))
      expect([...used].sort((a, b) => a - b)).toEqual(filled)
    })

    it('약 표 행마다 처방 근거 문장(정기 약은 dose, 필요시 약은 free)이 있다', () => {
      const state = clean(id)
      state.input.meds.forEach((med, index) => {
        const kinds = state.sentences
          .filter((s) => s.evidence.type === 'prescription' && s.evidence.medIndex === index)
          .map((s) => s.kind)
        expect(kinds, med.productName).toEqual([med.irregular ? 'free' : 'dose'])
      })
    })

    it('단계 A·B를 모두 돌린 결과에 빨강이 없다', () => {
      const { state } = ran(id)
      const red = state.results.filter((result) => result.status === 'red')
      expect(red, JSON.stringify(red, null, 2)).toEqual([])
      expect(state.sentences.filter((s) => s.status === 'red')).toEqual([])
    })

    it('runAll은 번역이 필요한 free 문장마다 단계 B를 한 번씩 돌린다', () => {
      const state = clean(id)
      const expected = stageBTargets(state)
      expect(expected.length).toBeGreaterThan(0)
      expect(ran(id).stageBIds).toEqual(expected)
    })

    it('번역문을 비우면 runAll 뒤 대상 문장마다 단계 B 사유(Y5, field translated)가 남는다', () => {
      // 단계 A는 field translated 사유를 만들지 않으므로, 이 사유는 runAll이 단계 B를 돌린 흔적이다
      const state = clean(id)
      const targets = new Set(stageBTargets(state))
      const blanked = {
        ...state,
        sentences: state.sentences.map((s) => (targets.has(s.id) ? { ...s, translated: '' } : s)),
      }
      const after = runAll(blanked).state
      for (const sentenceId of targets) {
        const result = after.results.find(
          (r) => r.target.kind === 'sentence' && r.target.id === sentenceId,
        )
        expect(result?.reasons, sentenceId).toContainEqual(
          expect.objectContaining({ rule: 'Y5', field: 'translated' }),
        )
        expect(result?.status, sentenceId).toBe('yellow')
      }
    })
  })
})

describe('원본 상태 파일: 10건 전체 구성', () => {
  // 수집 단계가 아니라 각 테스트 안에서 읽는다
  const allStates = () => CLEAN_IDS.map((id) => ({ id, state: clean(id) }))

  it('언어 en·zh·vi·th가 각각 1건 이상이다', () => {
    const langs = new Set(allStates().map(({ state }) => state.input.lang))
    for (const lang of LangSchema.options) expect(langs.has(lang), lang).toBe(true)
  })

  it('태국 숫자를 쓴 번역문이 1건 이상이다', () => {
    const thai = allStates().flatMap(({ state }) =>
      state.sentences.filter(
        (s) => needsStageB(s) && s.translated !== undefined && THAI_DIGIT.test(s.translated),
      ),
    )
    expect(thai.length).toBeGreaterThanOrEqual(1)
  })

  it('체크한 교육 코드(checked 근거) 문장이 1건 이상이고, 그 코드는 checkedCodes에 있다', () => {
    const checked = allStates().flatMap(({ state }) =>
      state.sentences.flatMap((s) =>
        s.evidence.type === 'checked' ? [{ code: s.evidence.code, state }] : [],
      ),
    )
    expect(checked.length).toBeGreaterThanOrEqual(1)
    for (const { code, state } of checked) expect(state.input.checkedCodes).toContain(code)
  })

  it('검수 문장 코드로 치환된 memo 근거 phrase 문장이 1건 이상이다', () => {
    const substituted = allStates().flatMap(({ state }) =>
      state.sentences.filter(
        (s) =>
          s.kind === 'phrase' &&
          s.evidence.type === 'memo' &&
          s.code !== undefined &&
          phraseText('ko', s.code) === s.ko,
      ),
    )
    expect(substituted.length).toBeGreaterThanOrEqual(1)
  })

  it('같은 코드 합치기 대상이 1건 이상이고, 단계 A 뒤에는 memo 근거 문장만 남는다', () => {
    const merged = allStates().flatMap(({ id: exampleId, state }) => {
      const memoCodes = new Set(
        state.sentences.flatMap((s) =>
          s.evidence.type === 'memo' && s.code !== undefined ? [s.code] : [],
        ),
      )
      return state.sentences.flatMap((s) =>
        s.evidence.type === 'checked' && memoCodes.has(s.evidence.code)
          ? [{ exampleId, state, id: s.id, code: s.evidence.code }]
          : [],
      )
    })
    expect(merged.length).toBeGreaterThanOrEqual(1)
    for (const { exampleId, state, id, code } of merged) {
      const after = ran(exampleId).state
      expect(after.sentences.some((s) => s.id === id)).toBe(false)
      expect(after.sentences.filter((s) => s.code === code).map((s) => s.evidence.type)).toEqual([
        'memo',
      ])
      expect(after.input.checkedCodes).toEqual(state.input.checkedCodes)
    }
  })
})
