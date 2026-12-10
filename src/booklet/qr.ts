// QR 주소 만들기(spec §3.1): 책자 페이로드를 lz-string으로 압축한 `/p/#` 주소와 QR SVG로 만든다.
// 해시 풀기는 qrDecode.ts. 브라우저에서도 쓰므로 파일 시스템 모듈을 import하지 않는다
import { compressToEncodedURIComponent } from 'lz-string'
import { toString as toQrString } from 'qrcode'
import type { BookletPayload } from './payload.ts'
import { MAX_URL_BYTES } from './qrDecode.ts'

// 해시 풀기는 qrDecode.ts에 있다(환자 번들이 qrcode를 끌어오지 않게). 기존 import 경로를 위해 다시 내보낸다
export { type DecodePayloadResult, decodePayload, MAX_URL_BYTES } from './qrDecode.ts'

/** QR 하나에 담는 약 개수 상한 */
export const MAX_MEDS = 7

const utf8 = new TextEncoder()

export type EncodeQrResult =
  | { readonly ok: true; readonly url: string; readonly svg: string }
  | { readonly ok: false; readonly reason: 'tooManyMeds' | 'tooLong' | 'qrError' }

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
