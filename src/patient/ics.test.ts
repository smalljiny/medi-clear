import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { type BuildIcsInput, buildIcs, downloadIcs } from './ics.ts'

const NOW = new Date('2026-12-10T06:22:46Z')
const UID = 'fixed-uid@medi-clear'

function build(overrides: Partial<BuildIcsInput> = {}): string {
  return buildIcs({
    nextVisit: { date: '2026-12-20', time: '09:30' },
    title: 'Hospital visit',
    deptName: 'Internal Medicine',
    now: NOW,
    uid: UID,
    ...overrides,
  })
}

// 접힌 줄을 펴서 논리 줄 목록으로 만든다(RFC 5545 §3.1)
function unfoldLines(ics: string): string[] {
  return ics.replace(/\r\n /g, '').split('\r\n').slice(0, -1)
}

describe('buildIcs', () => {
  it('서울 시간을 UTC로 바꾼 1시간 일정을 CRLF 줄로 순서대로 적는다', () => {
    const ics = build()
    // CRLF가 아닌 단독 LF·CR이 없다
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
    expect(ics).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//medi-clear//booklet//EN',
        'CALSCALE:GREGORIAN',
        'BEGIN:VEVENT',
        `UID:${UID}`,
        'DTSTAMP:20261210T062246Z',
        'DTSTART:20261220T003000Z',
        'DTEND:20261220T013000Z',
        'SUMMARY:Hospital visit - Internal Medicine',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    )
  })

  it('서울 오전 9시 이전이면 UTC 날짜가 전날로 넘어간다', () => {
    const lines = unfoldLines(build({ nextVisit: { date: '2026-12-20', time: '08:00' } }))
    expect(lines).toContain('DTSTART:20261219T230000Z')
    expect(lines).toContain('DTEND:20261220T000000Z')
  })

  it('연초 이른 시간은 UTC 연도가 전해로 넘어간다', () => {
    const lines = unfoldLines(build({ nextVisit: { date: '2027-01-01', time: '00:30' } }))
    expect(lines).toContain('DTSTART:20261231T153000Z')
  })

  it('시간이 없으면 종일 일정(VALUE=DATE)으로 적고 끝은 다음 날이다', () => {
    const lines = unfoldLines(build({ nextVisit: { date: '2026-12-20' } }))
    expect(lines).toContain('DTSTART;VALUE=DATE:20261220')
    expect(lines).toContain('DTEND;VALUE=DATE:20261221')
    expect(lines.some((l) => l.startsWith('DTSTART:'))).toBe(false)
  })

  it.each([
    ['2026-12-31', '20270101'],
    ['2028-02-28', '20280229'],
    ['2026-02-28', '20260301'],
  ])('종일 일정 %s의 끝 날짜는 %s다(월말·연말·윤년)', (date, end) => {
    expect(unfoldLines(build({ nextVisit: { date } }))).toContain(`DTEND;VALUE=DATE:${end}`)
  })

  it('과 이름이 없거나 빈 문자열이면 제목만 적는다', () => {
    expect(unfoldLines(build({ deptName: undefined }))).toContain('SUMMARY:Hospital visit')
    expect(unfoldLines(build({ deptName: '' }))).toContain('SUMMARY:Hospital visit')
  })

  it('SUMMARY의 쉼표·세미콜론·역슬래시·줄바꿈을 이스케이프한다', () => {
    const lines = unfoldLines(build({ title: 'a,b;c\\d\ne\r\nf', deptName: undefined }))
    expect(lines).toContain('SUMMARY:a\\,b\\;c\\\\d\\ne\\nf')
  })

  it('75옥텟을 넘는 줄은 멀티바이트 문자를 자르지 않고 접는다', () => {
    const title = 'นัดตรวจครั้งถัดไปที่โรงพยาบาล'
    const deptName = 'แผนกอายุรกรรม'
    const ics = build({ title, deptName })
    const encoder = new TextEncoder()
    const physical = ics.split('\r\n').slice(0, -1)
    for (const line of physical) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75)
    }
    // 접힌 줄이 실제로 생긴다
    expect(ics).toMatch(/\r\n [^\r]/)
    // 각 물리 줄이 올바른 UTF-8 조각이다(대체 문자 없음)
    expect(ics).not.toContain('�')
    expect(unfoldLines(ics)).toContain(`SUMMARY:${title} - ${deptName}`)
    // 마지막이 아닌 물리 줄은 가능한 만큼 채웠다(다음 문자를 더하면 75를 넘는다)
    physical.forEach((line, i) => {
      const next = physical[i + 1]
      if (!next?.startsWith(' ')) return
      const nextChar = String.fromCodePoint(next.codePointAt(1) ?? 0)
      expect(encoder.encode(`${line}${nextChar}`).length).toBeGreaterThan(75)
    })
  })

  // 'SUMMARY:'가 8옥텟이므로 제목 길이로 논리 줄 옥텟 수를 맞춘다
  const summaryPhysical = (titleLength: number): string[] => {
    const ics = build({ title: 'x'.repeat(titleLength), deptName: undefined })
    const lines = ics.split('\r\n')
    const start = lines.findIndex((l) => l.startsWith('SUMMARY:'))
    const end = lines.findIndex((l, i) => i > start && !l.startsWith(' '))
    return lines.slice(start, end)
  }

  it('정확히 75옥텟인 줄은 접지 않는다', () => {
    expect(summaryPhysical(67)).toEqual([`SUMMARY:${'x'.repeat(67)}`])
  })

  it('76옥텟이면 첫 줄 75옥텟, 이어지는 줄은 공백 + 1자다', () => {
    expect(summaryPhysical(68)).toEqual([`SUMMARY:${'x'.repeat(67)}`, ' x'])
  })

  it('이어지는 줄은 공백을 포함해 75옥텟까지 채운다', () => {
    expect(summaryPhysical(67 + 74 + 1)).toEqual([
      `SUMMARY:${'x'.repeat(67)}`,
      ` ${'x'.repeat(74)}`,
      ' x',
    ])
  })

  it('제목이 비어 있으면 과 이름만 적는다', () => {
    expect(unfoldLines(build({ title: '' }))).toContain('SUMMARY:Internal Medicine')
  })

  it('randomUUID가 없으면 getRandomValues로 UID를 만든다', () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    try {
      const ics = buildIcs({ nextVisit: { date: '2026-12-20' }, title: 'Visit', now: NOW })
      expect(unfoldLines(ics).find((l) => l.startsWith('UID:'))).toMatch(
        /^UID:[0-9a-f]{32}@medi-clear$/,
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('uid·now를 생략하면 무작위 UID와 현재 시각을 쓴다', () => {
    const ics = buildIcs({ nextVisit: { date: '2026-12-20' }, title: 'Visit' })
    const lines = unfoldLines(ics)
    const uidLine = lines.find((l) => l.startsWith('UID:'))
    expect(uidLine).toMatch(/^UID:[0-9a-f-]{36}@medi-clear$/)
    expect(lines.some((l) => /^DTSTAMP:\d{8}T\d{6}Z$/.test(l))).toBe(true)
  })

  it('환자 이름을 인자로 받지 않는다', () => {
    expectTypeOf<BuildIcsInput>().not.toHaveProperty('patientName')
    expectTypeOf(buildIcs).parameter(0).not.toHaveProperty('patientName')
  })
})

describe('downloadIcs', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('text/calendar Blob을 next-visit.ics로 내려받고 나중에 URL을 해제한다', async () => {
    vi.useFakeTimers()
    const created: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob)
      return 'blob:mock'
    })
    const revokeObjectURL = vi.fn()
    // 실제 전역 URL을 바꾸지 않도록 서브클래스로 대체한다(unstubAllGlobals로 복원)
    class MockURL extends URL {
      static override createObjectURL = createObjectURL
      static override revokeObjectURL = revokeObjectURL
    }
    vi.stubGlobal('URL', MockURL)
    const anchors: HTMLAnchorElement[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      // 클릭 시점에는 앵커가 문서에 붙어 있다
      expect(this.isConnected).toBe(true)
      anchors.push(this)
    })

    downloadIcs('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n')

    expect(click).toHaveBeenCalledTimes(1)
    expect(anchors[0]?.download).toBe('next-visit.ics')
    expect(anchors[0]?.href).toBe('blob:mock')
    expect(created[0]?.type).toBe('text/calendar;charset=utf-8')
    // 문서에 임시 앵커를 남기지 않는다
    expect(document.querySelector('a[download]')).toBeNull()
    // 클릭 직후에는 아직 해제하지 않는다(WebKit 비동기 내려받기)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(30_000)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock')
    vi.useRealTimers()
    expect(await created[0]?.text()).toBe('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n')
  })
})
