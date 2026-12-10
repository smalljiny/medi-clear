// 번역 묶음 실행기(계획 S9, D10). 문장을 10개씩 묶어 동시에 최대 3개 묶음으로 /api/translate를 부르고
// 문장별 결과를 입력 순서로 돌려준다

import type { Lang } from '../domain/common'
import type { ApiErrorKind, CallApiResult } from './aiClient'
import type { PipelineApi } from './api'
import type { TranslateDirection, TranslateRequest, TranslateResponse } from './translateContract'

/** 요청 한 번에 담는 문장 수 */
export const TRANSLATE_BATCH_SIZE = 10

/** 동시에 실행하는 묶음 수 상한 */
export const TRANSLATE_CONCURRENCY = 3

/** 문장 하나의 번역 결과 */
export type TranslateOutcome = { ok: true; text: string } | { ok: false; error: ApiErrorKind }

export type TranslateBatchItem = { readonly id: string; readonly text: string }

export type TranslateBatchOptions = {
  direction: TranslateDirection
  lang: Lang
  api: Pick<PipelineApi, 'translate'>
  /**
   * 묶음 하나가 끝날 때마다 누적 완료 문장 수로 부른다(실패한 묶음 포함).
   * 이 콜백이 던진 예외는 무시한다. 진행률 표시 오류가 번역 결과를 바꾸지 않게 한다
   */
  onBatchDone?: (doneCount: number) => void
}

/** 결과 Map의 항목 하나 [id, 결과] */
type OutcomeEntry = [string, TranslateOutcome]

/** 입력 순서를 지키며 size개씩 자른다 */
function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size))
  }
  return chunks
}

/**
 * 묶음 응답을 문장별 결과로 바꾼다. 호출 실패는 묶음 전체가 그 kind, failedIds·응답 누락은 aiFailed(D10).
 * items와 failedIds 양쪽에 든 id는 실패로 보고, 요청하지 않은 id는 무시한다
 */
function outcomesFor(
  batch: readonly TranslateBatchItem[],
  result: CallApiResult<TranslateResponse>,
): OutcomeEntry[] {
  if (!result.ok) {
    const kind = result.error.kind
    // 문장마다 새 객체를 만들어 한 결과를 고쳐도 다른 문장에 번지지 않게 한다
    return batch.map((item): OutcomeEntry => [item.id, { ok: false, error: kind }])
  }
  const failedIds = new Set(result.data.failedIds)
  const texts = new Map(result.data.items.map((item) => [item.id, item.text]))
  return batch.map(({ id }): OutcomeEntry => {
    const text = texts.get(id)
    if (failedIds.has(id) || text === undefined) return [id, { ok: false, error: 'aiFailed' }]
    return [id, { ok: true, text }]
  })
}

/**
 * 묶음 하나의 요청 본문. 두 갈래는 같은 식이지만, TS가 유니온 변수 direction을 그대로는
 * 판별 유니온 TranslateRequest로 좁히지 못해 갈라 둔다(합치면 타입 오류)
 */
function buildRequest(
  batch: readonly TranslateBatchItem[],
  { direction, lang }: TranslateBatchOptions,
): TranslateRequest {
  const items = batch.map(({ id, text }) => ({ id, text }))
  return direction === 'forward' ? { direction, lang, items } : { direction, lang, items }
}

/** 묶음 하나를 보낸다. api.translate가 예상과 달리 던지거나 거절해도 aiFailed로 받는다 */
async function runBatch(
  batch: readonly TranslateBatchItem[],
  options: TranslateBatchOptions,
): Promise<OutcomeEntry[]> {
  let result: CallApiResult<TranslateResponse>
  try {
    result = await options.api.translate(buildRequest(batch, options))
  } catch {
    result = { ok: false, error: { kind: 'aiFailed' } }
  }
  return outcomesFor(batch, result)
}

/**
 * items를 TRANSLATE_BATCH_SIZE개씩 묶어 동시에 최대 TRANSLATE_CONCURRENCY개 묶음으로 번역한다.
 * 묶음이 하나 끝나면 바로 다음 묶음을 시작한다(작업자 풀). 결과 Map의 순서는 완료 순서와 관계없이 입력 순서다.
 * items의 id는 서로 달라야 한다(같은 묶음의 중복은 서버가 400으로 거절하고, 다른 묶음의 중복은 결과가 덮인다).
 * 길이 상한(forward 300자, back 1,200자)은 검사하지 않으므로 호출하는 쪽이 미리 거른다.
 * 예외를 던지지 않는다. 입력을 바꾸지 않는다
 */
export async function translateBatches(
  items: readonly TranslateBatchItem[],
  options: TranslateBatchOptions,
): Promise<Map<string, TranslateOutcome>> {
  const batches = chunk(items, TRANSLATE_BATCH_SIZE)
  const results: OutcomeEntry[][] = new Array(batches.length)
  let nextIndex = 0
  let doneCount = 0

  const worker = async (): Promise<void> => {
    while (nextIndex < batches.length) {
      const index = nextIndex
      nextIndex += 1
      const batch = batches[index] ?? []
      results[index] = await runBatch(batch, options)
      doneCount += batch.length
      try {
        options.onBatchDone?.(doneCount)
      } catch {
        // 진행률 콜백 오류는 번역 결과에 영향을 주지 않는다
      }
    }
  }

  const workerCount = Math.min(TRANSLATE_CONCURRENCY, batches.length)
  await Promise.all(Array.from({ length: workerCount }, worker))
  return new Map(results.flat())
}
