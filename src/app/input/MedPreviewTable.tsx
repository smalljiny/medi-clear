// 처방에서 읽은 약 표를 입력 화면에서 미리 보여 준다(읽기 전용)
import type { Medication, Slot } from '../../domain/index.ts'
import { formatDecimal } from '../../phrases/formatNumber.ts'
import { loadedParts } from '../../phrases/load.ts'
import { SLOT_KEYS } from '../../phrases/schema.ts'
import { strings } from '../strings.ko.ts'

const t = strings.medTable

type Lookup = Readonly<Record<string, string>>
const NO_LABELS: Lookup = {}

// 검증을 통과한 ko 언어 파일만 쓴다(깨졌으면 코드를 그대로 보인다). 확인 화면 약 표 편집기도 쓴다
export function koLabels(): { units: Lookup; slots: Lookup; meals: Lookup } {
  const ko = loadedParts().languages.ko
  return ko === undefined
    ? { units: NO_LABELS, slots: NO_LABELS, meals: NO_LABELS }
    : { units: ko.units, slots: ko.slots, meals: ko.meals }
}

/** 언어 파일 표에서 코드의 한국어 이름을 찾는다. 없으면 코드 그대로 */
export function label(table: Lookup, code: string): string {
  return Object.hasOwn(table, code) ? (table[code] ?? code) : code
}

function formatDose(med: Medication): string {
  if (med.dose === undefined) return med.freeText ?? t.empty
  const unit = med.unitCode === undefined ? '' : label(koLabels().units, med.unitCode)
  return `${formatDecimal(med.dose)}${unit}`
}

function formatSlot(slot: Slot): string {
  const labels = koLabels()
  const name = label(labels.slots, slot.slot)
  return slot.mealCode === undefined ? name : `${name} ${label(labels.meals, slot.mealCode)}`
}

function formatSlots(slots: readonly Slot[]): string {
  return slots.length === 0
    ? t.empty
    : [...slots]
        // 책자 복용 문장과 같은 시점 순서로 보인다
        .sort((a, b) => SLOT_KEYS.indexOf(a.slot) - SLOT_KEYS.indexOf(b.slot))
        .map(formatSlot)
        .join(', ')
}

/** 약 한 행의 표시 칸(약 이름·1회 양·하루 횟수·복용 시점·일수). 확인 화면 약 표도 같은 칸을 쓴다 */
export function medCells(med: Medication): string[] {
  return [
    med.productName,
    formatDose(med),
    med.frequency === undefined ? t.empty : t.frequencyValue(med.frequency),
    formatSlots(med.slots),
    med.days === undefined ? t.empty : t.daysValue(med.days),
  ]
}

const HEADERS = [t.product, t.dose, t.frequency, t.slots, t.days]

export interface MedPreviewTableProps {
  readonly meds: readonly Medication[]
}

export function MedPreviewTable({ meds }: MedPreviewTableProps) {
  if (meds.length === 0) return null
  return (
    <table className="med-preview">
      <caption>{t.caption}</caption>
      <thead>
        <tr>
          {HEADERS.map((header) => (
            <th key={header} scope="col">
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {meds.map((med, index) => (
          // 약 표는 순서만으로 구분된다(같은 약이 두 번 나올 수 있다)
          // biome-ignore lint/suspicious/noArrayIndexKey: 행 식별자가 없다
          <tr key={index}>
            {medCells(med).map((text, col) => (
              <td key={HEADERS[col]}>{text}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
