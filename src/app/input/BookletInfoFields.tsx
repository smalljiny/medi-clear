// 책자 정보 칸: 퇴원일·환자 이름·다음 진료·알레르기·수술·시술·병동 전화(스펙 §3.2)
import { useId } from 'react'
import { loadedParts } from '../../phrases/load.ts'
import { DEPARTMENT_CODES } from '../../phrases/schema.ts'
import type { DraftForm } from '../state.ts'
import { strings } from '../strings.ko.ts'

const t = strings.bookletInfo

// 과 이름은 검증한 한국어 문장 데이터에서 읽는다. 그 부분이 깨졌으면 코드를 그대로 보인다(스펙 §3.6)
function departmentName(code: string): string {
  const departments: Readonly<Record<string, string>> | undefined =
    loadedParts().languages.ko?.departments
  return departments?.[code] ?? code
}

type TextField = Exclude<keyof DraftForm, 'checkedCodes'>

interface BookletInfoFieldsProps {
  readonly draft: DraftForm
  /** 칸별 막는 이유(fieldErrors 결과) */
  readonly errors: Partial<Record<keyof DraftForm, string>>
  readonly onChange: (patch: Partial<DraftForm>) => void
}

interface FieldProps {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly type?: 'text' | 'date' | 'time' | 'tel'
  readonly hint?: string
  readonly error?: string
  readonly autoComplete?: string
}

/** 입력 칸 하나. 오류면 aria-invalid와 오류 문구, 안내가 있으면 안내를 설명으로 잇는다 */
function Field({
  id,
  label,
  value,
  onChange,
  type = 'text',
  hint,
  error,
  autoComplete,
}: FieldProps) {
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [
    ...(hint === undefined ? [] : [hintId]),
    ...(error === undefined ? [] : [errorId]),
  ]
  return (
    <div className="booklet-info__field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={describedBy.length === 0 ? undefined : describedBy.join(' ')}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {hint !== undefined && (
        <span id={hintId} className="booklet-info__hint">
          {hint}
        </span>
      )}
      {error !== undefined && (
        <span id={errorId} className="booklet-info__error">
          {error}
        </span>
      )}
    </div>
  )
}

/** 책자 정보 입력 칸 묶음. 값은 부모가 가진다 */
export function BookletInfoFields({ draft, errors, onChange }: BookletInfoFieldsProps) {
  const baseId = useId()
  const field = (name: TextField, label: string) => ({
    id: `${baseId}-${name}`,
    label,
    value: draft[name],
    error: errors[name],
    onChange: (value: string) => onChange({ [name]: value }),
  })

  const deptId = `${baseId}-nextVisitDept`

  return (
    <fieldset className="booklet-info">
      <legend>{t.legend}</legend>
      <Field {...field('dischargeDate', t.dischargeDate)} type="date" />
      <Field {...field('patientName', t.patientName)} hint={t.patientNameHint} autoComplete="off" />
      <Field {...field('nextVisitDate', t.nextVisitDate)} type="date" />
      <Field {...field('nextVisitTime', t.nextVisitTime)} type="time" />
      <div className="booklet-info__field">
        <label htmlFor={deptId}>{t.nextVisitDept}</label>
        <select
          id={deptId}
          value={draft.nextVisitDept}
          onChange={(event) => onChange({ nextVisitDept: event.currentTarget.value })}
        >
          <option value="">{t.deptNone}</option>
          {DEPARTMENT_CODES.map((code) => (
            <option key={code} value={code}>
              {departmentName(code)}
            </option>
          ))}
        </select>
      </div>
      <Field {...field('allergies', t.allergies)} />
      <Field {...field('procedures', t.procedures)} />
      <Field {...field('wardPhone', t.wardPhone)} type="tel" autoComplete="tel" />
    </fieldset>
  )
}
