// 다음 진료 일정 .ics 생성(RFC 5545).
// 서울 시간(+09:00, 서머타임 없음)을 UTC로 바꿔 적고 VTIMEZONE은 넣지 않는다.
// 환자 이름은 인자로 받지 않아 파일에 들어갈 수 없다.
import type { BookletInput } from '../domain/index.ts'

export type NextVisit = NonNullable<BookletInput['nextVisit']>

export interface BuildIcsInput {
  readonly nextVisit: NextVisit
  /** 언어 파일의 일정 제목(fixed.patient.calendarTitle) */
  readonly title: string
  /** 진료과 이름. 없거나 빈 문자열이면 제목만 쓴다 */
  readonly deptName?: string
  /** DTSTAMP 시각. 생략하면 현재 시각 */
  readonly now?: Date
  /** 일정 UID. 생략하면 무작위 UUID + `@medi-clear` */
  readonly uid?: string
}

const PRODID = '-//medi-clear//booklet//EN'
const SEOUL_OFFSET = '+09:00'
const EVENT_DURATION_MS = 60 * 60 * 1000
const DAY_MS = 24 * EVENT_DURATION_MS
const MAX_LINE_OCTETS = 75
const FILE_NAME = 'next-visit.ics'
const MIME_TYPE = 'text/calendar;charset=utf-8'
// WebKit(Safari·iOS 인앱 브라우저)은 내려받기를 비동기로 시작하므로 URL 해제를 늦춘다
const REVOKE_DELAY_MS = 30_000

// randomUUID는 보안 컨텍스트·최신 브라우저에만 있어 getRandomValues로 대체한다
const randomId = (): string =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('')

// Date → 'YYYYMMDDTHHMMSSZ'(UTC)
const formatUtcDateTime = (date: Date): string => date.toISOString().replace(/[-:]|\.\d{3}/g, '')

const formatDate = (date: Date): string => formatUtcDateTime(date).slice(0, 8)

function eventTimeLines({ date, time }: NextVisit): string[] {
  if (time === undefined) {
    // 날짜만 있는 ISO 문자열은 UTC 자정으로 읽힌다. UTC에는 서머타임이 없어 하루를 더하면 다음 날이다
    const start = new Date(date)
    const end = new Date(start.getTime() + DAY_MS)
    return [`DTSTART;VALUE=DATE:${formatDate(start)}`, `DTEND;VALUE=DATE:${formatDate(end)}`]
  }
  // 서울 벽시계 시각(+09:00, 서머타임 없음)을 UTC 순간으로 읽는다
  const start = new Date(`${date}T${time}:00${SEOUL_OFFSET}`)
  const end = new Date(start.getTime() + EVENT_DURATION_MS)
  return [`DTSTART:${formatUtcDateTime(start)}`, `DTEND:${formatUtcDateTime(end)}`]
}

// RFC 5545 TEXT 값 이스케이프(역슬래시를 먼저 바꾼다)
const escapeText = (value: string): string =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')

const summaryOf = (title: string, deptName: string | undefined): string =>
  [title, deptName].filter(Boolean).join(' - ')

// 코드 포인트 하나의 UTF-8 옥텟 수
const octets = (char: string): number => {
  const cp = char.codePointAt(0) ?? 0
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
}

// 한 줄을 75옥텟 이하 물리 줄로 접는다. 코드 포인트 단위로 잘라 멀티바이트 문자를 쪼개지 않고,
// 이어지는 줄은 공백 하나로 시작한다(공백도 75옥텟에 포함)
function foldLine(line: string): string {
  const parts: string[] = []
  let current = ''
  let size = 0
  for (const char of line) {
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1
    const charSize = octets(char)
    if (size + charSize > limit) {
      parts.push(current)
      current = char
      size = charSize
    } else {
      current += char
      size += charSize
    }
  }
  parts.push(current)
  return parts.join('\r\n ')
}

export function buildIcs({
  nextVisit,
  title,
  deptName,
  now = new Date(),
  uid = `${randomId()}@medi-clear`,
}: BuildIcsInput): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatUtcDateTime(now)}`,
    ...eventTimeLines(nextVisit),
    `SUMMARY:${escapeText(summaryOf(title, deptName))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines.map((line) => `${foldLine(line)}\r\n`).join('')
}

// .ics 텍스트를 Blob으로 만들어 next-visit.ics로 내려받는다
export function downloadIcs(ics: string): void {
  const blob = new Blob([ics], { type: MIME_TYPE })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = FILE_NAME
  anchor.rel = 'noopener'
  // 옛 Firefox는 문서에 붙은 앵커만 클릭을 처리한다
  document.body.append(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
  }
}
