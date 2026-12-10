// 처리 흐름이 쓰는 API 어댑터(계획 S9). 테스트에서는 이 인터페이스를 mock으로 바꿔 끼운다
import { type CallApiResult, callApi } from './aiClient'
import { type OrganizeResponse, OrganizeResponseSchema } from './organizeContract'
import {
  type TranslateRequest,
  type TranslateResponse,
  TranslateResponseSchema,
} from './translateContract'

export interface PipelineApi {
  /** 메모 정리. 재시도하지 않는다(스펙 §3.2) */
  organize(memo: string): Promise<CallApiResult<OrganizeResponse>>
  /** 번역·역번역 묶음 하나. aiFailed·timeout·network면 1번 다시 시도한다 */
  translate(request: TranslateRequest): Promise<CallApiResult<TranslateResponse>>
}

/** 브라우저 기본 어댑터: 서버리스 함수를 callApi로 부른다 */
export const defaultPipelineApi: PipelineApi = {
  organize: (memo) => callApi('/api/organize', { memo }, OrganizeResponseSchema, { retries: 0 }),
  translate: (request) =>
    callApi('/api/translate', request, TranslateResponseSchema, { retries: 1 }),
}
