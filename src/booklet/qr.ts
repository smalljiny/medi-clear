// QR 주소 압축·풀기(spec §3.1): 책자 페이로드를 lz-string으로 압축한 `/p/#` 주소와 QR SVG로 만들고,
// 환자 화면은 해시를 다시 페이로드로 푼다. 브라우저에서도 쓰므로 파일 시스템 모듈을 import하지 않는다
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string'
import { toString as toQrString } from 'qrcode'
import { type BookletPayload, BookletPayloadSchema } from './payload.ts'

/** QR 하나에 담는 약 개수 상한 */
export const MAX_MEDS = 7

/** 주소 UTF-8 바이트 상한: QR 버전 40·오류 정정 M의 바이트 모드 용량 */
export const MAX_URL_BYTES = 2331

/** 페이로드 형식 버전: 스키마의 `v` 리터럴 하나에서 가져온다 */
const PAYLOAD_VERSION = BookletPayloadSchema.shape.v.value

const utf8 = new TextEncoder()

export type EncodeQrResult =
  | { readonly ok: true; readonly url: string; readonly svg: string }
  | { readonly ok: false; readonly reason: 'tooManyMeds' | 'tooLong' | 'qrError' }

export type DecodePayloadResult =
  | { readonly ok: true; readonly payload: BookletPayload }
  | { readonly ok: false; readonly reason: 'decompress' | 'json' | 'schema' | 'version' }

/** 페이로드를 `${origin}/p/#<압축 문자열>` 주소와 QR SVG(레벨 M)로 만든다. origin은 끝에 `/`가 없는 값(`location.origin` 형식)이다 */
export async function encodeQr(payload: BookletPayload, origin: string): Promise<EncodeQrResult> {
  if (payload.meds.length > MAX_MEDS) return { ok: false, reason: 'tooManyMeds' }
  const url = `${origin}/p/#${compressToEncodedURIComponent(JSON.stringify(payload))}`
  if (utf8.encode(url).length > MAX_URL_BYTES) return { ok: false, reason: 'tooLong' }
  try {
    const svg = await toQrString(url, { type: 'svg', errorCorrectionLevel: 'M' })
    return { ok: true, url, svg }
  } catch {
    return { ok: false, reason: 'qrError' }
  }
}

/** 주소 해시(앞의 `#`은 있어도 없어도 된다)를 페이로드로 푼다 */
export function decodePayload(hash: string): DecodePayloadResult {
  const json = decompress(hash.startsWith('#') ? hash.slice(1) : hash)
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
