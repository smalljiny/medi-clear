import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { errorResponse, isSameOriginRequest, jsonResponse, readJsonBody } from './request.ts'

const URL_BASE = 'http://localhost/api/test'
const MAX = 100
const Schema = z.object({ text: z.string() })

function requestWithHeaders(headers: Record<string, string>): Request {
  return new Request(URL_BASE, { method: 'POST', headers, body: '{}' })
}

/** 조각으로 흘려 보내는 요청(headers로 Content-Length를 거짓으로 줄 수 있음) */
function streamingRequest(chunks: string[], headers: Record<string, string> = {}): Request {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Request(URL_BASE, {
    method: 'POST',
    headers,
    body: stream,
    duplex: 'half',
  } as RequestInit)
}

function bodyRequest(body: string, headers: Record<string, string> = {}): Request {
  return new Request(URL_BASE, { method: 'POST', headers, body })
}

/** 정확히 n바이트인 `{"text":"aaa…"}` 본문 */
function bodyOfBytes(n: number): string {
  const wrapper = '{"text":""}'.length
  return JSON.stringify({ text: 'a'.repeat(n - wrapper) })
}

describe('isSameOriginRequest', () => {
  it.each([
    ['same-origin', true],
    ['none', true],
    ['cross-site', false],
    ['same-site', false],
  ])('decides by Sec-Fetch-Site %s → %s', (site, expected) => {
    expect(isSameOriginRequest(requestWithHeaders({ 'Sec-Fetch-Site': site }))).toBe(expected)
  })

  it('ignores Origin when Sec-Fetch-Site is present', () => {
    const allowed = requestWithHeaders({
      'Sec-Fetch-Site': 'same-origin',
      Origin: 'https://evil.example',
    })
    const blocked = requestWithHeaders({
      'Sec-Fetch-Site': 'cross-site',
      Origin: 'http://localhost',
    })
    expect(isSameOriginRequest(allowed)).toBe(true)
    expect(isSameOriginRequest(blocked)).toBe(false)
  })

  it('accepts a request without Sec-Fetch-Site and Origin', () => {
    expect(isSameOriginRequest(requestWithHeaders({}))).toBe(true)
  })

  it.each([
    ['URL host (scheme ignored)', { Origin: 'https://localhost' }, true],
    ['Host header', { Origin: 'https://app.example', Host: 'app.example' }, true],
    [
      'first X-Forwarded-Host entry, case-insensitive',
      { Origin: 'https://App.Example', 'X-Forwarded-Host': 'app.example, proxy.internal' },
      true,
    ],
    [
      'X-Forwarded-Host over Host',
      { Origin: 'https://app.example', Host: 'app.example', 'X-Forwarded-Host': 'other.example' },
      false,
    ],
    ['another host', { Origin: 'https://evil.example' }, false],
    ['another port', { Origin: 'http://localhost:8080' }, false],
    ['opaque null origin', { Origin: 'null' }, false],
    ['not a URL', { Origin: 'not a url' }, false],
  ])('compares Origin with %s', (_name, headers, expected) => {
    expect(isSameOriginRequest(requestWithHeaders(headers))).toBe(expected)
  })
})

describe('readJsonBody', () => {
  it('returns ok with schema-parsed data', async () => {
    const result = await readJsonBody(bodyRequest('{"text":"가"}'), MAX, Schema)
    expect(result).toEqual({ kind: 'ok', data: { text: '가' } })
  })

  it('accepts a body of exactly maxBytes', async () => {
    const body = bodyOfBytes(MAX)
    expect(new TextEncoder().encode(body).byteLength).toBe(MAX)
    const result = await readJsonBody(bodyRequest(body), MAX, Schema)
    expect(result.kind).toBe('ok')
  })

  it('returns tooLarge for a body of maxBytes + 1', async () => {
    const result = await readJsonBody(bodyRequest(bodyOfBytes(MAX + 1)), MAX, Schema)
    expect(result).toEqual({ kind: 'tooLarge' })
  })

  it('returns tooLarge when Content-Length declares over the cap', async () => {
    const request = bodyRequest('{"text":"a"}', { 'Content-Length': String(MAX + 1) })
    expect(await readJsonBody(request, MAX, Schema)).toEqual({ kind: 'tooLarge' })
  })

  it('returns tooLarge when a streamed body without Content-Length exceeds the cap', async () => {
    const half = 'a'.repeat(MAX / 2)
    const request = streamingRequest(['{"text":"', half, half, '"}'])
    expect(await readJsonBody(request, MAX, Schema)).toEqual({ kind: 'tooLarge' })
  })

  it('returns tooLarge when Content-Length understates a streamed body', async () => {
    const request = streamingRequest(['{"text":"', 'a'.repeat(MAX), '"}'], {
      'Content-Length': '10',
    })
    expect(await readJsonBody(request, MAX, Schema)).toEqual({ kind: 'tooLarge' })
  })

  it('accepts a streamed body under the cap and decodes split multibyte characters', async () => {
    const bytes = new TextEncoder().encode('{"text":"가나"}')
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // '가'의 3바이트를 둘로 나눠 보낸다
        controller.enqueue(bytes.slice(0, 10))
        controller.enqueue(bytes.slice(10))
        controller.close()
      },
    })
    const request = new Request(URL_BASE, {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as RequestInit)
    expect(await readJsonBody(request, MAX, Schema)).toEqual({
      kind: 'ok',
      data: { text: '가나' },
    })
  })

  it('returns invalid for a non-JSON body', async () => {
    expect(await readJsonBody(bodyRequest('{not json'), MAX, Schema)).toEqual({ kind: 'invalid' })
  })

  it.each([
    ['null', 'null'],
    ['array', '["a"]'],
    ['wrong type', '{"text":1}'],
    ['missing field', '{"note":"a"}'],
  ])('returns invalid for a body outside the schema (%s)', async (_name, body) => {
    expect(await readJsonBody(bodyRequest(body), MAX, Schema)).toEqual({ kind: 'invalid' })
  })

  it('returns invalid for a request without a body', async () => {
    const request = new Request(URL_BASE, { method: 'POST' })
    expect(await readJsonBody(request, MAX, Schema)).toEqual({ kind: 'invalid' })
  })

  it('returns invalid when reading the body fails midway', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('aborted'))
      },
    })
    const request = new Request(URL_BASE, {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as RequestInit)
    expect(await readJsonBody(request, MAX, Schema)).toEqual({ kind: 'invalid' })
  })
})

describe('jsonResponse and errorResponse', () => {
  it('serializes a JSON body with status and content type', async () => {
    const response = jsonResponse(200, { rows: [] })
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    expect(await response.json()).toEqual({ rows: [] })
  })

  it('wraps a message as { error }', async () => {
    const response = errorResponse(403, '허용되지 않은 요청입니다.')
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: '허용되지 않은 요청입니다.' })
  })
})
