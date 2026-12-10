// 복용 문장의 숫자 자리를 ASCII 십진 표기로 쓴다(R17, C-05).
// 문자열 연산만 쓴다: 반올림·자릿수 제한·천 단위 구분자·언어별 숫자 치환이 없다.

const EXPONENTIAL = /^(\d)(?:\.(\d+))?e([+-]\d+)$/

/** 유한한 0 이상 수를 지수 표기 없는 십진 문자열로 바꾼다(String(n)의 최단 표기 기준) */
export function formatDecimal(n: number): string {
  const shortest = String(n)
  const match = EXPONENTIAL.exec(shortest)
  if (match === null) return shortest
  const [, head = '', tail = '', exponentText = '0'] = match
  const digits = head + tail
  // 가수 숫자열에서 소수점이 놓일 위치(왼쪽부터 자릿수)
  const point = 1 + Number(exponentText)
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`
  // String(n)은 1e21 이상에서만 양의 지수를 쓰고 가수는 최대 17자리이므로 소수부가 남지 않는다
  return digits + '0'.repeat(point - digits.length)
}
