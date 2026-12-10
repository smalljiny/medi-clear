// 복용 체크 저장(spec §3.5, FR-17): 휴대폰 localStorage에만 둔다.
// 키는 해시 SHA-256 앞 8자리로 책자를 구분하고, 값에는 "날짜|약 순번|시점" 키와 true만 넣는다
// (책자 문장·약 이름은 저장하지 않는다)
import { type SlotName, SlotNameSchema } from '../domain/index.ts'

/** 복용 체크 기록: 복용한 칸의 키만 true로 둔다 */
export type DoseRecord = Readonly<Record<string, true>>

const STORAGE_PREFIX = 'mediclear.doses.'
const ID_LENGTH = 8
// 시점 이름은 도메인 스키마에서 가져와 시점이 바뀌어도 어긋나지 않게 한다
const DOSE_KEY_PATTERN = new RegExp(
  `^\\d{4}-\\d{2}-\\d{2}\\|\\d+\\|(${SlotNameSchema.options.join('|')})$`,
)

/** 해시 문자열 SHA-256의 앞 8자리 16진수(책자 id) */
export async function bookletIdOf(hash: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hash))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, ID_LENGTH)
}

/** 기록 키: `<YYYY-MM-DD>|<medIndex>|<slot>` */
export const doseKey = (date: string, medIndex: number, slot: SlotName): string =>
  `${date}|${medIndex}|${slot}`

/** localStorage 키: `mediclear.doses.<id>` */
export const dosesStorageKey = (id: string): string => `${STORAGE_PREFIX}${id}`

/** 키를 켜거나 끈다. 끄면 그 키를 지운다. 원래 기록은 바꾸지 않는다 */
export function toggleDose(record: DoseRecord, key: string): DoseRecord {
  if (!Object.hasOwn(record, key)) return { ...record, [key]: true }
  const { [key]: _removed, ...rest } = record
  return rest
}

/** 저장된 기록. 없거나 깨졌거나 저장소를 쓸 수 없으면 빈 기록 */
export function loadDoses(id: string): DoseRecord {
  try {
    const raw = localStorage.getItem(dosesStorageKey(id))
    return raw === null ? {} : sanitize(JSON.parse(raw))
  } catch {
    // 깨진 JSON·사생활 보호 모드 등: 빈 기록으로 시작한다
    return {}
  }
}

/** 기록을 저장한다. 빈 기록이면 키를 지운다. 저장소를 쓸 수 없으면 false(예외를 던지지 않는다) */
export function saveDoses(id: string, record: DoseRecord): boolean {
  try {
    const key = dosesStorageKey(id)
    if (Object.keys(record).length === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

// 객체에서 형식이 맞고 값이 true인 키만 남긴다
function sanitize(value: unknown): DoseRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  const entries = Object.entries(value).filter(
    ([key, flag]) => flag === true && DOSE_KEY_PATTERN.test(key),
  )
  return Object.fromEntries(entries.map(([key]) => [key, true] as const))
}
