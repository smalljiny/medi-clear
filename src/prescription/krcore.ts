// KR Core(FHIR R4) 처방 파일 → 약 표. AI·네트워크 없이 코드로만 읽는다(PRD FR-03).
// 규칙은 원본 스펙 §3.4 매핑표·입력 파일 계약과 계획 G3~G11을 따른다.
// Patient·subject는 읽지 않는다(스키마에도 두지 않는다)
import { z } from 'zod'
import { PositiveIntSchema } from '../domain/common'
import { type Medication, MedicationSchema } from '../domain/medication'
import { lookupIngredient } from '../phrases'
import { buildFreeText, isIrregularDosage } from './irregular'
import { whenToSlots } from './timing'
import { unitCodeFromQuantity } from './units'

export type KrCoreErrorReason = 'invalidStructure' | 'invalidMedication'

export interface KrCoreItemError {
  /** 문서 순서로 센 MedicationRequest의 0부터 인덱스 */
  readonly index: number
  readonly reason: KrCoreErrorReason
}

export type ParseKrCoreResult =
  | {
      readonly ok: true
      readonly meds: Medication[]
      readonly errors: KrCoreItemError[]
      readonly sourceText: string
    }
  | { readonly ok: false; readonly reason: 'notJson' | 'noMedicationRequest' }

const INGREDIENT_URL =
  'http://www.hl7korea.or.kr/fhir/krcore/StructureDefinition/krcore-medicationIngredient'
const ATC_SYSTEM = 'http://www.whocc.no/atc'
const HIRA_EDI_SYSTEM = 'http://www.hl7korea.or.kr/CodeSystem/hira-edi-medication'

// 읽는 필드만 느슨하게 검사한다(z.looseObject = 모르는 필드 통과). 타입이 틀리면 그 항목은 invalidStructure
const CodingSchema = z.looseObject({
  system: z.string().optional(),
  code: z.string().optional(),
  display: z.string().optional(),
})
const ExtensionSchema = z.looseObject({
  url: z.string().optional(),
  valueCodeableConcept: z.unknown().optional(),
})
const CodeableConceptSchema = z.looseObject({
  text: z.string().optional(),
  coding: z.array(CodingSchema).optional(),
  extension: z.array(ExtensionSchema).optional(),
})
type CodeableConcept = z.infer<typeof CodeableConceptSchema>

const QuantitySchema = z.looseObject({
  value: z.number().optional(),
  unit: z.string().optional(),
  code: z.string().optional(),
})
const DosageSchema = z.looseObject({
  text: z.string().optional(),
  timing: z
    .looseObject({
      repeat: z
        .looseObject({
          frequency: z.number().optional(),
          period: z.number().optional(),
          periodUnit: z.string().optional(),
          when: z.array(z.string()).optional(),
          timeOfDay: z.array(z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
  doseAndRate: z
    .array(
      z.looseObject({
        doseQuantity: QuantitySchema.optional(),
        doseRange: z
          .looseObject({ low: QuantitySchema.optional(), high: QuantitySchema.optional() })
          .optional(),
      }),
    )
    .optional(),
  asNeededBoolean: z.boolean().optional(),
  asNeededCodeableConcept: z.unknown().optional(),
})
type Dosage = z.infer<typeof DosageSchema>

const MedicationRequestSchema = z.looseObject({
  medicationCodeableConcept: CodeableConceptSchema.optional(),
  medicationReference: z.looseObject({ reference: z.string().optional() }).optional(),
  contained: z.array(z.unknown()).optional(),
  extension: z.array(ExtensionSchema).optional(),
  dosageInstruction: z.array(DosageSchema).optional(),
  dispenseRequest: z.looseObject({ expectedSupplyDuration: QuantitySchema.optional() }).optional(),
})
type MedicationRequest = z.infer<typeof MedicationRequestSchema>

const MedicationResourceSchema = z.looseObject({
  resourceType: z.literal('Medication'),
  code: CodeableConceptSchema.optional(),
  ingredient: z
    .array(z.looseObject({ itemCodeableConcept: CodeableConceptSchema.optional() }))
    .optional(),
})
type MedicationResource = z.infer<typeof MedicationResourceSchema>

const ResourceHeaderSchema = z.looseObject({
  resourceType: z.string().optional(),
  id: z.string().optional(),
})
// fullUrl 타입이 틀리면 fullUrl만 버리고 리소스는 남긴다(MedicationRequest 인덱스가 밀리지 않게, G8)
const BundleEntrySchema = z.looseObject({
  fullUrl: z.string().optional().catch(undefined),
  resource: z.unknown(),
})

// 결과 sourceText용: 구조 검사에 실패한 항목에서도 문자열 text만 골라 읽는다(G11)
const DosageListSchema = z.looseObject({ dosageInstruction: z.array(z.unknown()) })
const DosageTextSchema = z.looseObject({ text: z.string() })

type Entry = z.infer<typeof BundleEntrySchema>

/** 문자열이면 JSON으로 읽고, 객체(배열 아님)만 받는다 */
function toObject(json: unknown): Record<string, unknown> | undefined {
  let value = json
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return undefined
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return Object.fromEntries(Object.entries(value))
}

function resourceType(resource: unknown): string | undefined {
  const header = ResourceHeaderSchema.safeParse(resource)
  return header.success ? header.data.resourceType : undefined
}

/** 최상위가 MedicationRequest면 그 하나, Bundle이면 entry 목록. 그 밖은 빈 목록 */
function collectEntries(root: Record<string, unknown>): Entry[] {
  const type = resourceType(root)
  if (type === 'MedicationRequest') return [{ resource: root }]
  if (type !== 'Bundle' || !Array.isArray(root.entry)) return []
  return root.entry.flatMap((raw): Entry[] => {
    const entry = BundleEntrySchema.safeParse(raw)
    return entry.success ? [entry.data] : []
  })
}

/** 참조를 파일 안에서 찾는다(G9). 찾지 못하거나 Medication이 아니면 undefined */
function resolveMedication(
  request: MedicationRequest,
  entries: readonly Entry[],
): MedicationResource | undefined {
  const reference = request.medicationReference?.reference
  if (reference === undefined) return undefined
  const target = findReferenced(reference, request.contained ?? [], entries)
  const parsed = MedicationResourceSchema.safeParse(target)
  return parsed.success ? parsed.data : undefined
}

function findReferenced(
  reference: string,
  contained: readonly unknown[],
  entries: readonly Entry[],
): unknown {
  const hasId = (resource: unknown, type: string | undefined, id: string) => {
    const header = ResourceHeaderSchema.safeParse(resource)
    return (
      header.success &&
      header.data.id === id &&
      (type === undefined || header.data.resourceType === type)
    )
  }
  if (reference.startsWith('#')) {
    return contained.find((resource) => hasId(resource, undefined, reference.slice(1)))
  }
  const local = /^Medication\/([^/]+)$/.exec(reference)
  if (local?.[1] !== undefined) {
    const id = local[1]
    return entries.find((entry) => hasId(entry.resource, 'Medication', id))?.resource
  }
  return entries.find((entry) => entry.fullUrl === reference)?.resource
}

function nonBlank(text: string | undefined): string | undefined {
  const trimmed = text?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

function conceptName(concept: CodeableConcept | undefined): string | undefined {
  return (
    nonBlank(concept?.text) ??
    concept?.coding?.map((c) => nonBlank(c.display)).find((name) => name !== undefined)
  )
}

/** 해당 코드 체계의 첫 코드(공백뿐인 코드는 건너뜀) */
function codeOf(concept: CodeableConcept | undefined, system: string): string | undefined {
  return concept?.coding
    ?.filter((c) => c.system === system)
    .map((c) => nonBlank(c.code))
    .find((code) => code !== undefined)
}

/** 제품명 출처 순서(G9). 이름이 전혀 없으면 HIRA EDI 코드, 그마저 없으면 빈 글자 */
function productName(request: MedicationRequest, medication: MedicationResource | undefined) {
  const direct = request.medicationCodeableConcept
  const name = conceptName(direct) ?? conceptName(medication?.code)
  if (name !== undefined) return name
  const code = codeOf(direct, HIRA_EDI_SYSTEM) ?? codeOf(medication?.code, HIRA_EDI_SYSTEM)
  return code === undefined ? '' : `EDI ${code}`
}

/** 성분 확장 목록의 값. 다른 URL 확장은 성분 항목이 아니다 */
type Extension = z.infer<typeof ExtensionSchema>

function extensionItems(extensions: readonly Extension[] | undefined) {
  return (extensions ?? [])
    .filter((ext) => ext.url === INGREDIENT_URL)
    .map((ext) => CodeableConceptSchema.safeParse(ext.valueCodeableConcept).data)
}

/** 성분 항목이 하나라도 있는 첫 위치의 목록(G10) */
function ingredientItems(
  request: MedicationRequest,
  medication: MedicationResource | undefined,
): (CodeableConcept | undefined)[] {
  const locations = [
    extensionItems(request.medicationCodeableConcept?.extension),
    extensionItems(request.extension),
    (medication?.ingredient ?? []).map((item) => item.itemCodeableConcept),
  ]
  return locations.find((items) => items.length > 0) ?? []
}

/** 성분이 정확히 1개이고 ATC 코드가 사전 항목과 같을 때만 그 코드(G10) */
function ingredientCode(
  row: Medication,
  items: readonly (CodeableConcept | undefined)[],
): string | undefined {
  if (items.length !== 1) return undefined
  const candidate = codeOf(items[0], ATC_SYSTEM)
  if (candidate === undefined) return undefined
  const found = lookupIngredient({ ...row, ingredientCode: candidate })
  return found.found && found.entry.atc === candidate ? candidate : undefined
}

function isPositive(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0
}

/** 1 이상 정수(MedicationSchema의 frequency·days와 같은 규칙) */
function isPositiveInt(value: number | undefined): value is number {
  return PositiveIntSchema.safeParse(value).success
}

/**
 * 하루 횟수(G4). periodUnit d이고 period가 1이거나 없을 때만.
 * 1 이상 정수가 아니면 비운다(1회량·일수와 같게, 범위 판정은 검사 엔진 Y1·Y2, G2)
 */
function dailyFrequency(dosage: Dosage | undefined): number | undefined {
  const repeat = dosage?.timing?.repeat
  if (repeat?.periodUnit !== 'd') return undefined
  if (repeat.period !== undefined && repeat.period !== 1) return undefined
  return isPositiveInt(repeat.frequency) ? repeat.frequency : undefined
}

/** 투약일수(G5). code가 d(code가 없거나 공백뿐이면 unit이 d)이고 1 이상 정수일 때만 */
function supplyDays(request: MedicationRequest): number | undefined {
  const duration = request.dispenseRequest?.expectedSupplyDuration
  const unit = nonBlank(duration?.code) ?? duration?.unit
  const value = duration?.value
  return unit === 'd' && isPositiveInt(value) ? value : undefined
}

/**
 * 용법 원문 목록(공백뿐인 text 제외). 구조 검사와 무관하게 원본에서 문자열 text만 읽어
 * invalidStructure 항목의 원문도 결과 sourceText에 남긴다(G11)
 */
function dosageTexts(raw: unknown): readonly string[] {
  const list = DosageListSchema.safeParse(raw)
  if (!list.success) return []
  return list.data.dosageInstruction.flatMap((item) => {
    const dosage = DosageTextSchema.safeParse(item)
    return dosage.success && nonBlank(dosage.data.text) !== undefined ? [dosage.data.text] : []
  })
}

/** 필요시(asNeeded*) 용법인지. JSON null은 값이 없는 것으로 본다 */
function isAsNeeded(dosage: Dosage): boolean {
  return dosage.asNeededBoolean === true || dosage.asNeededCodeableConcept != null
}

/**
 * 자유 용법 행의 freeText. buildFreeText는 irregular 행에만 부른다(정규 처방에 «1일 n회»가 붙지 않게).
 * 필요시인데 원문이 없으면 주기 문장이 필요시 뜻을 잃으므로 비운다(검사 엔진 Y1)
 */
function irregularFreeText(first: Dosage, joined: string | undefined): string | undefined {
  if (joined === undefined && isAsNeeded(first)) return undefined
  return buildFreeText({ ...first, text: joined })
}

/** undefined 값 필드를 빼고 행을 만든다(MedicationSchema의 optional 필드 모양) */
function compact(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined))
}

/** 용법 필드(G4~G7). 1회량은 doseAndRate[0]만, 값은 첫 dosageInstruction으로 만든다 */
function dosageFields(request: MedicationRequest, texts: readonly string[]) {
  const first = request.dosageInstruction?.[0]
  const joined = texts.length > 0 ? texts.join('\n') : undefined
  // 자유 용법 낱말(H3)은 첫 항목만이 아니라 모든 dosageInstruction 원문을 이은 글자에서 찾는다
  const irregular = first !== undefined && isIrregularDosage({ ...first, text: joined })
  const frequency = dailyFrequency(first)
  const quantity = first?.doseAndRate?.[0]?.doseQuantity
  const repeat = first?.timing?.repeat
  const timing = irregular
    ? { slots: [], slotsDefaulted: false }
    : whenToSlots(repeat?.when, frequency, { hasTimeOfDay: (repeat?.timeOfDay ?? []).length > 0 })
  const freeText = irregular && first !== undefined ? irregularFreeText(first, joined) : undefined
  return {
    dose: isPositive(quantity?.value) ? quantity.value : undefined,
    unitCode: quantity === undefined ? undefined : unitCodeFromQuantity(quantity),
    frequency,
    ...timing,
    irregular,
    freeText,
    sourceText: joined,
  }
}

type RowOutcome = { readonly med: Medication } | { readonly reason: KrCoreErrorReason }

/** MedicationRequest 하나 → 약 표 행 또는 실패 이유 */
function toRow(
  raw: unknown,
  entries: readonly Entry[],
): RowOutcome & { readonly texts: readonly string[] } {
  const texts = dosageTexts(raw)
  const parsed = MedicationRequestSchema.safeParse(raw)
  if (!parsed.success) return { reason: 'invalidStructure', texts }
  const request = parsed.data
  const medication = resolveMedication(request, entries)
  const draft = compact({
    productName: productName(request, medication),
    ...dosageFields(request, texts),
    days: supplyDays(request),
    confirmed: false,
    manualFields: [],
    source: 'krcore',
  })
  // 위 필드는 모두 걸러 만들므로 지금 입력으로는 실패하지 않는다. 스키마가 바뀔 때를 대비한 방어선
  const checked = MedicationSchema.safeParse(draft)
  if (!checked.success) return { reason: 'invalidMedication', texts }
  const code = ingredientCode(checked.data, ingredientItems(request, medication))
  const med = code === undefined ? checked.data : { ...checked.data, ingredientCode: code }
  return { med, texts }
}

/**
 * KR Core JSON(MedicationRequest 하나 또는 Bundle)을 약 표로 바꾼다(G8).
 * 문자열이면 JSON으로 읽는다. 입력을 바꾸지 않는다
 */
export function parseKrCore(json: unknown): ParseKrCoreResult {
  const root = toObject(json)
  if (root === undefined) return { ok: false, reason: 'notJson' }
  const entries = collectEntries(root)
  const requests = entries.filter((entry) => resourceType(entry.resource) === 'MedicationRequest')
  if (requests.length === 0) return { ok: false, reason: 'noMedicationRequest' }

  const outcomes = requests.map((entry) => toRow(entry.resource, entries))
  const meds = outcomes.flatMap((outcome) => ('med' in outcome ? [outcome.med] : []))
  const errors = outcomes.flatMap((outcome, index) =>
    'reason' in outcome ? [{ index, reason: outcome.reason }] : [],
  )
  const sourceText = outcomes.flatMap((outcome) => outcome.texts).join('\n')
  return { ok: true, meds, errors, sourceText }
}
