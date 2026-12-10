// 처방 글자 → 약 표 클라이언트(spec §3.1, 계획 G15).
// 개인정보 줄을 지운 글자만 /api/parse-text에 보내고, 응답 행을 Medication으로 바꾼다
import type { Medication, MedSource } from '../domain'
import { rowToMedication } from './fromTextRow'
import { ParseTextRequestSchema, ParseTextResponseSchema } from './parseTextContract'
import { redact } from './redact'

const PARSE_TEXT_ENDPOINT = '/api/parse-text'

// 요청 자체가 거절된 상태(형식 오류·출처 거절·본문 초과). 다시 보내도 같아 재시도 대상이 아니다
const BAD_REQUEST_STATUSES: ReadonlySet<number> = new Set([400, 403, 413])

export type ParseTextFailureReason = 'badRequest' | 'aiFailed' | 'network'

export type ParseTextResult =
  | { ok: true; meds: Medication[]; sourceText: string; removedCount: number }
  | { ok: false; reason: ParseTextFailureReason }

function failure(reason: ParseTextFailureReason): ParseTextResult {
  return { ok: false, reason }
}

/** 지운 글자를 서버로 보낸다. fetch 예외면 undefined */
async function postText(text: string): Promise<Response | undefined> {
  try {
    return await fetch(PARSE_TEXT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
  } catch {
    return undefined
  }
}

/** 2xx 응답 본문을 약 표로 바꾼다. JSON이 아니거나 스키마 밖이거나 행 변환이 실패하면 undefined */
async function readMeds(
  response: Response,
  source: MedSource,
  sourceText: string,
): Promise<Medication[] | undefined> {
  try {
    const parsed = ParseTextResponseSchema.safeParse(await response.json())
    if (!parsed.success) return undefined
    // rowToMedication은 MedicationSchema를 통과하지 못하면 예외를 던진다(아래 catch에서 받는다)
    return parsed.data.rows.map((row) => rowToMedication(row, source, sourceText))
  } catch {
    return undefined
  }
}

/**
 * 처방 글자에서 개인정보 줄을 지우고 /api/parse-text로 약 표를 만든다.
 * - 지운 뒤 비었거나 10,000자를 넘으면 요청하지 않고 badRequest
 * - 400·403·413 → badRequest(다시 보내도 같은 결과라 재시도 대상이 아니다), 그 밖의 2xx 아닌 응답(502·500 등) → aiFailed, fetch 예외 → network
 * - 2xx인데 JSON·스키마 밖이거나 행이 MedicationSchema를 통과하지 못하면 aiFailed
 * 모든 행의 sourceText는 지운 뒤 전체 글자다. 예외를 던지지 않는다
 */
export async function parsePrescriptionText(
  text: string,
  source: MedSource,
  patientName?: string,
): Promise<ParseTextResult> {
  const { text: redacted, removedCount } = redact(text, patientName)
  if (!ParseTextRequestSchema.safeParse({ text: redacted }).success) return failure('badRequest')

  const response = await postText(redacted)
  if (response === undefined) return failure('network')
  if (BAD_REQUEST_STATUSES.has(response.status)) return failure('badRequest')
  if (!response.ok) return failure('aiFailed')

  const meds = await readMeds(response, source, redacted)
  if (meds === undefined) return failure('aiFailed')
  return { ok: true, meds, sourceText: redacted, removedCount }
}
