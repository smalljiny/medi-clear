// 브라우저 공통 AI 클라이언트(spec §3.2, FR-19).
// 호출마다 60초 제한, HTTP 상태별 오류 분류, 응답 Zod 검증, 선택적 1회 재시도를 한다
import type { z } from 'zod'

/** 호출 한 번(요청 시작부터 응답 본문을 다 읽을 때까지)의 시간 제한 */
export const AI_CALL_TIMEOUT_MS = 60_000

export type ApiErrorKind = 'badRequest' | 'rateLimited' | 'aiFailed' | 'timeout' | 'network'

export type CallApiResult<T> = { ok: true; data: T } | { ok: false; error: { kind: ApiErrorKind } }

export type CallApiOptions = { retries: 0 | 1 }

// 다시 보내면 달라질 수 있는 실패만 재시도한다(badRequest·rateLimited는 같은 결과라 제외)
const RETRYABLE_KINDS: ReadonlySet<ApiErrorKind> = new Set<ApiErrorKind>([
  'aiFailed',
  'timeout',
  'network',
])

function failure<T>(kind: ApiErrorKind): CallApiResult<T> {
  return { ok: false, error: { kind } }
}

/** 2xx가 아닌 상태를 분류한다: 429 → rateLimited, 그 밖의 4xx → badRequest, 나머지 → aiFailed */
function classifyStatus(status: number): ApiErrorKind {
  if (status === 429) return 'rateLimited'
  if (status >= 400 && status < 500) return 'badRequest'
  return 'aiFailed'
}

/** 응답을 schema로 검증한다. refine·transform 콜백 예외나 비동기 스키마도 aiFailed로 받는다 */
function validate<T>(schema: z.ZodType<T>, json: unknown): CallApiResult<T> {
  try {
    const parsed = schema.safeParse(json)
    return parsed.success ? { ok: true, data: parsed.data } : failure('aiFailed')
  } catch {
    return failure('aiFailed')
  }
}

/** 호출 한 번. 새 60초 타이머를 걸고 finally에서 해제한다. 예외를 던지지 않는다 */
async function attempt<T>(
  path: string,
  payload: string,
  schema: z.ZodType<T>,
): Promise<CallApiResult<T>> {
  // 이 컨트롤러는 타이머만 중단한다. 그래서 signal.aborted가 곧 timeout이다(그 밖의 fetch 예외는 network)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_CALL_TIMEOUT_MS)

  try {
    let response: Response
    try {
      response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal: controller.signal,
      })
    } catch {
      return failure(controller.signal.aborted ? 'timeout' : 'network')
    }

    if (!response.ok) {
      // 읽지 않을 본문 스트림을 닫는다(실패해도 결과와 무관)
      response.body?.cancel().catch(() => undefined)
      return failure(classifyStatus(response.status))
    }

    let json: unknown
    try {
      json = await response.json()
    } catch {
      // 본문 읽기 중 타이머 중단이면 timeout, JSON이 아니면 aiFailed
      return failure(controller.signal.aborted ? 'timeout' : 'aiFailed')
    }

    return validate(schema, json)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * path로 body를 JSON POST하고 응답을 schema로 검증한다.
 * - body를 JSON으로 바꿀 수 없으면(순환 참조·BigInt) 요청하지 않고 badRequest
 * - 429 → rateLimited, 429가 아닌 4xx → badRequest, 5xx 등 그 밖의 2xx 아닌 응답 → aiFailed
 * - fetch 예외 → network, 60초 타이머 중단(본문 읽기 중 포함) → timeout
 * - 2xx인데 JSON이 아니거나 스키마 밖이면(검증 중 예외 포함) aiFailed
 * - retries 1이면 aiFailed·timeout·network일 때만 새 60초로 1번 다시 시도한다
 * 예외를 던지지 않는다
 */
export async function callApi<T>(
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  options: CallApiOptions,
): Promise<CallApiResult<T>> {
  let payload: string
  try {
    payload = JSON.stringify(body)
  } catch {
    // 요청을 만들 수 없다. 다시 보내도 같아 재시도하지 않는다
    return failure('badRequest')
  }

  const first = await attempt(path, payload, schema)
  if (first.ok || options.retries === 0 || !RETRYABLE_KINDS.has(first.error.kind)) return first
  return attempt(path, payload, schema)
}
