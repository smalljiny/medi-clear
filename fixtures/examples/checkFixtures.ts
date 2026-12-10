// 예시 세트의 검사 상태 파일(clean.json·주입 판) 공통 로더와 전체 검사 실행 도우미
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type CheckState,
  CheckStateSchema,
  checkStageA,
  checkStageB,
} from '../../src/check/index.ts'
import type { Sentence } from '../../src/domain/index.ts'

export const EXAMPLES_DIR = import.meta.dirname

/** 원본 상태 파일이 있는 예시 ID(ex01~ex10) */
export const CLEAN_IDS: readonly string[] = Array.from(
  { length: 10 },
  (_, i) => `ex${String(i + 1).padStart(2, '0')}`,
)

/** 예시의 원본 상태 파일 경로 */
export function cleanPath(id: string): string {
  return join(EXAMPLES_DIR, id, 'clean.json')
}

/** JSON 파일을 읽어 파싱만 한다(형식 검사 없음) */
export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** JSON 파일을 읽어 CheckStateSchema로 파싱한다. 형식이 틀리면 던진다 */
export function loadState(path: string): CheckState {
  return CheckStateSchema.parse(readJson(path))
}

/** 예시의 원본 상태(clean.json) */
export function loadClean(id: string): CheckState {
  return loadState(cleanPath(id))
}

/** 단계 B 대상인가: 번역이 필요한 free 문장 */
export function needsStageB(sentence: Sentence): boolean {
  return sentence.kind === 'free' && sentence.translateState !== 'notNeeded'
}

/** runAll 결과 */
export interface RunAllResult {
  /**
   * 판정 기준 상태. `state.results`가 모든 대상(문장·약 표 행)의 최종 결과이고(G4), 문장의 `status`·`reasons`도 같다.
   * 주입 판(Story 12~14)과 원본 빨강 0 테스트는 이 값을 기준으로 삼는다
   */
  readonly state: CheckState
  /**
   * 단계 B가 실제로 판정한 문장 id(호출 순서). `checkStageB`가 결과를 돌려준 대상만 담는다
   * (번역이 필요 없는 문장·free가 아닌 문장은 `checkStageB`가 결과 없이 돌려주므로 들어가지 않는다)
   */
  readonly stageBIds: readonly string[]
}

/**
 * 단계 A로 전체를 판정한 뒤, 단계 A 뒤 남은 문장 중 번역이 필요한(`kind === "free"`이고
 * `translateState !== "notNeeded"`) 모든 문장에 문장 순서대로 단계 B를 돌린다(`removed` 문장 포함).
 * checkStageA는 다시 불러도 이미 판정한 free 문장의 단계 B 사유를 남긴다. 단계 A를 먼저 부르는 것은
 * 단계 B가 단계 A 뒤 남은 문장(합쳐져 빠진 문장 제외)을 대상으로 삼기 위해서다. 입력을 바꾸지 않는다.
 */
export function runAll(state: CheckState): RunAllResult {
  const stageA = checkStageA(state)
  const targets = stageA.state.sentences.filter(needsStageB)
  return targets.reduce<RunAllResult>(
    (acc, sentence) => {
      const stageB = checkStageB(acc.state, sentence.id)
      const judged = stageB.results.flatMap((r) =>
        r.target.kind === 'sentence' ? [r.target.id] : [],
      )
      return { state: stageB.state, stageBIds: [...acc.stageBIds, ...judged] }
    },
    { state: stageA.state, stageBIds: [] },
  )
}
