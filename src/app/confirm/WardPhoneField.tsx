// 확인 화면 병동 전화 칸(P-10). 고친 값은 state.input.wardPhone에 넣고 이 PC에도 기억한다.
// 입력 화면과 같은 형식 규칙을 쓰고, 형식이 틀린 값은 출력에 쓰지 않도록 빈 값으로 넘겨 잠근다(noWardPhone)
import { useId, useState } from 'react'
import { WARD_PHONE_PATTERN } from '../input/draft.ts'
import { strings } from '../strings.ko.ts'

export interface WardPhoneFieldProps {
  /** 지금 state의 병동 전화 */
  readonly value: string
  /** 다시 번역 중이면 막는다(다시 번역 결과 state에 덮이지 않게, P-5) */
  readonly busy: boolean
  /** 출력에 쓸 값(형식이 맞는 값 또는 빈 값)과 그 값을 기억할지 */
  readonly onChange: (wardPhone: string, valid: boolean) => void
}

/** 빈 값은 "없음"이라 형식 오류가 아니다 */
function isValid(trimmed: string): boolean {
  return trimmed === '' || WARD_PHONE_PATTERN.test(trimmed)
}

export function WardPhoneField({ value, busy, onChange }: WardPhoneFieldProps) {
  // 칸 글자는 형식이 틀려도 그대로 두고(고칠 수 있게), state에는 쓸 수 있는 값만 넣는다.
  // 처음 그릴 때만 state 값을 읽는다: 지금은 병동 전화를 바꾸는 곳이 이 칸뿐이고 다시 번역 중에는 칸이 막힌다.
  // 다른 곳에서 바꾸는 경로가 생기면 value와 다시 맞춰야 한다
  const [text, setText] = useState(value)
  const inputId = useId()
  const errorId = useId()
  const valid = isValid(text.trim())

  const change = (next: string) => {
    setText(next)
    const trimmed = next.trim()
    const ok = isValid(trimmed)
    onChange(ok ? trimmed : '', ok)
  }

  return (
    <div className="confirm-screen__ward-phone booklet-info__field">
      <label htmlFor={inputId}>{strings.bookletInfo.wardPhone}</label>
      <input
        id={inputId}
        type="tel"
        autoComplete="tel"
        value={text}
        disabled={busy}
        aria-invalid={valid ? undefined : true}
        aria-describedby={valid ? undefined : errorId}
        onChange={(event) => change(event.target.value)}
      />
      {!valid && (
        <p id={errorId} className="booklet-info__error">
          {strings.draft.wardPhoneInvalid}
        </p>
      )}
    </div>
  )
}
