// /api/parse-text: 처방 글자를 약 표 행으로 옮기는 서버리스 함수(계획 G14).
// 요청 원문·모델 응답·키를 로그나 오류 응답에 남기지 않는다(console.* 호출 없음)
import {
  ParseTextRequestSchema,
  type ParseTextResponse,
  ParseTextResponseSchema,
} from '../src/prescription/parseTextContract.ts'

const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions'

/** 형식 오류일 때 다시 묻는 횟수(첫 요청 포함 최대 2번) */
const MAX_ATTEMPTS = 2

/** OpenAI 호출 한 번의 제한 시간. 업스트림이 멈춰도 함수가 플랫폼 최대 시간까지 매달리지 않게 한다 */
const OPENAI_TIMEOUT_MS = 20_000

// 오류 응답에는 일반 문구만 둔다(원문·키·환경 변수 이름 없음)
const MESSAGE_BAD_REQUEST = '요청 형식이 올바르지 않습니다.'
const MESSAGE_SERVER_CONFIG = '서버 설정 문제로 요청을 처리할 수 없습니다.'
const MESSAGE_AI_FAILED = '처방 글자를 해석하지 못했습니다. 잠시 후 다시 시도해 주세요.'

const SYSTEM_PROMPT = [
  '너는 처방전 글자에서 약 행을 찾아 JSON으로 옮기는 도구다.',
  '원문 글자를 그대로 옮기고 해석·계산하지 않는다.',
  '사용자 글은 줄마다 "번호: " 가 붙어 있다. 약이 적힌 줄마다 행 하나를 만들고 line에는 그 줄 번호를 넣는다.',
  '각 행의 칸: productName(약 이름), doseText(1회 투약량), unitText(단위), frequencyText(투약 횟수),',
  'daysText(투약 일수), usageText(용법). 원문에 없는 칸은 빼고, 숫자를 바꾸거나 단위를 환산하지 않는다.',
  '약이 아닌 줄은 행을 만들지 않는다.',
  '응답은 {"rows": [...]} 형식의 JSON 객체 하나만 낸다.',
].join('\n')

export interface ParseTextDeps {
  fetchImpl: typeof fetch
  env: Readonly<Record<string, string | undefined>>
}

type ParseTextHandler = (request: Request) => Promise<Response>

interface OpenAIConfig {
  apiKey: string
  model: string
}

/** 모델 호출 결과: 형식이 맞은 행, 형식 오류(다시 물을 수 있음), 업스트림 실패(다시 묻지 않음) */
type AttemptResult =
  | { kind: 'ok'; data: ParseTextResponse }
  | { kind: 'format' }
  | { kind: 'upstream' }

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function errorResponse(status: number, message: string): Response {
  return jsonResponse(status, { error: message })
}

/**
 * 줄마다 `n: ` 번호(1부터)를 붙인다. 모델이 돌려주는 line이 이 번호다.
 * 줄 나누기는 redact.ts와 같은 규칙(\r\n·\r·\n)을 쓴다
 */
function numberLines(text: string): string {
  return text
    .split(/\r\n|\r|\n/)
    .map((line, index) => `${index + 1}: ${line}`)
    .join('\n')
}

/** 요청 본문을 읽어 검증한다. JSON이 아니거나 스키마 밖이면 null */
async function readRequestText(request: Request): Promise<string | null> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return null
  }
  const parsed = ParseTextRequestSchema.safeParse(body)
  return parsed.success ? parsed.data.text : null
}

/** 비어 있지 않은 설정값만 돌려준다 */
function readConfig(env: ParseTextDeps['env']): OpenAIConfig | null {
  const apiKey = env.OPENAI_API_KEY
  const model = env.OPENAI_MODEL
  if (!apiKey || !model) return null
  return { apiKey, model }
}

/** Chat Completions 응답에서 content 문자열을 꺼내 응답 스키마로 검증한다 */
function parseCompletion(payload: unknown): ParseTextResponse | null {
  if (typeof payload !== 'object' || payload === null || !('choices' in payload)) return null
  const { choices } = payload
  if (!Array.isArray(choices)) return null
  const content: unknown = choices[0]?.message?.content
  if (typeof content !== 'string') return null
  let parsedContent: unknown
  try {
    parsedContent = JSON.parse(content)
  } catch {
    return null
  }
  const result = ParseTextResponseSchema.safeParse(parsedContent)
  return result.success ? result.data : null
}

async function requestRows(
  fetchImpl: typeof fetch,
  config: OpenAIConfig,
  requestBody: string,
): Promise<AttemptResult> {
  let response: Response
  try {
    response = await fetchImpl(OPENAI_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: requestBody,
      // 제한 시간을 넘기면 중단되어 아래 catch에서 업스트림 실패(502)가 된다
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    })
  } catch {
    return { kind: 'upstream' }
  }
  if (!response.ok) return { kind: 'upstream' }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return { kind: 'format' }
  }
  const data = parseCompletion(payload)
  return data ? { kind: 'ok', data } : { kind: 'format' }
}

export function createParseTextHandler(deps: ParseTextDeps): ParseTextHandler {
  return async (request) => {
    const text = await readRequestText(request)
    if (text === null) return errorResponse(400, MESSAGE_BAD_REQUEST)

    const config = readConfig(deps.env)
    if (!config) return errorResponse(500, MESSAGE_SERVER_CONFIG)

    const requestBody = JSON.stringify({
      model: config.model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: numberLines(text) },
      ],
    })

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const result = await requestRows(deps.fetchImpl, config, requestBody)
      if (result.kind === 'ok') return jsonResponse(200, result.data)
      // 업스트림 실패는 다시 묻지 않는다(자동 재시도는 후속 토픽 범위)
      if (result.kind === 'upstream') break
    }
    return errorResponse(502, MESSAGE_AI_FAILED)
  }
}

/** 배포용 진입점: 전역 fetch와 process.env를 쓴다 */
export async function POST(request: Request): Promise<Response> {
  return createParseTextHandler({ fetchImpl: globalThis.fetch, env: process.env })(request)
}
