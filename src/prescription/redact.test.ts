import { describe, expect, it } from 'vitest'
import { redact } from './redact'

// 모든 사례에 섞어 넣는 약 줄. 숫자(용량·횟수·일수·EDI 9자리)가 있어도 지워지면 안 된다.
const MED_LINES = ['타이레놀정500밀리그람 1정 3회 5일', '643301230 아목시실린캡슐 1캡슐 2회 7일']

type Case = {
  name: string
  line: string
  patientName?: string
  removed: boolean
}

// 표의 각 행은 MED_LINES 사이에 line 하나를 끼워 넣어 검사한다.
function runCase({ line, patientName, removed }: Case) {
  const all = [MED_LINES[0], line, MED_LINES[1]]
  const result = redact(all.join('\n'), patientName)
  const lines = result.text.split('\n')
  // 약 줄은 모든 사례에서 결과에 남는다
  for (const med of MED_LINES) {
    expect(lines).toContain(med)
  }
  if (removed) {
    expect(lines).toEqual(MED_LINES)
    expect(result.removedCount).toBe(1)
  } else {
    expect(lines).toEqual(all)
    expect(result.removedCount).toBe(0)
  }
}

describe('redact — 주민등록번호 형식', () => {
  const cases: Case[] = [
    { name: '붙여 쓴 13자리', line: '등록번호 800101-1234567', removed: true },
    { name: '하이픈 앞뒤 공백', line: '번호: 800101 - 1234567', removed: true },
    { name: '뒷자리 첫 글자만 남기고 마스킹', line: '800101-1******', removed: true },
    { name: '뒷자리 전체 마스킹', line: '생년 800101-*******', removed: true },
    { name: '약 줄의 용량·횟수·일수 숫자', line: '부루펜정 1정 3회 5일', removed: false },
    { name: '약 줄의 EDI 9자리 코드', line: '645104330 무코스타정 1정 3회 7일', removed: false },
    { name: '날짜 형식', line: '교부일 2026-12-09', removed: false },
    { name: 'en dash 대시', line: '800101–1234567', removed: true },
    { name: '전각 하이픈', line: '800101－1******', removed: true },
    { name: '빼기 기호', line: '800101−*******', removed: true },
    { name: '전각 숫자', line: '８００１０１-１２３４５６７', removed: true },
  ]
  it.each(cases)('$name', (c) => runCase(c))
})

describe('redact — 칸 이름', () => {
  const cases: Case[] = [
    { name: '성명', line: '성명: 김아무개', removed: true },
    { name: '환자명', line: '환자명 김아무개', removed: true },
    { name: '환자 성명', line: '환자 성명 : 김아무개', removed: true },
    { name: '수진자', line: '수진자 김아무개 (남/45)', removed: true },
    { name: '주민등록번호 (번호 없이 칸 이름만)', line: '주민등록번호: (생략)', removed: true },
    { name: '칸 이름이 없는 일반 줄', line: '처방 의료기관: 메디병원', removed: false },
    {
      name: '단어 경계를 넘는 «성 명»은 칸 이름이 아님(약 줄)',
      line: '알마겔현탁액 1포 3회 5일 급성 명치 통증 시',
      removed: false,
    },
    { name: '«만성 명치» 용법 줄', line: '만성 명치 불편감 시 복용', removed: false },
  ]
  it.each(cases)('$name', (c) => runCase(c))
})

describe('redact — 환자 이름', () => {
  const cases: Case[] = [
    { name: '세 글자 이름이 든 줄', line: '홍길동 님 귀하', patientName: '홍길동', removed: true },
    {
      name: '글에 공백이 섞인 세 글자 이름',
      line: '받는 분 홍 길동',
      patientName: '홍길동',
      removed: true,
    },
    {
      name: '입력 이름에 공백이 섞인 세 글자 이름',
      line: '홍길동 님 귀하',
      patientName: ' 홍 길동 ',
      removed: true,
    },
    {
      name: '두 글자 이름은 단독 비교하지 않음(spec Q-2)',
      line: '김수 님 귀하',
      patientName: '김수',
      removed: false,
    },
    {
      name: '두 글자 이름도 칸 이름 줄로는 지워짐',
      line: '성명: 김수',
      patientName: '김수',
      removed: true,
    },
    {
      name: '공백 제거 후 두 글자인 이름은 단독 비교하지 않음',
      line: '김수 님 귀하',
      patientName: '김 수 ',
      removed: false,
    },
    { name: 'patientName 없음 → 이름 규칙 없음', line: '홍길동 님 귀하', removed: false },
    {
      name: '빈 patientName → 이름 규칙 없음',
      line: '홍길동 님 귀하',
      patientName: '',
      removed: false,
    },
    {
      name: '공백뿐인 patientName → 이름 규칙 없음',
      line: '홍길동 님 귀하',
      patientName: '   ',
      removed: false,
    },
    {
      name: '대문자로 적힌 영문 이름(M1)',
      line: 'NGUYEN VAN A',
      patientName: 'Nguyen Van A',
      removed: true,
    },
    {
      name: '소문자 입력 이름과 섞인 대소문자 줄(M1)',
      line: 'Patient: John Doe',
      patientName: 'JOHN DOE',
      removed: true,
    },
    {
      name: '이름이 없는 줄은 남음',
      line: '처방 의료기관: 메디병원',
      patientName: '홍길동',
      removed: false,
    },
  ]
  it.each(cases)('$name', (c) => runCase(c))
})

describe('redact — 줄 처리', () => {
  it('여러 줄을 지우고 남은 줄의 순서를 유지하며 removedCount는 지운 줄 수다', () => {
    const input = [
      '처방전',
      '성명: 홍길동',
      MED_LINES[0],
      '800101-1234567',
      MED_LINES[1],
      '홍길동 님 귀하',
      '조제 약국: 메디약국',
    ].join('\n')
    const result = redact(input, '홍길동')
    expect(result.text).toBe(
      ['처방전', MED_LINES[0], MED_LINES[1], '조제 약국: 메디약국'].join('\n'),
    )
    expect(result.removedCount).toBe(3)
  })

  it('\\r\\n 입력을 줄 단위로 처리하고 결과 줄 구분은 \\n으로 통일한다', () => {
    const input = ['처방전', '성명: 홍길동', MED_LINES[0], MED_LINES[1]].join('\r\n')
    const result = redact(input)
    expect(result.text).toBe(['처방전', MED_LINES[0], MED_LINES[1]].join('\n'))
    expect(result.text).not.toContain('\r')
    expect(result.removedCount).toBe(1)
  })

  it('지울 줄이 없으면 같은 글을 돌려주고 removedCount는 0이다', () => {
    const input = MED_LINES.join('\n')
    expect(redact(input, '홍길동')).toEqual({ text: input, removedCount: 0 })
  })

  it('빈 줄과 끝 줄바꿈을 보존한다', () => {
    const input = `${MED_LINES[0]}\n\n성명: 홍길동\n${MED_LINES[1]}\n`
    expect(redact(input)).toEqual({ text: `${MED_LINES[0]}\n\n${MED_LINES[1]}\n`, removedCount: 1 })
  })

  it('빈 문자열은 빈 문자열과 0을 돌려준다', () => {
    expect(redact('')).toEqual({ text: '', removedCount: 0 })
  })

  it('모든 줄이 지워지면 빈 문자열을 돌려준다', () => {
    expect(redact('성명: 홍길동\n800101-1234567')).toEqual({ text: '', removedCount: 2 })
  })

  it('\\r 단독 줄바꿈도 줄로 나눈다', () => {
    const result = redact(`성명: 홍길동\r${MED_LINES[0]}\r${MED_LINES[1]}`)
    expect(result.text).toBe(MED_LINES.join('\n'))
    expect(result.removedCount).toBe(1)
  })
})
