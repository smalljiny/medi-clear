import { describe, expect, it } from 'vitest'
import type { ApiErrorKind } from '../pipeline/index.ts'
import { apiErrorMessage } from './strings.ko.ts'

describe('apiErrorMessage', () => {
  it.each<[ApiErrorKind, string]>([
    ['timeout', '60초 안에 응답이 없었습니다'],
    ['rateLimited', '잠시 후 다시 시도해 주세요'],
    ['network', '인터넷 연결을 확인해 주세요'],
    ['badRequest', '책자를 만들지 못했습니다. 다시 시도해 주세요'],
    ['aiFailed', '책자를 만들지 못했습니다. 다시 시도해 주세요'],
  ])('%s → "%s"', (kind, message) => {
    expect(apiErrorMessage(kind)).toBe(message)
  })
})
