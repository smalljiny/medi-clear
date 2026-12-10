// /api/translate 요청·응답 계약(스펙 §3.1, 계획 S4·D7).
// 클라이언트(처리 흐름)와 서버(api/translate.ts)가 같이 쓰므로 zod와 src/domain/common.ts(LangSchema, zod만 가져옴)
// 말고는 가져오지 않는다
import { z } from 'zod'
import { LangSchema } from '../domain/common.ts'

/** 요청 한 번에 담는 문장 수 상한 */
export const TRANSLATE_MAX_ITEMS = 60

/** forward(한국어 원문) 문장 하나의 길이 상한(코드 포인트 기준) */
export const TRANSLATE_TEXT_MAX_LENGTH = 300

/**
 * back(번역문) 문장 하나의 길이 상한(코드 포인트 기준). 번역문은 원문보다 길어진다
 * (예시 세트 실측 최대 4.35배). 300자 원문의 번역문이 들어가도록 300 × 4 = 1,200으로 둔다
 */
export const TRANSLATE_BACK_TEXT_MAX_LENGTH = 1_200

/** 문장 id 길이 상한(코드 포인트 기준) */
export const TRANSLATE_ID_MAX_LENGTH = 64

/** 공백·제어 문자를 뺀 출력 가능 ASCII(0x21~0x7E)만으로 된 문자열 */
const PRINTABLE_ASCII = /^[\x21-\x7e]*$/

/** 코드 포인트 수. 이모지 같은 보조 평면 글자를 1자로 센다(parseTextContract.ts와 같은 방식) */
function codePointLength(text: string): number {
  return Array.from(text).length
}

/** 공백뿐이 아니고 1자 이상 max자 이하(코드 포인트)인 문자열. 공백뿐인 문장은 번역할 것이 없어 400이다 */
function boundedString(max: number) {
  return z.string().refine(
    (value) => {
      const length = codePointLength(value)
      return value.trim() !== '' && length >= 1 && length <= max
    },
    { message: 'length' },
  )
}

// 한글 음절·자모·호환 자모. 대상 언어(en·zh·vi·th)는 한글을 쓰지 않는다
const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/

/**
 * 한글이 든 글자인가. forward 번역문에 한글이 있으면 번역되지 않은 것으로 본다:
 * 그대로 쓰면 한국어 원문이 역번역 요청에 실리고 역번역 비교가 무력해진다(FR-07)
 */
export function containsHangul(text: string): boolean {
  return HANGUL.test(text)
}

/** 번역 방향: forward(한국어 → 환자 언어), back(환자 언어 → 한국어) */
export const TranslateDirectionSchema = z.enum(['forward', 'back'])
export type TranslateDirection = z.infer<typeof TranslateDirectionSchema>

/**
 * 처리 흐름이 만드는 `m:0`·`d:1`·`c:<code>` 같은 id. 공백 없는 출력 가능 ASCII만 받는다.
 * 1바이트 글자로 묶여 본문 바이트 상한(D4)의 항목당 여유 200바이트 안에 들어가고, 한국어 원문을 id에 실을 수 없다.
 * ASCII라 코드 포인트 수와 .length가 같아 기본 길이 검사로 충분하다
 */
const TranslateIdSchema = z.string().min(1).max(TRANSLATE_ID_MAX_LENGTH).regex(PRINTABLE_ASCII)

/** 번역 문장 하나 `{ id, text }`. text 상한은 방향마다 다르다 */
function translateItemSchema(textMaxLength: number) {
  return z.object({ id: TranslateIdSchema, text: boundedString(textMaxLength) })
}

/** 번역 문장 하나 `{ id, text }`(forward 기준. back은 text 상한만 다르다) */
export const TranslateItemSchema = translateItemSchema(TRANSLATE_TEXT_MAX_LENGTH)
export type TranslateItem = z.infer<typeof TranslateItemSchema>

/** 목록 안 id가 모두 다른지 */
function hasUniqueIds(items: readonly TranslateItem[]): boolean {
  return new Set(items.map((item) => item.id)).size === items.length
}

/** 한 방향의 요청 본문: 문장 1~60개, id 중복 없음, text는 그 방향의 상한 */
function requestSchemaFor<D extends TranslateDirection>(direction: D, textMaxLength: number) {
  return z.object({
    direction: z.literal(direction),
    lang: LangSchema,
    items: z
      .array(translateItemSchema(textMaxLength))
      .min(1)
      .max(TRANSLATE_MAX_ITEMS)
      .refine(hasUniqueIds, { message: 'duplicateId' }),
  })
}

/**
 * 요청 본문 `{ direction, lang, items }`. direction으로 갈라 text 상한을 정한다:
 * forward는 한국어 원문 300자, back은 번역문 1,200자
 */
export const TranslateRequestSchema = z.discriminatedUnion('direction', [
  requestSchemaFor('forward', TRANSLATE_TEXT_MAX_LENGTH),
  requestSchemaFor('back', TRANSLATE_BACK_TEXT_MAX_LENGTH),
])
export type TranslateRequest = z.infer<typeof TranslateRequestSchema>

/** 번역 결과 문장 하나 `{ id, text }`. 응답 계약과 서버의 모델 출력 스키마가 함께 쓴다 */
export const TranslateResultItemSchema = z.object({ id: z.string(), text: z.string() })

/**
 * 응답 본문 `{ items, failedIds }`. items는 번역된 문장, failedIds는 번역을 받지 못한 요청 id다.
 * 번역문은 원문보다 길어질 수 있어 응답 text에는 길이 상한을 두지 않는다
 */
export const TranslateResponseSchema = z.object({
  items: z.array(TranslateResultItemSchema),
  failedIds: z.array(z.string()),
})
export type TranslateResponse = z.infer<typeof TranslateResponseSchema>
