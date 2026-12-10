import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { type CheckState, CheckStateSchema, computeLock } from '../../src/check/index.ts'
import { statusOf } from '../../src/check/state.ts'
import { type CheckTarget, CheckTargetSchema } from '../../src/domain/check.ts'
import { RuleIdSchema } from '../../src/domain/common.ts'
import { CLEAN_IDS, EXAMPLES_DIR, loadClean, readJson, runAll } from './checkFixtures.ts'

// 오류 주입 판(spec C5): 원본(clean.json)에 오류 하나를 넣은 상태에서 runAll 뒤
// 기대한 (대상, 규칙)이 모두 빨강이어야 하고, 기대하지 않은 대상에는 빨강이 없어야 한다

const InjectedSchema = z.object({
  state: CheckStateSchema,
  expect: z.array(z.object({ target: CheckTargetSchema, rule: RuleIdSchema })).min(1),
})
type Injected = z.infer<typeof InjectedSchema>

// 파일 이름 앞부분(`<세부 유형>-`)으로 세부 유형을 정한다. 범주는 세부 유형의 첫 `-` 앞부분이다
// S13(num-*)·S14(neg-*)가 같은 표로 집계한다
// num-swap: 한 구절 안 값 뒤바뀜 또는 다른 값으로 바뀜, num-clause: 한 메모 줄의 구절 사이 숫자 맞바꿈, num-drop: 숫자 누락
const SUBTYPES = ['r1', 'num-swap', 'num-clause', 'num-drop', 'neg-memo', 'neg-back'] as const
type Subtype = (typeof SUBTYPES)[number]

interface InjectedCase {
  readonly exampleId: string
  readonly file: string
  readonly path: string
  readonly subtype: Subtype | undefined
  readonly category: string | undefined
}

function classify(file: string): Pick<InjectedCase, 'subtype' | 'category'> {
  const subtype = SUBTYPES.find((s) => file.startsWith(`${s}-`))
  return { subtype, category: subtype?.split('-')[0] }
}

// 수집 단계에서는 파일 목록만 읽는다(형식 오류는 각 테스트의 실패로 남긴다)
function listInjected(): InjectedCase[] {
  return CLEAN_IDS.flatMap((exampleId) => {
    const dir = join(EXAMPLES_DIR, exampleId, 'injected')
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map((file) => ({ exampleId, file, path: join(dir, file), ...classify(file) }))
  })
}

const CASES = listInjected()

function loadInjected(path: string): Injected {
  return InjectedSchema.parse(readJson(path))
}

function targetKey(target: CheckTarget): string {
  return target.kind === 'sentence' ? `sentence:${target.id}` : `med:${target.index}`
}

function resultOf(state: CheckState, target: CheckTarget) {
  return state.results.find((result) => targetKey(result.target) === targetKey(target))
}

/** 조건에 맞는 사례 수와 걸친 예시 수 */
function stats(pred: (c: InjectedCase) => boolean) {
  const cases = CASES.filter(pred)
  return { count: cases.length, examples: new Set(cases.map((c) => c.exampleId)).size }
}

/** 메모 근거 줄 목록의 R1 유형(빈 배열·범위 밖 번호·공백 줄). G2 기준: 0부터 센 split('\n') 인덱스 */
function evidenceKinds(lines: readonly number[], memoLines: readonly string[]): string[] {
  if (lines.length === 0) return ['empty']
  return lines.flatMap((line) => {
    const text = memoLines[line]
    if (text === undefined) return ['outOfRange']
    return text.trim() === '' ? ['blank'] : []
  })
}

describe('오류 주입 판: 파일별', () => {
  it.each(CASES)('$exampleId/$file', (c) => {
    // 알 수 없는 접두어는 범주 집계에서 빠지므로 실패시킨다
    expect(c.subtype, `알 수 없는 접두어: ${c.file}`).toBeDefined()

    const injected = loadInjected(c.path)
    expect(injected.state, '원본과 같은 주입 상태').not.toEqual(loadClean(c.exampleId))

    const after = runAll(injected.state).state
    for (const { target, rule } of injected.expect) {
      const result = resultOf(after, target)
      const label = `${targetKey(target)} ${rule}`
      expect(result?.status, label).toBe('red')
      expect(result?.reasons.map((r) => r.rule) ?? [], label).toContain(rule)
      // neg 사례는 금지 반전만 확인한다: 대상의 빨강 사유는 R3m·R3b뿐(숫자 오류가 섞이지 않는다)
      if (c.category === 'neg') {
        const redRules = (result?.reasons ?? [])
          .filter((reason) => statusOf([reason], 'free') === 'red')
          .map((reason) => reason.rule)
        for (const red of redRules) expect(['R3m', 'R3b'], `${label} ${red}`).toContain(red)
      }
    }

    // 기대한 대상 외에는 빨강이 없다(주입이 아닌 다른 이유로 빨강이 생기지 않았다)
    const expectedKeys = new Set(injected.expect.map(({ target }) => targetKey(target)))
    const unexpected = after.results.filter(
      (result) => result.status === 'red' && !expectedKeys.has(targetKey(result.target)),
    )
    expect(unexpected, JSON.stringify(unexpected, null, 2)).toEqual([])

    // 모든 문장·약 표 행을 확인해도 빨강 때문에 출력이 잠긴다(빨강이 잠금까지 이어진다)
    expect(computeLock(confirmAll(after)).lockReasons).toContain('red')
  })
})

/** 빼지 않은 모든 문장과 약 표 행을 확인한 새 상태(입력을 바꾸지 않는다) */
function confirmAll(state: CheckState): CheckState {
  const removedIds = new Set(state.removed.map((entry) => entry.id))
  return {
    ...state,
    input: { ...state.input, meds: state.input.meds.map((med) => ({ ...med, confirmed: true })) },
    sentences: state.sentences.map((sentence) =>
      removedIds.has(sentence.id) ? sentence : { ...sentence, confirmed: true },
    ),
  }
}

describe('오류 주입 판: 범주 구성', () => {
  it('r1 범주가 10개 이상이고 5개 이상 예시에 걸쳐 있다', () => {
    const r1 = stats((c) => c.category === 'r1')
    expect(r1.count).toBeGreaterThanOrEqual(10)
    expect(r1.examples).toBeGreaterThanOrEqual(5)
  })

  it('r1 범주는 근거 줄 유형(빈 배열·범위 밖 번호·공백 줄)을 모두 담고, 기대 규칙은 R1이다', () => {
    const kinds = CASES.filter((c) => c.category === 'r1').flatMap((c) => {
      const { state, expect: expected } = loadInjected(c.path)
      const memoLines = state.input.memo.split('\n')
      return expected.flatMap(({ target, rule }) => {
        expect(rule, c.file).toBe('R1')
        if (target.kind !== 'sentence') return expect.fail(`${c.file}: 문장 대상이 아님`)
        const sentence = state.sentences.find((s) => s.id === target.id)
        if (sentence?.evidence.type !== 'memo') return expect.fail(`${c.file}: 메모 근거가 아님`)
        return evidenceKinds(sentence.evidence.lines, memoLines)
      })
    })
    expect([...new Set(kinds)].sort()).toEqual(['blank', 'empty', 'outOfRange'])
  })

  it('num 범주가 10개 이상이고 세부 유형(값 뒤바뀜·구절 뒤바뀜·숫자 누락)이 각각 3개 이상이다', () => {
    expect(stats((c) => c.category === 'num').count).toBeGreaterThanOrEqual(10)
    for (const subtype of SUBTYPES.filter((s) => s.startsWith('num-'))) {
      expect(stats((c) => c.subtype === subtype).count, subtype).toBeGreaterThanOrEqual(3)
    }
  })

  it('num 범주의 기대 규칙은 숫자 규칙(R2m·R2t·R2b)이다', () => {
    const rules = CASES.filter((c) => c.category === 'num').flatMap((c) =>
      loadInjected(c.path).expect.map(({ rule }) => rule),
    )
    expect(rules.length).toBeGreaterThan(0)
    for (const rule of rules) expect(['R2m', 'R2t', 'R2b']).toContain(rule)
  })

  it('neg 범주가 10개 이상이고 세부 유형(정리 단계 반전·지시별 역번역 반전)이 각각 4개 이상이다', () => {
    expect(stats((c) => c.category === 'neg').count).toBeGreaterThanOrEqual(10)
    for (const subtype of SUBTYPES.filter((s) => s.startsWith('neg-'))) {
      expect(stats((c) => c.subtype === subtype).count, subtype).toBeGreaterThanOrEqual(4)
    }
  })

  it('neg 범주의 기대 규칙은 세부 유형에 맞는 금지 규칙(neg-memo → R3m, neg-back → R3b)이다', () => {
    for (const c of CASES.filter((c) => c.category === 'neg')) {
      const want = c.subtype === 'neg-memo' ? 'R3m' : 'R3b'
      for (const { rule } of loadInjected(c.path).expect) expect(rule, c.file).toBe(want)
    }
  })

  it('주입 판 전체가 30개 이상이고 범주(r1·num·neg) 각각 10개 이상이다', () => {
    expect(stats(() => true).count).toBeGreaterThanOrEqual(30)
    for (const category of ['r1', 'num', 'neg']) {
      expect(stats((c) => c.category === category).count, category).toBeGreaterThanOrEqual(10)
    }
  })
})
