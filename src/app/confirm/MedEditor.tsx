// 약 표 행 [고치기] 편집기: 제품명·1회량·단위(units 키)·횟수·시간 칸·식사(meals 키)·일수·용법 문장.
// 저장하면 값이 실제로 바뀐 필드만 넘긴다(바뀐 것이 없으면 취소와 같다). Esc·[취소]는 바꾼 것을 버린다
import { type KeyboardEvent, type Ref, useEffect, useId, useRef, useState } from 'react'
import type { z } from 'zod'
import type { MedFieldsSchema } from '../../check/state.ts'
import {
  type Medication,
  MedicationSchema,
  PositiveIntSchema,
  type Slot,
  type SlotName,
} from '../../domain/index.ts'
import { MEAL_CODES, SLOT_KEYS, UNIT_CODES } from '../../phrases/schema.ts'
import { koLabels, label } from '../input/MedPreviewTable.tsx'
import { strings } from '../strings.ko.ts'

const text = strings.medConfirm
// 약 표와 같은 칸 이름(약 이름·1회 양·하루 횟수·복용 시점·일수)
const columns = strings.medTable

/** recheck med 변경의 필드(바뀐 필드만 담는다) */
export type MedFields = z.infer<typeof MedFieldsSchema>

interface MedEditorProps {
  readonly med: Medication
  readonly busy: boolean
  readonly onSave: (fields: MedFields) => void
  readonly onCancel: () => void
}

/** 시간 칸 하나의 편집 값(식사 ''는 식사 기준 없음) */
interface SlotForm {
  readonly on: boolean
  readonly meal: string
}

/** 편집 칸의 원시 문자열 값 */
interface MedForm {
  readonly productName: string
  readonly dose: string
  readonly unitCode: string
  readonly frequency: string
  readonly slots: Readonly<Record<SlotName, SlotForm>>
  readonly days: string
  readonly freeText: string
}

function numberText(value: number | undefined): string {
  return value === undefined ? '' : String(value)
}

function formOf(med: Medication): MedForm {
  const slotOf = (name: SlotName): SlotForm => {
    const found = med.slots.find((slot) => slot.slot === name)
    return { on: found !== undefined, meal: found?.mealCode ?? '' }
  }
  return {
    productName: med.productName,
    dose: numberText(med.dose),
    unitCode: med.unitCode ?? '',
    frequency: numberText(med.frequency),
    slots: Object.fromEntries(SLOT_KEYS.map((name) => [name, slotOf(name)])) as Record<
      SlotName,
      SlotForm
    >,
    days: numberText(med.days),
    freeText: med.freeText ?? '',
  }
}

// 시간 칸 하나(식사 ''·undefined는 식사 기준 없음). 두 쪽이 같은 모양을 만들어야 비교가 맞는다
function slotEntry(name: SlotName, meal: string | undefined): Slot {
  return meal === undefined || meal === '' ? { slot: name } : { slot: name, mealCode: meal }
}

// 시간 칸 목록을 SLOT_KEYS 순서·같은 모양으로 맞춘다(순서·빈 식사 차이를 바뀐 것으로 보지 않게)
function normalizeSlots(slots: readonly Slot[]): Slot[] {
  return SLOT_KEYS.flatMap((name) => {
    const found = slots.find((slot) => slot.slot === name)
    return found === undefined ? [] : [slotEntry(name, found.mealCode)]
  })
}

function slotsOf(form: MedForm): Slot[] {
  return SLOT_KEYS.flatMap((name) => {
    const { on, meal } = form.slots[name]
    return on ? [slotEntry(name, meal)] : []
  })
}

type NumberCheck =
  | { readonly ok: true; readonly value: number | undefined }
  | { readonly ok: false }

// 10진 표기만 받는다(Number()가 받는 0x10·1e1·+2 같은 꼴은 막는다). 범위는 도메인 스키마가 판정한다
const DECIMAL = /^\d+(\.\d+)?$/
const INTEGER = /^\d+$/
const DOSE_SCHEMA = MedicationSchema.shape.dose.unwrap()

// 빈 칸은 고치지 않은 것(undefined)으로 본다
function parseNumber(raw: string, integer: boolean): NumberCheck {
  const trimmed = raw.trim()
  if (trimmed === '') return { ok: true, value: undefined }
  if (!(integer ? INTEGER : DECIMAL).test(trimmed)) return { ok: false }
  const value = Number(trimmed)
  const valid = (integer ? PositiveIntSchema : DOSE_SCHEMA).safeParse(value).success
  return valid ? { ok: true, value } : { ok: false }
}

// 값이 있고(undefined는 고치지 않은 것) 지금 값과 다른가(시간 칸 배열은 내용으로 비교한다)
function changed(value: unknown, current: unknown): boolean {
  return value !== undefined && JSON.stringify(value) !== JSON.stringify(current)
}

// 올바르고 지금 값과 다른 수만 돌려준다(그 밖은 고치지 않은 것)
function changedNumber(check: NumberCheck, current: number | undefined): number | undefined {
  return check.ok && changed(check.value, current) ? check.value : undefined
}

/** 편집 값을 바뀐 필드와 오류 문구로 바꾼다 */
export function parseMedForm(
  form: MedForm,
  med: Medication,
): { fields: MedFields; errors: string[] } {
  const doseCheck = parseNumber(form.dose, false)
  const frequencyCheck = parseNumber(form.frequency, true)
  const daysCheck = parseNumber(form.days, true)
  const errors = [
    ...(form.productName.trim() === '' ? [text.productEmpty] : []),
    ...(doseCheck.ok ? [] : [text.invalidNumber(columns.dose)]),
    ...(frequencyCheck.ok ? [] : [text.invalidInteger(columns.frequency)]),
    ...(daysCheck.ok ? [] : [text.invalidInteger(columns.days)]),
  ]
  const dose = changedNumber(doseCheck, med.dose)
  const frequency = changedNumber(frequencyCheck, med.frequency)
  const days = changedNumber(daysCheck, med.days)
  const unitCode = form.unitCode === '' ? undefined : form.unitCode
  const slots = slotsOf(form)
  const freeText = form.freeText
  const fields: MedFields = {
    ...(changed(form.productName, med.productName) ? { productName: form.productName } : {}),
    ...(dose !== undefined ? { dose } : {}),
    ...(changed(unitCode, med.unitCode) ? { unitCode } : {}),
    ...(frequency !== undefined ? { frequency } : {}),
    ...(changed(slots, normalizeSlots(med.slots)) ? { slots } : {}),
    ...(days !== undefined ? { days } : {}),
    // 용법 문장은 자유 용법 약에서만 책자 문장이 된다(recheck regenerate). 정기 약은 넘기지 않는다
    ...(med.irregular && changed(freeText, med.freeText ?? '') ? { freeText } : {}),
  }
  return { fields, errors }
}

// 선택 목록: 정해진 코드에 지금 값이 목록 밖 코드면 그것도 더한다(지금 값을 잃지 않게)
function codeOptions(codes: readonly string[], current: string): string[] {
  return current === '' || codes.includes(current) ? [...codes] : [...codes, current]
}

function CodeSelect({
  name,
  value,
  codes,
  labels,
  disabled = false,
  onChange,
}: {
  readonly name: string
  readonly value: string
  readonly codes: readonly string[]
  readonly labels: Readonly<Record<string, string>>
  readonly disabled?: boolean
  readonly onChange: (value: string) => void
}) {
  return (
    <select
      aria-label={name}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{text.none}</option>
      {codeOptions(codes, value).map((code) => (
        <option key={code} value={code}>
          {label(labels, code)}
        </option>
      ))}
    </select>
  )
}

function TextField({
  name,
  value,
  onChange,
  inputRef,
}: {
  readonly name: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly inputRef?: Ref<HTMLInputElement>
}) {
  return (
    <label className="med-editor__field">
      {name}
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

export function MedEditor({ med, busy, onSave, onCancel }: MedEditorProps) {
  const [form, setForm] = useState(() => formOf(med))
  const productRef = useRef<HTMLInputElement>(null)
  const errorsId = useId()
  const labels = koLabels()
  // 열리면 첫 칸으로 포커스를 옮긴다(키보드로 [고치기]를 눌러도 바로 고칠 수 있게)
  useEffect(() => {
    productRef.current?.focus()
  }, [])
  const { fields, errors } = parseMedForm(form, med)
  const set = (patch: Partial<MedForm>) => setForm((previous) => ({ ...previous, ...patch }))
  const setSlot = (name: SlotName, patch: Partial<SlotForm>) =>
    setForm((previous) => ({
      ...previous,
      slots: { ...previous.slots, [name]: { ...previous.slots[name], ...patch } },
    }))

  const save = () => (Object.keys(fields).length === 0 ? onCancel() : onSave(fields))

  // Esc는 편집 취소(바깥 행 키 처리로 올라가지 않게 막는다)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onCancel()
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc를 편집기 안 모든 칸에서 받으려고 감싼다
    <div className="med-editor" onKeyDown={onKeyDown}>
      <TextField
        name={columns.product}
        value={form.productName}
        inputRef={productRef}
        onChange={(productName) => set({ productName })}
      />
      <TextField name={columns.dose} value={form.dose} onChange={(dose) => set({ dose })} />
      <CodeSelect
        name={text.unit}
        value={form.unitCode}
        codes={UNIT_CODES}
        labels={labels.units}
        onChange={(unitCode) => set({ unitCode })}
      />
      <TextField
        name={columns.frequency}
        value={form.frequency}
        onChange={(frequency) => set({ frequency })}
      />
      <fieldset className="med-editor__slots">
        <legend>{columns.slots}</legend>
        {SLOT_KEYS.map((name) => {
          const slotName = label(labels.slots, name)
          const slot = form.slots[name]
          return (
            <span key={name} className="med-editor__slot">
              <label>
                <input
                  type="checkbox"
                  checked={slot.on}
                  onChange={() => setSlot(name, { on: !slot.on })}
                />
                {slotName}
              </label>
              <CodeSelect
                name={text.meal(slotName)}
                value={slot.meal}
                codes={MEAL_CODES}
                labels={labels.meals}
                disabled={!slot.on}
                onChange={(meal) => setSlot(name, { meal })}
              />
            </span>
          )
        })}
      </fieldset>
      <TextField name={columns.days} value={form.days} onChange={(days) => set({ days })} />
      {med.irregular && (
        <label className="med-editor__field">
          {text.freeText}
          <textarea
            value={form.freeText}
            onChange={(event) => set({ freeText: event.target.value })}
          />
        </label>
      )}
      {errors.length > 0 && (
        <ul id={errorsId} className="med-editor__errors">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
      <div className="med-editor__actions">
        <button
          type="button"
          onClick={save}
          disabled={busy || errors.length > 0}
          aria-describedby={errors.length > 0 ? errorsId : undefined}
        >
          {text.save}
        </button>
        <button type="button" onClick={onCancel}>
          {text.cancel}
        </button>
      </div>
    </div>
  )
}
