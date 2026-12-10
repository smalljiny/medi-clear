// 해시 풀기(spec §3.1): 환자 화면이 `/p/#` 해시를 책자 페이로드로 푼다.
// 환자 진입점은 QR을 만들지 않으므로 QR 인코더(qrcode)를 끌어오지 않게 qr.ts와 나눈다
import { decompressFromEncodedURIComponent } from 'lz-string'
import { type BookletPayload, BookletPayloadSchema } from './payload.ts'

/** 주소 UTF-8 바이트 상한: QR 버전 40·오류 정정 M의 바이트 모드 용량 */
export const MAX_URL_BYTES = 2331

/** 페이로드 형식 버전: 스키마의 `v` 리터럴 하나에서 가져온다 */
export const PAYLOAD_VERSION = BookletPayloadSchema.shape.v.value

export type DecodePayloadResult =
  | { readonly ok: true; readonly payload: BookletPayload }
  | { readonly ok: false; readonly reason: 'decompress' | 'json' | 'schema' | 'version' }

/** 주소 해시(앞의 `#`은 있어도 없어도 된다)를 페이로드로 푼다 */
export function decodePayload(hash: string): DecodePayloadResult {
  const compressed = hash.startsWith('#') ? hash.slice(1) : hash
  // 정상 QR 주소는 상한 안이다. 위조 링크의 거대한 해시를 동기로 풀면 탭이 멈출 수 있어 풀기 전에 거른다
  if (compressed.length > MAX_URL_BYTES) return { ok: false, reason: 'decompress' }
  const json = decompress(compressed)
  if (json === undefined) return { ok: false, reason: 'decompress' }
  const parsed = parseJson(json)
  if (!parsed.ok) return { ok: false, reason: 'json' }
  // 버전 검사는 스키마 검사보다 먼저: 다른 버전의 페이로드는 키 구성이 달라도 version으로 알린다
  if (hasOtherVersion(parsed.value)) return { ok: false, reason: 'version' }
  const result = BookletPayloadSchema.safeParse(parsed.value)
  return result.success ? { ok: true, payload: result.data } : { ok: false, reason: 'schema' }
}

// 압축 해제. 풀리지 않거나(null) 빈 결과·예외면 undefined
function decompress(compressed: string): string | undefined {
  try {
    const json = decompressFromEncodedURIComponent(compressed)
    return json === null || json === '' ? undefined : json
  } catch {
    return undefined
  }
}

function parseJson(json: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(json) }
  } catch {
    return { ok: false }
  }
}

// JSON에서 온 객체라 `v`는 자기 키다. `v` 키가 있는 객체인데 값이 현재 버전이 아닌가(`v`가 없으면 스키마 검사에 맡긴다)
function hasOtherVersion(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'v' in value &&
    value.v !== PAYLOAD_VERSION
  )
}
