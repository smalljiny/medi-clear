// 언어 파일 테스트용 공유 픽스처. 정상 파일은 계약 상수로만 만든다(다른 언어를 기준으로 삼지 않는다).
import {
  DEPARTMENT_CODES,
  EDUCATION_CODES,
  FIXED_KEYS,
  LANG5,
  type Lang5,
  MEAL_CODES,
  SLOT_KEYS,
  UNIT_CODES,
} from './schema'

export type Raw = Record<string, unknown>

const asRaw = (value: unknown): Raw =>
  typeof value === 'object' && value !== null ? (value as Raw) : {}

/** 경로 단계 목록을 따라가 값을 넣은 새 객체를 돌려준다(중간 객체가 없으면 만든다). */
export function setPath(target: Raw, parts: readonly string[], value: unknown): Raw {
  const [head, ...rest] = parts
  if (head === undefined) return target
  if (rest.length === 0) return { ...target, [head]: value }
  return { ...target, [head]: setPath(asRaw(target[head]), rest, value) }
}

/** 경로 단계 목록이 가리키는 키를 지운 새 객체를 돌려준다. */
export function removePath(target: Raw, parts: readonly string[]): Raw {
  const [head, ...rest] = parts
  if (head === undefined) return target
  if (rest.length === 0) {
    const { [head]: _removed, ...others } = target
    return others
  }
  return { ...target, [head]: removePath(asRaw(target[head]), rest) }
}

/** 점 경로(`a.b.c`)에 값을 넣는다. 점이 든 키는 withSection을 쓴다. */
export const set = (file: Raw, path: string, value: unknown): Raw =>
  setPath(file, path.split('.'), value)

/** 점 경로(`a.b.c`)의 키를 지운다. */
export const remove = (file: Raw, path: string): Raw => removePath(file, path.split('.'))

/** 영역 객체에 키를 얕게 덧씌운다(점·빈 키도 그대로 넣는다). */
export const withSection = (file: Raw, section: string, patch: Raw): Raw => ({
  ...file,
  [section]: { ...asRaw(file[section]), ...patch },
})

/** `fixed` 영역에 키를 얕게 덧씌운다. */
export const withFixed = (file: Raw, patch: Raw): Raw => withSection(file, 'fixed', patch)

/** 계약 상수로 만든 정상 언어 파일 하나 */
export function validFile(lang: string): Raw {
  const fixed = FIXED_KEYS.reduce<Raw>((acc, key) => set(acc, key, `${lang} ${key}`), {})
  const fromCodes = (codes: readonly string[]) =>
    Object.fromEntries(codes.map((code) => [code, `${lang} ${code}`]))
  return {
    meta: { lang, reviewed: false, sources: ['AHRQ'] },
    fixed,
    education: fromCodes(EDUCATION_CODES),
    units: fromCodes(UNIT_CODES),
    slots: fromCodes(SLOT_KEYS),
    meals: fromCodes(MEAL_CODES),
    departments: fromCodes(DEPARTMENT_CODES),
    templates: {
      dose: 'Take {dose} {unit} {freq} times a day ({slots}, {meal}) for {days} days.',
      doseSlotMeals: 'Take {dose} {unit} {freq} times a day ({slotMeals}) for {days} days.',
      doseNoMeal: 'Take {dose} {unit} {freq} times a day ({slots}) for {days} days.',
      slotMeal: '{slot} {meal}',
      listSep: ', ',
    },
  }
}

/** 5개 언어 모두 정상인 원본 묶음 */
export function validFiles(): Record<Lang5, unknown> {
  return Object.fromEntries(LANG5.map((lang) => [lang, validFile(lang)])) as Record<Lang5, unknown>
}

/** 오류 목록을 `{ lang, path }`만 남긴 목록으로 바꾼다(메시지 비교 제외). */
export const langPaths = (errors: readonly { lang: string; path: string }[]) =>
  errors.map(({ lang, path }) => ({ lang, path }))
