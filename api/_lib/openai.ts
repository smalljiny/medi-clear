// 서버 공통 OpenAI 호출 모듈: Responses API Structured Outputs(strict)를 부르고 Zod로 다시 검증한다.
// 형식 오류(거절·중단·파싱·검증 실패)는 1번 다시 요청하고, OpenAI 오류·연결 실패는 다시 요청하지 않는다.
// 시간 제한은 두지 않는다(함수 수명은 vercel.json maxDuration이 묶는다).
// 요청 본문·모델 응답·키를 로그에 남기지 않는다(console 출력 호출 없음)
import { z } from 'zod'

const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses'

/** 형식 오류일 때 시도하는 최대 횟수(첫 요청 + 재요청 1번) */
const MAX_ATTEMPTS = 2

/** strict 모드가 받지 않아 지우는 키워드. 길이 상한은 응답을 Zod로 다시 검증해 지킨다 */
const STRIPPED_KEYWORDS: ReadonlySet<string> = new Set(['minLength', 'maxLength'])

/**
 * strict 모드가 받는 키워드(허용 목록). 이 밖의 키워드(oneOf·prefixItems·default 등)가 나오면
 * 변환 시점에 예외를 던진다. 실행 중 OpenAI 400(재요청 없는 업스트림 실패)으로 늦게 드러나지 않게 한다
 */
const SUPPORTED_KEYWORDS: ReadonlySet<string> = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'anyOf',
  'enum',
  'const',
  '$ref',
  '$defs',
  'description',
  'pattern',
  'format',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
])

export interface OpenAIConfig {
  apiKey: string
  model: string
}

export interface CallStructuredParams<T> {
  schema: z.ZodType<T>
  name: string
  system: string
  user: string
  /** 출력 토큰 상한(Responses API max_output_tokens). 넘으면 incomplete가 되어 형식 오류로 1번 다시 요청한다 */
  maxOutputTokens?: number
}

export interface CallStructuredDeps {
  fetchImpl: typeof fetch
  config: OpenAIConfig
}

export type CallStructuredResult<T> = { ok: true; data: T } | { ok: false }

type JsonSchemaNode = Record<string, unknown>

/** 호출 한 번의 결과: 형식이 맞은 데이터, 형식 오류(다시 물을 수 있음), 업스트림 실패(다시 묻지 않음) */
type AttemptResult<T> = { kind: 'ok'; data: T } | { kind: 'format' } | { kind: 'upstream' }

const FORMAT_ERROR = { kind: 'format' } as const
const UPSTREAM_ERROR = { kind: 'upstream' } as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 비어 있지 않은 설정값만 돌려준다. 키·모델 중 하나라도 비면 null */
export function readOpenAIConfig(
  env: Readonly<Record<string, string | undefined>>,
): OpenAIConfig | null {
  const apiKey = env.OPENAI_API_KEY
  const model = env.OPENAI_MODEL
  if (!apiKey || !model) return null
  return { apiKey, model }
}

/** object 노드가 strict 조건(additionalProperties: false, 모든 속성 required)을 지키는지 */
function assertStrictObject(node: JsonSchemaNode): void {
  if (node.additionalProperties !== false) {
    throw new Error('strict 스키마의 object는 additionalProperties: false여야 합니다.')
  }
  const properties = isRecord(node.properties) ? node.properties : {}
  const required = Array.isArray(node.required) ? node.required : []
  const missing = Object.keys(properties).filter((key) => !required.includes(key))
  if (missing.length > 0) {
    throw new Error(`strict 스키마의 모든 속성은 required여야 합니다: ${missing.join(', ')}`)
  }
}

/**
 * 스키마 노드 하나를 strict용으로 고친다. z.toJSONSchema의 override가 노드마다 한 번 부른다
 * (const·enum 같은 데이터 값에는 부르지 않는다). override는 Zod가 막 만든 노드를 제자리에서
 * 고치는 계약이라 여기서만 변경을 쓴다
 */
function strictifyNode(node: JsonSchemaNode): void {
  for (const keyword of STRIPPED_KEYWORDS) delete node[keyword]
  const unsupported = Object.keys(node).filter((key) => !SUPPORTED_KEYWORDS.has(key))
  if (unsupported.length > 0) {
    throw new Error(`strict 스키마가 지원하지 않는 키워드입니다: ${unsupported.join(', ')}`)
  }
  if (node.type === 'object') assertStrictObject(node)
}

/**
 * Zod 스키마를 Structured Outputs strict용 JSON Schema로 바꾼다.
 * 최상위 $schema와 minLength·maxLength를 지우고, 모든 object가 strict 조건을 지키는지 확인한다.
 * optional 필드, oneOf·prefixItems 같은 지원하지 않는 키워드처럼 조건을 어기면 예외를 던진다
 * (모델 출력 스키마는 nullable과 anyOf를 쓴다)
 */
export function toStrictJsonSchema(schema: z.ZodType): JsonSchemaNode {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => strictifyNode(jsonSchema),
  })
  return rest
}

/** message 항목의 content 조각들 */
function messageParts(output: readonly unknown[]): Record<string, unknown>[] {
  return output.flatMap((item) =>
    isRecord(item) && item.type === 'message' && Array.isArray(item.content)
      ? item.content.filter(isRecord)
      : [],
  )
}

/**
 * Responses API 응답에서 output_text를 꺼낸다. 완료가 아니거나(incomplete·failed 등)
 * 어디든 거절 조각이 있거나 output_text가 없으면 null(형식 오류로 다시 요청)
 */
function extractOutputText(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  if (payload.status !== undefined && payload.status !== 'completed') return null
  const { output } = payload
  if (!Array.isArray(output)) return null
  const parts = messageParts(output)
  if (parts.some((part) => part.type === 'refusal')) return null
  const text = parts.find((part) => part.type === 'output_text' && typeof part.text === 'string')
  return typeof text?.text === 'string' ? text.text : null
}

/** output_text를 JSON으로 읽어 지우기 전 Zod 스키마 전체로 검증한다 */
function parseOutput<T>(payload: unknown, schema: z.ZodType<T>): AttemptResult<T> {
  const text = extractOutputText(payload)
  if (text === null) return FORMAT_ERROR
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return FORMAT_ERROR
  }
  const result = schema.safeParse(parsed)
  return result.success ? { kind: 'ok', data: result.data } : FORMAT_ERROR
}

async function requestOnce<T>(
  schema: z.ZodType<T>,
  requestBody: string,
  deps: CallStructuredDeps,
): Promise<AttemptResult<T>> {
  let response: Response
  try {
    response = await deps.fetchImpl(OPENAI_RESPONSES_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${deps.config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: requestBody,
    })
  } catch {
    return UPSTREAM_ERROR
  }
  if (!response.ok) {
    // 본문을 버려 연결을 풀로 돌려준다(다음 호출이 새 TLS 연결을 열지 않게)
    await response.body?.cancel().catch(() => undefined)
    return UPSTREAM_ERROR
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch (error) {
    // JSON 문법 오류만 형식 오류(재요청)다. 본문을 읽다 난 중단·연결 끊김은 업스트림 실패다
    return error instanceof SyntaxError ? FORMAT_ERROR : UPSTREAM_ERROR
  }
  return parseOutput(payload, schema)
}

/**
 * 구조화 출력을 요청한다. 형식 오류면 1번 다시 요청하고, 그래도 안 되면 { ok: false }.
 * 스키마가 strict 조건을 어기면(프로그래머 오류) 요청 전에 예외를 던진다(toStrictJsonSchema)
 */
export async function callStructured<T>(
  params: CallStructuredParams<T>,
  deps: CallStructuredDeps,
): Promise<CallStructuredResult<T>> {
  const requestBody = JSON.stringify({
    model: deps.config.model,
    // Responses API는 기본으로 응답을 보관한다. 의료 메모가 OpenAI 쪽에 남지 않게 끈다
    store: false,
    // 값이 없으면 필드를 보내지 않는다(JSON.stringify가 undefined 속성을 뺀다)
    max_output_tokens: params.maxOutputTokens,
    input: [
      { role: 'system', content: params.system },
      { role: 'user', content: params.user },
    ],
    text: {
      format: {
        type: 'json_schema',
        name: params.name,
        strict: true,
        schema: toStrictJsonSchema(params.schema),
      },
    },
  })

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const result = await requestOnce(params.schema, requestBody, deps)
    if (result.kind === 'ok') return { ok: true, data: result.data }
    if (result.kind === 'upstream') return { ok: false }
  }
  return { ok: false }
}
