// 처방 글자 → 약 표 클라이언트(spec §3.1·§3.5, 계획 G15).
// 개인정보 줄을 지운 글자만 공통 AI 클라이언트로 /api/parse-text에 보내고, 응답 행을 Medication으로 바꾼다
import type { Medication, MedSource } from '../domain'
import { type ApiErrorKind, callApi } from '../pipeline/aiClient'
import { rowToMedication } from './fromTextRow'
import {
  ParseTextRequestSchema,
  ParseTextResponseSchema,
  type ParseTextRow,
} from './parseTextContract'
import { redact } from './redact'

const PARSE_TEXT_ENDPOINT = '/api/parse-text'

/** 실패 이유는 공통 AI 클라이언트의 오류 분류를 그대로 쓴다(spec §3.5) */
export type ParseTextFailureReason = ApiErrorKind

export type ParseTextResult =
  | { ok: true; meds: Medication[]; sourceText: string; removedCount: number }
  | { ok: false; reason: ParseTextFailureReason }

function failure(reason: ParseTextFailureReason): ParseTextResult {
  return { ok: false, reason }
}

/** 응답 행을 약 표로 바꾼다. 한 행이라도 MedicationSchema를 통과하지 못하면 undefined */
function toMeds(
  rows: readonly ParseTextRow[],
  source: MedSource,
  sourceText: string,
): Medication[] | undefined {
  try {
    // rowToMedication은 MedicationSchema를 통과하지 못하면 예외를 던진다
    return rows.map((row) => rowToMedication(row, source, sourceText))
  } catch {
    return undefined
  }
}

/**
 * 처방 글자에서 개인정보 줄을 지우고 /api/parse-text로 약 표를 만든다.
 * - 지운 뒤 비었거나 10,000자를 넘으면 요청하지 않고 badRequest
 * - 요청은 callApi로 한 번만 보낸다(재시도 없음). 실패 이유는 callApi 분류 그대로다:
 *   429 → rateLimited, 그 밖의 4xx(400·403·404·413 등) → badRequest, 5xx 등 → aiFailed,
 *   60초 초과 → timeout, fetch 예외 → network, 2xx인데 JSON·스키마 밖 → aiFailed
 * - 응답 행이 MedicationSchema를 통과하지 못하면 aiFailed
 * 모든 행의 sourceText는 지운 뒤 전체 글자다. 예외를 던지지 않는다
 */
export async function parsePrescriptionText(
  text: string,
  source: MedSource,
  patientName?: string,
): Promise<ParseTextResult> {
  const { text: redacted, removedCount } = redact(text, patientName)
  if (!ParseTextRequestSchema.safeParse({ text: redacted }).success) return failure('badRequest')

  const result = await callApi(PARSE_TEXT_ENDPOINT, { text: redacted }, ParseTextResponseSchema, {
    retries: 0,
  })
  if (!result.ok) return failure(result.error.kind)

  const meds = toMeds(result.data.rows, source, redacted)
  if (meds === undefined) return failure('aiFailed')
  return { ok: true, meds, sourceText: redacted, removedCount }
}
