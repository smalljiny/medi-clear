// 의료진 화면 e2e용 /api/* mock. fixtures/api·fixtures/prescriptions 응답을 실제 서버 응답 모양으로 돌려준다
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page, Request, Route } from '@playwright/test'

const ROOT = join(import.meta.dirname, '..', '..', '..')

/** 예시 세트 id(fixtures/api/organize/exNN.json) */
export type ExampleId = `ex${'01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10'}`

/**
 * 엔드포인트 응답 방식.
 * - 'ok': 픽스처로 200 응답
 * - { status }: 그 HTTP 상태로 오류 응답(예 429)
 * - 'hang': 응답하지 않는다(시간 초과 시험)
 * - 'abort': 연결을 끊는다(network 오류 시험)
 */
export type MockBehavior = 'ok' | { status: number } | 'hang' | 'abort'

export interface MockApiOptions {
  example: ExampleId
  organize?: MockBehavior
  translate?: MockBehavior
  parseText?: MockBehavior
  /** 정리 응답 본문을 이 값으로 바꾼다(검사 규칙이 걸리는 응답을 만들 때). 없으면 픽스처 */
  organizeBody?: unknown
  /** 번역 픽스처에 있어도 실패(failedIds)로 돌려줄 문장 id(실패 문장 [다시 시도] 시험용) */
  translateFailIds?: readonly string[]
}

interface TextItem {
  id: string
  text: string
}

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(join(ROOT, relativePath), 'utf8'))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextItem(value: unknown): value is TextItem {
  return isRecord(value) && typeof value.id === 'string' && typeof value.text === 'string'
}

function readItems(value: unknown): TextItem[] {
  if (!isRecord(value) || !Array.isArray(value.items)) return []
  return value.items.filter(isTextItem)
}

/** 요청 본문 JSON. JSON이 아니면 undefined(400으로 응답해 원인을 드러낸다) */
function readRequestJson(request: Request): unknown {
  try {
    return request.postDataJSON()
  } catch {
    return undefined
  }
}

/** 예시 세트의 환자 언어(fixtures/examples/<ex>/clean.json input.lang) */
function exampleLang(example: ExampleId): string {
  const clean = readJson(`fixtures/examples/${example}/clean.json`)
  const input = isRecord(clean) && isRecord(clean.input) ? clean.input : undefined
  if (typeof input?.lang !== 'string')
    throw new Error(`${example}/clean.json: input.lang not found`)
  return input.lang
}

/** 정리 응답: 픽스처는 모델 출력 `{ sentences }`이고 서버 응답과 모양이 같다 */
export function organizeBody(example: ExampleId): unknown {
  return readJson(`fixtures/api/organize/${example}.json`)
}

/**
 * 번역 응답: 요청 direction의 픽스처에서 요청 items의 id만 골라 `{ items, failedIds }`로 돌려준다.
 * 묶음이 나뉘어도 각 요청에 맞는 문장만 간다. 요청 lang이 예시 언어와 다르면 다른 언어 번역문을
 * 조용히 돌려주지 않도록 예외를 던진다
 */
function translateBody(
  example: ExampleId,
  requestBody: unknown,
  forcedFailIds: ReadonlySet<string> = new Set(),
): unknown {
  const lang = isRecord(requestBody) ? requestBody.lang : undefined
  const expected = exampleLang(example)
  if (lang !== expected) {
    throw new Error(`mockApi ${example}: translate lang ${String(lang)} != ${expected}`)
  }
  const direction = isRecord(requestBody) && requestBody.direction === 'back' ? 'back' : 'forward'
  const fixture = readItems(readJson(`fixtures/api/translate/${example}.${direction}.json`))
  const textById = new Map(
    fixture.filter((item) => !forcedFailIds.has(item.id)).map((item) => [item.id, item.text]),
  )
  const requested = readItems(requestBody)
  const items = requested.flatMap(({ id }) => {
    const text = textById.get(id)
    return text === undefined ? [] : [{ id, text }]
  })
  const failedIds = requested.filter(({ id }) => !textById.has(id)).map(({ id }) => id)
  return { items, failedIds }
}

/**
 * 처방 글자 읽기 응답: 픽스처는 OpenAI Responses 원문이다. 그 출력 글자(JSON)의 rows에서
 * null 칸을 뺀 `{ rows }`가 서버 응답이다(api/parse-text.ts toResponse와 같은 변환)
 */
function parseTextBody(): unknown {
  const raw = readJson('fixtures/prescriptions/parse-text.mock.json')
  const output = isRecord(raw) && Array.isArray(raw.output) ? raw.output : []
  // 서버(api/_lib/openai.ts)처럼 message 항목의 output_text를 고른다
  const message = output.find((item) => isRecord(item) && item.type === 'message')
  const content = isRecord(message) && Array.isArray(message.content) ? message.content : []
  const part = content.find((item) => isRecord(item) && item.type === 'output_text')
  if (!isRecord(part) || typeof part.text !== 'string') {
    throw new Error('parse-text fixture: output_text not found')
  }
  const parsed: unknown = JSON.parse(part.text)
  const rows = isRecord(parsed) && Array.isArray(parsed.rows) ? parsed.rows : []
  return {
    rows: rows
      .filter(isRecord)
      .map((row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null))),
  }
}

/**
 * 응답 방식대로 route를 끝낸다. 'hang'이면 아무것도 하지 않아 요청이 열린 채로 남는다.
 * 'ok'인데 요청 본문이 JSON이 아니면 400으로 응답한다
 */
async function respond(
  route: Route,
  behavior: MockBehavior,
  body: (requestBody: unknown) => unknown,
): Promise<void> {
  if (behavior === 'hang') return
  if (behavior === 'abort') {
    await route.abort()
    return
  }
  if (behavior === 'ok') {
    const requestBody = readRequestJson(route.request())
    if (requestBody === undefined) {
      await route.fulfill({ status: 400, json: { error: 'mockApi: request body is not JSON' } })
      return
    }
    await route.fulfill({ status: 200, json: body(requestBody) })
    return
  }
  await route.fulfill({ status: behavior.status, json: { error: 'mocked' } })
}

/**
 * /api/organize·/api/translate·/api/parse-text를 픽스처 응답으로 가로챈다.
 * 다시 부르면 나중 route가 먼저 처리하므로 시험 도중 응답을 바꿀 수 있다
 */
export async function mockApi(page: Page, options: MockApiOptions): Promise<void> {
  const { example, organize = 'ok', translate = 'ok', parseText = 'ok' } = options
  const forcedFailIds = new Set(options.translateFailIds ?? [])
  await page.route('**/api/organize', (route) =>
    respond(route, organize, () =>
      'organizeBody' in options ? options.organizeBody : organizeBody(example),
    ),
  )
  await page.route('**/api/translate', (route) =>
    respond(route, translate, (requestBody) => translateBody(example, requestBody, forcedFailIds)),
  )
  await page.route('**/api/parse-text', (route) => respond(route, parseText, parseTextBody))
}
