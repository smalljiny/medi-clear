// 처방 단위 → foundation 언어 파일 units 키(TAB·CAP·PACK·ML).
// mg·g·방울처럼 언어 파일에 키가 없는 단위는 비운다(계획 S1, 검사 엔진 Y1이 판정)

/** KR Core(UCUM) 단위 코드 → 단위 코드 */
const QUANTITY_CODES: Readonly<Record<string, string>> = {
  '{tbl}': 'TAB',
  '{cap}': 'CAP',
  mL: 'ML',
  '{packet}': 'PACK',
}

/** 한국어 단위 글자 → 단위 코드 */
const TEXT_CODES: Readonly<Record<string, string>> = {
  정: 'TAB',
  알: 'TAB',
  캡슐: 'CAP',
  캅셀: 'CAP',
  mL: 'ML',
  ml: 'ML',
  밀리리터: 'ML',
  포: 'PACK',
}

function lookup(table: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

/** 한국어 단위 글자(앞뒤 공백 허용)를 단위 코드로 바꾼다. 모르는 단위는 undefined */
export function unitCodeFromText(text: string): string | undefined {
  return lookup(TEXT_CODES, text.trim())
}

/**
 * FHIR Quantity의 단위를 단위 코드로 바꾼다.
 * code가 있으면 code로만 판정하고, 없거나 공백뿐이면 unit을 UCUM 코드 또는 한국어 글자로 판정한다
 */
export function unitCodeFromQuantity(quantity: {
  readonly code?: string
  readonly unit?: string
}): string | undefined {
  const code = quantity.code?.trim()
  if (code !== undefined && code !== '') return lookup(QUANTITY_CODES, code)
  if (quantity.unit === undefined) return undefined
  return lookup(QUANTITY_CODES, quantity.unit.trim()) ?? unitCodeFromText(quantity.unit)
}
