// 책자 페이로드(spec §3.1): 확인을 마친 검사 상태를 책자·QR·환자 화면이 함께 쓰는 형태로 바꾼다.
// 환자 이름은 넣지 않는다. 브라우저에서도 쓰므로 파일 시스템 모듈을 import하지 않는다
import { z } from 'zod'
import type { CheckState } from '../check/index.ts'
import { isBlank } from '../check/state.ts'
import {
  BookletInputSchema,
  LangSchema,
  type Medication,
  MedicationSchema,
  type Section,
  SectionSchema,
  type Sentence,
  SlotSchema,
} from '../domain/index.ts'
import { lookupIngredient } from '../phrases/index.ts'

const input = BookletInputSchema.shape

// 번역문: toPayload가 거르는 기준(isBlank)과 같은 기준으로 빈 문자열·공백뿐인 문자열을 거부한다
const TranslatedTextSchema = z.string().refine((text) => !isBlank(text))

// 문장 항목: 검수 문장은 코드만, 자유 문장은 번역문과 AI 번역 여부
const ItemSchema = z.discriminatedUnion('k', [
  z.strictObject({ k: z.literal('p'), code: z.string() }),
  z.strictObject({ k: z.literal('f'), text: TranslatedTextSchema, ai: z.boolean() }),
])
export type PayloadItem = z.infer<typeof ItemSchema>

const PayloadSectionSchema = z.strictObject({
  section: SectionSchema,
  items: z.array(ItemSchema),
})

// 약 식별자: 사전 등재면 ATC, 미등재면 제품명
const MedIdSchema = z.union([
  z.strictObject({ atc: z.string() }),
  z.strictObject({ name: z.string() }),
])
export type PayloadMedId = z.infer<typeof MedIdSchema>

// 정상 약: 용량·단위·횟수·칸·일수가 모두 있다
const RegularMedSchema = MedicationSchema.pick({
  dose: true,
  unitCode: true,
  frequency: true,
  slots: true,
  days: true,
})
  .required()
  // 복용 칸도 모르는 키를 지우지 않고 거부한다(도메인 SlotSchema는 그대로 둔다)
  .extend({
    id: MedIdSchema,
    irregular: z.literal(false),
    slots: z.array(z.strictObject(SlotSchema.shape)),
  })
  .strict()

// 자유 용법 약(또는 값이 빠진 정상 약): 이름과 선택적 자유 용법 번역문
const IrregularMedSchema = z.strictObject({
  id: MedIdSchema,
  irregular: z.literal(true),
  text: TranslatedTextSchema.optional(),
  ai: z.boolean().optional(),
})

const PayloadMedSchema = z.discriminatedUnion('irregular', [RegularMedSchema, IrregularMedSchema])
export type PayloadMed = z.infer<typeof PayloadMedSchema>

export const BookletPayloadSchema = z.strictObject({
  v: z.literal(1),
  lang: LangSchema,
  dischargeDate: input.dischargeDate,
  wardPhone: input.wardPhone,
  // 다음 진료도 모르는 키를 거부한다(도메인 입력 스키마는 그대로 둔다)
  nextVisit: z.strictObject(input.nextVisit.unwrap().shape).optional(),
  sections: z.array(PayloadSectionSchema),
  meds: z.array(PayloadMedSchema),
  // 응급 카드용 한국어 원문(번역하지 않는다)
  emergency: z.strictObject({ procedures: input.procedures, allergies: input.allergies }),
})
export type BookletPayload = z.infer<typeof BookletPayloadSchema>

// 책자 항목 순서
const SECTION_ORDER: readonly Section[] = SectionSchema.options

/** 확인을 마친 검사 상태를 책자 페이로드로 바꾼다. 입력을 바꾸지 않는다 */
export function toPayload(state: CheckState): BookletPayload {
  const { input: bookletInput } = state
  const removedIds = new Set(state.removed.map((entry) => entry.id))
  const kept = state.sentences.filter((sentence) => !removedIds.has(sentence.id))
  return {
    v: 1,
    lang: bookletInput.lang,
    dischargeDate: bookletInput.dischargeDate,
    wardPhone: bookletInput.wardPhone,
    ...(bookletInput.nextVisit === undefined ? {} : { nextVisit: { ...bookletInput.nextVisit } }),
    sections: toSections(kept),
    meds: bookletInput.meds.map((med, medIndex) => toMed(med, freeMedSentence(kept, medIndex))),
    emergency: {
      // 비었거나 공백뿐인 값은 응급 카드에 빈 줄이 되지 않게 넣지 않는다
      ...(isBlank(bookletInput.procedures) ? {} : { procedures: bookletInput.procedures }),
      ...(isBlank(bookletInput.allergies) ? {} : { allergies: bookletInput.allergies }),
    },
  }
}

// 처방 근거가 아닌 문장을 항목 순서로 묶는다. 문장이 없는 항목은 넣지 않는다
function toSections(kept: readonly Sentence[]): BookletPayload['sections'] {
  const educational = kept.filter((sentence) => sentence.evidence.type !== 'prescription')
  return SECTION_ORDER.flatMap((section) => {
    const items = educational.filter((s) => s.section === section).flatMap(toItem)
    return items.length === 0 ? [] : [{ section, items }]
  })
}

// 문장 하나를 항목으로 바꾼다. 용량 문장은 환자 쪽에서 meds로 다시 만들므로 넣지 않는다.
// 번역문이 없는 free 문장(Y5를 확인만 하고 넘긴 경우)·코드 없는 phrase 문장은 빈 줄이 되지 않게 넣지 않는다
function toItem(sentence: Sentence): PayloadItem[] {
  if (sentence.kind === 'phrase') {
    return sentence.code === undefined ? [] : [{ k: 'p', code: sentence.code }]
  }
  if (sentence.kind === 'free') {
    const text = sentence.translated
    return isBlank(text) ? [] : [{ k: 'f', text, ai: sentence.aiTranslated }]
  }
  // kind === 'dose': 처방 근거가 아닌 용량 문장(실제로는 생기지 않는 방어 분기)
  return []
}

// 약 표 행에서 나온 자유 용법 문장(빼지 않은 것)
function freeMedSentence(kept: readonly Sentence[], medIndex: number): Sentence | undefined {
  return kept.find(
    (s) =>
      s.kind === 'free' && s.evidence.type === 'prescription' && s.evidence.medIndex === medIndex,
  )
}

function medId(med: Medication): PayloadMedId {
  const found = lookupIngredient(med)
  return found.found ? { atc: found.entry.atc } : { name: med.productName }
}

// 정상 약은 값이 모두 있을 때만 시간표 형태로 넣고, 빠진 값이 있으면 이름만 남긴다(변경표 C-18)
function toMed(med: Medication, sentence: Sentence | undefined): PayloadMed {
  const id = medId(med)
  const { dose, unitCode, frequency, days } = med
  if (!med.irregular) {
    const missing =
      dose === undefined || unitCode === undefined || frequency === undefined || days === undefined
    if (missing) return { id, irregular: true }
    return {
      id,
      irregular: false,
      dose,
      unitCode,
      frequency,
      slots: med.slots.map((slot) => ({ ...slot })),
      days,
    }
  }
  // 번역문이 없거나 공백뿐이면 이름만 보인다
  const text = sentence?.translated
  if (sentence === undefined || isBlank(text)) return { id, irregular: true }
  return { id, irregular: true, text, ai: sentence.aiTranslated }
}
