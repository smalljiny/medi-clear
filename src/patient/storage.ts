// 복용 체크·질문 저장(spec §3.5, FR-15·17): 휴대폰 localStorage에만 둔다.
// 키는 해시 SHA-256 앞 8자리로 책자를 구분한다. 복용 체크 값에는 "날짜|약 순번|시점" 키와 true만 넣고
// (책자 문장·약 이름은 저장하지 않는다), 질문 값에는 환자가 쓴 원문과 한국어 번역만 넣는다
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
  return readJson(dosesStorageKey(id), sanitize, {})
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

// 저장소에서 JSON을 읽어 정리한다. 없거나 깨졌거나 저장소를 쓸 수 없으면(사생활 보호 모드 등) empty
function readJson<T>(key: string, clean: (value: unknown) => T, empty: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? empty : clean(JSON.parse(raw))
  } catch {
    return empty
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

/** 저장한 질문 하나: 환자가 쓴 원문과 한국어 번역 */
export interface SavedQuestion {
  readonly text: string
  readonly ko: string
}

/** 책자마다 저장하는 질문 수 상한. 넘으면 가장 오래된 것부터 지운다 */
export const QUESTIONS_MAX = 20

const QUESTIONS_PREFIX = 'mediclear.questions.'

/** localStorage 키: `mediclear.questions.<id>` */
export const questionsStorageKey = (id: string): string => `${QUESTIONS_PREFIX}${id}`

// 오래된 것부터 지워 상한 개수만 남긴다
const keepLatest = (list: readonly SavedQuestion[]): readonly SavedQuestion[] =>
  list.slice(Math.max(0, list.length - QUESTIONS_MAX))

/** 끝(최근)에 질문을 더한 새 목록. 상한을 넘으면 가장 오래된 것을 지운다 */
export function addQuestion(
  list: readonly SavedQuestion[],
  question: SavedQuestion,
): readonly SavedQuestion[] {
  return keepLatest([...list, question])
}

/** 저장된 질문 목록(오래된 것부터). 없거나 깨졌거나 저장소를 쓸 수 없으면 빈 목록 */
export function loadQuestions(id: string): readonly SavedQuestion[] {
  return readJson(questionsStorageKey(id), sanitizeQuestions, [])
}

/** 질문 목록을 저장한다. 저장소를 쓸 수 없으면 false(예외를 던지지 않는다) */
export function saveQuestions(id: string, list: readonly SavedQuestion[]): boolean {
  try {
    localStorage.setItem(questionsStorageKey(id), JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

// 원문·한국어가 모두 빈 글이 아닌 문자열인 항목만, 두 필드만 남긴다
function toSavedQuestion(value: unknown): SavedQuestion | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const text: unknown = 'text' in value ? value.text : undefined
  const ko: unknown = 'ko' in value ? value.ko : undefined
  if (typeof text !== 'string' || typeof ko !== 'string' || text === '' || ko === '')
    return undefined
  return { text, ko }
}

function sanitizeQuestions(value: unknown): readonly SavedQuestion[] {
  if (!Array.isArray(value)) return []
  const items = value
    .map(toSavedQuestion)
    .filter((item): item is SavedQuestion => item !== undefined)
  return keepLatest(items)
}
