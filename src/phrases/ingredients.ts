// 성분명 사전(스펙 §3.3)의 스키마·검증과 성분 조회(R8).
// 공개 데이터 경로에서 쓰이므로 어떤 입력에도 예외를 내지 않고 결과 값으로만 알린다(R6).
import { z } from 'zod'
import ingredientsJson from '../data/ingredients.json'
import type { Medication } from '../domain/medication'
import type { Lang5 } from './schema'

/** 정적 데이터 오류 항목. loadPhrases 결과의 errors에 그대로 쓰인다(R7) */
export interface PhraseDataIssue {
  readonly lang: Lang5 | 'ingredients'
  readonly path: string
  readonly message: string
}

const ATC_PATTERN = /^[A-Z]\d{2}[A-Z]{2}\d{2}$/
const ATC_MESSAGE = 'ATC 5단계 형식이 아님'

/** 제품명이 `"EDI <코드>"`이면 코드를 잡는다(원본 스펙 §3.4) */
export const EDI_PRODUCT_NAME = /^EDI\s+(\S+)$/

/** 모든 공백을 지우고 NFC로 맞춘다 */
export function normalizeProductName(s: string): string {
  return s.replace(/\s+/g, '').normalize('NFC')
}

const NonEmptyText = z.string().refine((s) => s.trim() !== '', '빈 값')
const AtcSchema = z.string().regex(ATC_PATTERN, ATC_MESSAGE)

export const IngredientEntrySchema = z
  .object({
    atc: AtcSchema,
    aliases: z
      .object({
        productNames: z.array(NonEmptyText).min(1),
        ediCodes: z.array(NonEmptyText),
      })
      .strict(),
    names: z
      .object({
        ko: NonEmptyText,
        inn: NonEmptyText,
        innZh: NonEmptyText,
      })
      .strict(),
  })
  .strict()
export type IngredientEntry = z.infer<typeof IngredientEntrySchema>

type Dictionary = Readonly<Record<string, IngredientEntry>>
type AliasField = 'productNames' | 'ediCodes'

// 별칭 비교 기준: 제품명은 정규화 후, EDI 코드는 문자 그대로
const NORMALIZE: Readonly<Record<AliasField, (s: string) => string>> = {
  productNames: normalizeProductName,
  ediCodes: (s) => s,
}

interface AliasIssue {
  readonly path: (string | number)[]
  readonly message: string
}

// 별칭 하나가 이미 다른 항목에 있으면 그 위치를 오류로 남긴다
function collectDuplicates(dict: Dictionary, field: AliasField): AliasIssue[] {
  const owner = new Map<string, string>()
  return Object.entries(dict).flatMap(([key, value]) =>
    value.aliases[field].flatMap((alias, index) => {
      const normalized = NORMALIZE[field](alias)
      const first = owner.get(normalized)
      if (first === undefined) owner.set(normalized, key)
      if (first === undefined || first === key) return []
      return [{ path: [key, 'aliases', field, index], message: `${first} 항목과 중복된 별칭` }]
    }),
  )
}

function dictionaryIssues(dict: Dictionary): AliasIssue[] {
  const keyMismatch = Object.entries(dict)
    .filter(([key, value]) => key !== value.atc)
    .map(([key]) => ({ path: [key, 'atc'], message: '사전 키와 atc가 다름' }))
  return [
    ...keyMismatch,
    ...collectDuplicates(dict, 'productNames'),
    ...collectDuplicates(dict, 'ediCodes'),
  ]
}

export const IngredientDictionarySchema = z
  .record(z.string(), IngredientEntrySchema)
  .superRefine((dict, ctx) => {
    for (const issue of dictionaryIssues(dict)) {
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message })
    }
  })
export type IngredientDictionary = z.infer<typeof IngredientDictionarySchema>

/** 검증된 사전과 검증 때 한 번 만든 조회 색인 */
export interface IngredientIndex {
  readonly entries: IngredientDictionary
  /** 정규화 제품명 → ATC */
  readonly byProductName: ReadonlyMap<string, string>
  /** EDI 코드 → ATC */
  readonly byEdiCode: ReadonlyMap<string, string>
}

export type IngredientValidation =
  | { readonly ok: true; readonly dict: IngredientIndex }
  | { readonly ok: false; readonly errors: readonly PhraseDataIssue[] }

export type IngredientLookupResult =
  | { found: true; entry: IngredientEntry }
  | { found: false; ingredientUnknown: true; displayName: string }

function buildIndex(entries: IngredientDictionary): IngredientIndex {
  const pairs = (field: AliasField) =>
    new Map(
      Object.entries(entries).flatMap(([atc, value]) =>
        value.aliases[field].map((alias) => [NORMALIZE[field](alias), atc] as const),
      ),
    )
  return { entries, byProductName: pairs('productNames'), byEdiCode: pairs('ediCodes') }
}

// 사전 키는 원본 객체의 자체 키로 직접 검사한다.
// Zod record는 JSON.parse가 만든 자체 키 "__proto__"를 건너뛰므로 키 판정을 맡기지 않는다
function keyIssues(raw: unknown): PhraseDataIssue[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return []
  return Object.keys(raw)
    .filter((key) => !ATC_PATTERN.test(key))
    .map((key) => ({ lang: 'ingredients' as const, path: key, message: ATC_MESSAGE }))
}

/** 사전을 검증해 색인을 만들거나, 위반을 점 경로 오류 목록으로 돌려준다 */
export function validateIngredients(raw: unknown): IngredientValidation {
  const keyErrors = keyIssues(raw)
  const parsed = IngredientDictionarySchema.safeParse(raw)
  if (parsed.success) {
    return keyErrors.length === 0
      ? { ok: true, dict: buildIndex(parsed.data) }
      : { ok: false, errors: keyErrors }
  }
  const errors = parsed.error.issues.flatMap((issue) => {
    const parent = issue.path.map(String)
    const paths =
      issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [...parent, key]) : [parent]
    return paths.map((parts) => ({
      lang: 'ingredients' as const,
      path: parts.join('.'),
      message: issue.message,
    }))
  })
  return { ok: false, errors: [...keyErrors, ...errors] }
}

// R8 순서: ATC 키 → "EDI <코드>"(형식이면 여기서 끝) → 정규화 제품명 완전 일치
function findAtc(dict: IngredientIndex, med: Medication): string | undefined {
  const code = med.ingredientCode
  if (code !== undefined && Object.hasOwn(dict.entries, code)) return code
  const ediCode = EDI_PRODUCT_NAME.exec(med.productName)?.[1]
  if (ediCode !== undefined) return dict.byEdiCode.get(ediCode)
  return dict.byProductName.get(normalizeProductName(med.productName))
}

/** 주어진 사전에서 약의 성분을 찾는다(순수 함수) */
export function lookupIngredientIn(dict: IngredientIndex, med: Medication): IngredientLookupResult {
  const atc = findAtc(dict, med)
  const entry = atc === undefined ? undefined : dict.entries[atc]
  if (entry) return { found: true, entry }
  return { found: false, ingredientUnknown: true, displayName: med.productName }
}

let loaded: IngredientIndex | undefined

// 번들된 사전을 처음 쓸 때 한 번 검증한다. 깨졌으면 빈 사전으로 본다(R6 방어 동작)
function bundledIndex(): IngredientIndex {
  if (loaded === undefined) {
    const result = validateIngredients(ingredientsJson)
    loaded = result.ok ? result.dict : buildIndex({})
  }
  return loaded
}

/** 번들된 성분명 사전에서 약의 성분을 찾는다 */
export function lookupIngredient(med: Medication): IngredientLookupResult {
  return lookupIngredientIn(bundledIndex(), med)
}
