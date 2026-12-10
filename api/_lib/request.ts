// 서버 공통 요청 보호: 출처 검사(403), 본문 바이트 상한(413), JSON·스키마 검증(400).
// 바이트 상한과 스키마를 인자로 받아 여러 API가 같이 쓴다. JSON·오류 응답 도우미도 함께 둔다.
// 요청 원문을 로그나 응답에 남기지 않는다(console 출력 호출 없음)
import type { z } from 'zod'

/** 받아들이는 Sec-Fetch-Site 값. 같은 출처 요청과 사용자가 직접 연 요청만 허용한다 */
const ALLOWED_FETCH_SITES: ReadonlySet<string> = new Set(['same-origin', 'none'])

/** 요청 본문 읽기 결과: 검증된 데이터, 상한 초과(413), 형식 오류(400) */
export type ReadJsonBodyResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'tooLarge' }
  | { kind: 'invalid' }

const TOO_LARGE = { kind: 'tooLarge' } as const
const INVALID = { kind: 'invalid' } as const

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

/** 오류 응답. 일반 문구만 담는다(원문·키·환경 변수 이름 없음) */
export function errorResponse(status: number, message: string): Response {
  return jsonResponse(status, { error: message })
}

/** 요청이 도착한 호스트(소문자). X-Forwarded-Host 첫 항목 → Host 헤더 → URL 호스트 순서 */
function requestHost(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const host = request.headers.get('host')?.trim()
  return (forwarded || host || new URL(request.url).host).toLowerCase()
}

/** Origin 헤더의 호스트(소문자). URL로 읽지 못하거나 opaque(«null»)면 undefined */
function originHost(origin: string): string | undefined {
  try {
    const host = new URL(origin).host
    return host === '' ? undefined : host.toLowerCase()
  } catch {
    return undefined
  }
}

/**
 * 같은 출처 요청인지 본다.
 * Sec-Fetch-Site가 있으면 그것만으로 정한다(same-origin·none만 통과).
 * 없을 때만 Origin 호스트를 요청 호스트와 비교한다. scheme은 보지 않는다
 * (TLS를 끝내는 프록시 뒤에서는 request.url이 http라 정상 요청을 막게 된다).
 * 둘 다 없는 요청(서버 간 호출·테스트)은 통과시킨다
 */
export function isSameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site')
  if (fetchSite !== null) return ALLOWED_FETCH_SITES.has(fetchSite)
  const origin = request.headers.get('origin')
  if (origin === null) return true
  const host = originHost(origin)
  return host !== undefined && host === requestHost(request)
}

/** Content-Length가 상한을 넘는다고 밝혔는지. 없거나 숫자가 아니면 읽으면서 센다 */
function declaresTooLarge(request: Request, maxBytes: number): boolean {
  const declared = Number(request.headers.get('content-length'))
  return Number.isFinite(declared) && declared > maxBytes
}

/**
 * 본문을 바이트 수를 세며 글자로 읽는다. 상한을 넘는 순간 읽기를 멈추고 null을 돌려준다.
 * Content-Length가 없거나 실제보다 작아도 이 누적 검사로 막는다
 */
async function readBodyText(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<string | null> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let received = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    received += value.byteLength
    if (received > maxBytes) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** JSON 글자를 읽어 스키마로 검증한다 */
function parseJson<T>(raw: string, schema: z.ZodType<T>): ReadJsonBodyResult<T> {
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return INVALID
  }
  const parsed = schema.safeParse(body)
  return parsed.success ? { kind: 'ok', data: parsed.data } : INVALID
}

/** 요청 본문을 바이트 상한 안에서 읽어 JSON·스키마를 검증한다 */
export async function readJsonBody<T>(
  request: Request,
  maxBytes: number,
  schema: z.ZodType<T>,
): Promise<ReadJsonBodyResult<T>> {
  if (declaresTooLarge(request, maxBytes)) return TOO_LARGE
  if (request.body === null) return INVALID
  let raw: string | null
  try {
    raw = await readBodyText(request.body, maxBytes)
  } catch {
    return INVALID
  }
  if (raw === null) return TOO_LARGE
  return parseJson(raw, schema)
}
