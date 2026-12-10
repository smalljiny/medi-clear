// 처방 입력 3종(KR Core·PDF·글자)을 읽어 RxState나 실패 문구로 바꾼다. 예외를 던지지 않는다
import type { MedSource } from '../../domain/index.ts'
import type { ParseTextResult, parsePrescriptionText } from '../../prescription/fromText.ts'
import type { parseKrCore } from '../../prescription/krcore.ts'
import type { ExtractPdfTextResult } from '../../prescription/pdf.ts'
import type { RxState } from '../state.ts'
import { apiErrorMessage, strings } from '../strings.ko.ts'

const t = strings.prescription

export type ParseKrCoreFn = typeof parseKrCore
export type ExtractPdfTextFn = (file: File) => Promise<ExtractPdfTextResult>
export type ParseTextFn = typeof parsePrescriptionText

/** 읽기 결과: 성공이면 새 처방, 실패면 보일 문구 줄 */
export type ReadOutcome =
  | { readonly ok: true; readonly rx: RxState }
  | { readonly ok: false; readonly lines: readonly string[] }

function fail(...lines: string[]): ReadOutcome {
  return { ok: false, lines }
}

export async function readKrCoreFile(file: File, parse: ParseKrCoreFn): Promise<ReadOutcome> {
  // parseKrCore가 문자열을 JSON으로 읽고 실패하면 notJson을 돌려준다
  const result = parse(await file.text())
  if (!result.ok) return fail(t.notKrCore, t.krcoreReasons[result.reason])
  return {
    ok: true,
    rx: {
      source: 'krcore',
      meds: result.meds,
      errors: result.errors,
      sourceText: result.sourceText,
      removedCount: 0,
    },
  }
}

function fromTextResult(result: ParseTextResult, source: MedSource): ReadOutcome {
  if (!result.ok) return fail(apiErrorMessage(result.reason))
  return {
    ok: true,
    rx: {
      source,
      meds: result.meds,
      errors: [],
      sourceText: result.sourceText,
      removedCount: result.removedCount,
    },
  }
}

export async function readPdfFile(
  file: File,
  extract: ExtractPdfTextFn,
  parseText: ParseTextFn,
  patientName?: string,
): Promise<ReadOutcome> {
  const pdf = await extract(file)
  if (!pdf.ok) return fail(t.pdfReasons[pdf.reason])
  return fromTextResult(await parseText(pdf.text, 'pdf', patientName), 'pdf')
}

export async function readPastedText(
  text: string,
  parseText: ParseTextFn,
  patientName?: string,
): Promise<ReadOutcome> {
  return fromTextResult(await parseText(text, 'text', patientName), 'text')
}
