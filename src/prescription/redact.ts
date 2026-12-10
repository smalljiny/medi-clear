// 처방 글자에서 개인정보가 든 줄을 줄 단위로 지운다 (spec §3.3 3단계, 변경표 C-14).

export type RedactResult = {
  text: string
  removedCount: number
}

// 주민등록번호 형식: 앞 6자리 + 하이픈 + 뒷자리 7자리(마스킹 `*` 포함)
const RESIDENT_NUMBER = /\d{6}\s*-\s*[1-8*][\d*]{6}/

// PDF에서 뽑은 글자의 대시 변형(하이픈·en dash·em dash·빼기 기호 등)
export const DASH_VARIANTS = /[‐‑‒–—―−]/g

// 칸 이름. 원문 줄에 비교하고 공백은 칸 이름 안의 정해진 자리만 허용한다.
// 줄 전체의 공백을 지우면 «급성 명치»처럼 단어 경계를 넘어 «성명»이 생겨 약 줄이 지워진다.
// «환자 성명»은 «성명»으로 잡힌다.
const FIELD_LABEL = /성명|환자\s*명|수진자|주민\s*등록\s*번호/

// 이 길이(공백 제거, 글자 수) 이상인 환자 이름만 단독으로 비교한다 (spec Q-2)
const MIN_NAME_LENGTH = 3

function stripSpaces(value: string): string {
  return value.replace(/\s+/g, '')
}

// 영문 이름은 EMR이 대문자로 찍는 경우가 많아 대소문자를 가리지 않고 비교한다(M1)
function nameNeedle(patientName: string | undefined): string | undefined {
  if (patientName === undefined) return undefined
  const compact = stripSpaces(patientName.normalize('NFKC')).toLowerCase()
  return Array.from(compact).length >= MIN_NAME_LENGTH ? compact : undefined
}

// 규칙 비교용으로만 줄을 고른다. 전각 숫자·하이픈은 NFKC로, 나머지 대시 변형은 `-`로 바꾼다.
// 결과에 남는 줄은 원문 그대로다.
function normalizeForMatch(line: string): string {
  return line.normalize('NFKC').replace(DASH_VARIANTS, '-')
}

function isSensitiveLine(rawLine: string, name: string | undefined): boolean {
  const line = normalizeForMatch(rawLine)
  if (RESIDENT_NUMBER.test(line)) return true
  if (FIELD_LABEL.test(line)) return true
  // 환자 이름만 공백을 지우고 대소문자를 가리지 않고 비교한다 (spec §3.3, M1)
  return name !== undefined && stripSpaces(line).toLowerCase().includes(name)
}

/**
 * 주민등록번호 형식·칸 이름·환자 이름(3글자 이상)이 든 줄을 지운다.
 * 줄 구분은 `\n`·`\r\n`·`\r`을 모두 받고, 결과는 `\n`으로 잇는다. 남은 줄의 순서는 유지한다.
 */
export function redact(text: string, patientName?: string): RedactResult {
  const name = nameNeedle(patientName)
  const lines = text.split(/\r\n|\r|\n/)
  const kept = lines.filter((line) => !isSensitiveLine(line, name))
  return { text: kept.join('\n'), removedCount: lines.length - kept.length }
}
