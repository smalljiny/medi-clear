// 언어 파일 하나를 선언된 계약과 대조하는 검사 함수들과, 이를 묶은 checkLanguageFiles.
// 모든 계약 검사 함수는 언어 파일 하나만 받는다 — 다른 언어를 기준으로 삼지 않는다(R15).
// 공개 데이터 경로(loadPhrases)에서 쓰이므로 어떤 입력에도 예외를 던지지 않는다.
import type { z } from 'zod'
import {
  DOTLESS_KEY,
  EXPECTED_PLACEHOLDERS,
  FIXED_KEYS,
  LANG5,
  type Lang5,
  type LanguageFile,
  LanguageFileSchema,
  type PlaceholderContract,
  SECTION_KEYS,
  TEMPLATE_KEYS,
  TOP_LEVEL_KEYS,
} from './schema'

type PlainObject = Readonly<Record<string, unknown>>

export interface ContractDiff {
  readonly path: string
  readonly kind: 'missing' | 'extra'
}

export interface PlaceholderScan {
  readonly names: readonly string[]
  readonly malformed: readonly string[]
}

export interface PlaceholderIssue {
  readonly path: string
  /** 영역 안의 키(예: `dose`, `NO_ALCOHOL`, `help.119.name`) */
  readonly template: string
  readonly missing: readonly string[]
  readonly extra: readonly string[]
  readonly malformed: readonly string[]
}

export interface LanguageIssue {
  readonly lang: Lang5
  readonly path: string
  readonly message: string
}

export interface LanguageCheckResult {
  readonly valid: Partial<Record<Lang5, LanguageFile>>
  readonly errors: readonly LanguageIssue[]
}

// 빈 배열을 허용하는 경로(th 출처 미확보 허용, Q-2)
const EMPTY_ALLOWED = new Set(['meta.sources'])

// 이중 중괄호 → 단일 중괄호 → 짝 없는 중괄호 순으로 잡는다
const BRACE_TOKEN = /\{\{[^{}]*\}\}|\{[^{}]*\}|[{}]/g
const VALID_PLACEHOLDER = /^\{([a-z][A-Za-z0-9]*)\}$/

export function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 점 경로의 한 단계. 점이 있거나 빈 키는 정상 경로와 섞이지 않게 `["a.b"]`로 쓴다
function join(parent: string, key: string): string {
  if (!DOTLESS_KEY.test(key)) return `${parent}[${JSON.stringify(key)}]`
  return parent === '' ? key : `${parent}.${key}`
}

// 이미 렌더링된 상대 경로 앞에 영역 이름을 붙인다
const withPrefix = (prefix: string, path: string) =>
  path.startsWith('[') ? `${prefix}${path}` : `${prefix}.${path}`

interface FlatEntry {
  readonly path: string
  readonly value: unknown
}

// 중첩 객체를 잎 값과 그 경로의 쌍으로 펼친다(빈 객체는 항목을 만들지 않음)
function flattenEntries(obj: unknown, prefix: string): FlatEntry[] {
  if (!isPlainObject(obj)) return []
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = join(prefix, key)
    return isPlainObject(value) ? flattenEntries(value, path) : [{ path, value }]
  })
}

const unique = (items: readonly string[]) => [...new Set(items)]

// 실제 경로·기대 경로(모두 전체 점 경로)를 비교한다
function diffPaths(actual: readonly string[], expected: readonly string[]): ContractDiff[] {
  const actualSet = new Set(actual)
  const expectedSet = new Set(expected)
  return [
    ...expected
      .filter((path) => !actualSet.has(path))
      .map((path) => ({ path, kind: 'missing' as const })),
    ...actual
      .filter((path) => !expectedSet.has(path))
      .map((path) => ({ path, kind: 'extra' as const })),
  ]
}

// 계약에 선언된 키(점 경로 가능)를 전체 경로로 바꾼다
const keyPaths = (prefix: string, keys: readonly string[]) =>
  keys.map((key) => key.split('.').reduce(join, prefix))

// 원본 객체의 바로 아래 키를 전체 경로로 바꾼다(점·빈 키는 따옴표 경로)
const childPaths = (prefix: string, obj: PlainObject) =>
  Object.keys(obj).map((key) => join(prefix, key))

/** 중첩 객체를 잎 값의 점 경로 목록으로 펼친다(빈 객체는 경로를 만들지 않음, R1). */
export function flattenKeys(obj: unknown, prefix = ''): string[] {
  return flattenEntries(obj, prefix).map((entry) => entry.path)
}

/** 원본 언어 파일 하나를 R15 계약과 대조해 빠진 키·추가 키를 점 경로로 돌려준다. */
export function compareToContract(file: unknown): ContractDiff[] {
  const topLevel = keyPaths('', TOP_LEVEL_KEYS)
  if (!isPlainObject(file)) return diffPaths([], topLevel)
  const sectionDiffs = Object.entries(SECTION_KEYS).flatMap(([section, keys]) => {
    const value = file[section]
    return isPlainObject(value)
      ? diffPaths(childPaths(section, value), keyPaths(section, keys))
      : []
  })
  const fixed = file.fixed
  const fixedDiffs = isPlainObject(fixed)
    ? diffPaths(flattenKeys(fixed, 'fixed'), keyPaths('fixed', FIXED_KEYS))
    : []
  return [...diffPaths(childPaths('', file), topLevel), ...sectionDiffs, ...fixedDiffs]
}

/** 문장에서 `{name}` 자리 표시자 이름 집합과 형식 오류 토큰을 뽑는다. */
export function placeholders(text: string): PlaceholderScan {
  const tokens = text.match(BRACE_TOKEN) ?? []
  const names = tokens.flatMap((token) => VALID_PLACEHOLDER.exec(token)?.[1] ?? [])
  const malformed = tokens.filter((token) => !VALID_PLACEHOLDER.test(token))
  return { names: unique(names), malformed }
}

function placeholderIssue(
  path: string,
  template: string,
  text: string,
  expected: readonly string[],
): PlaceholderIssue[] {
  const { names, malformed } = placeholders(text)
  const missing = expected.filter((name) => !names.includes(name))
  const extra = names.filter((name) => !expected.includes(name))
  if (missing.length === 0 && extra.length === 0 && malformed.length === 0) return []
  return [{ path, template, missing, extra, malformed }]
}

// 영역 아래 문자열 잎마다 기대 집합(없음)과 대조한다
function scanSentences(section: string, value: unknown): PlaceholderIssue[] {
  return flattenEntries(value, '').flatMap(({ path, value: text }) =>
    typeof text === 'string' ? placeholderIssue(withPrefix(section, path), path, text, []) : [],
  )
}

// 자리 표시자를 둘 수 없는 영역(문장·사전 값). 사전 값은 복용 문장과 화면에 그대로 들어간다
const PLAIN_SECTIONS = ['education', 'fixed', 'units', 'slots', 'meals', 'departments'] as const

/**
 * 언어 파일 하나의 틀마다 자리 표시자 집합이 기대 집합과 같은지 본다.
 * `education`·`fixed` 문장과 `units`·`slots`·`meals`·`departments` 값에 자리 표시자가 있어도 보고한다.
 */
export function checkExpectedPlaceholders(
  file: unknown,
  expected: PlaceholderContract,
): PlaceholderIssue[] {
  if (!isPlainObject(file)) return []
  const templates = file.templates
  const templateIssues = isPlainObject(templates)
    ? TEMPLATE_KEYS.flatMap((key) => {
        const text = templates[key]
        return typeof text === 'string'
          ? placeholderIssue(join('templates', key), key, text, expected[key])
          : []
      })
    : []
  return [
    ...templateIssues,
    ...PLAIN_SECTIONS.flatMap((section) => scanSentences(section, file[section])),
  ]
}

function emptyPaths(value: unknown, path: string): string[] {
  if (typeof value === 'string') return value.trim() === '' ? [path] : []
  if (Array.isArray(value)) {
    if (value.length === 0) return EMPTY_ALLOWED.has(path) ? [] : [path]
    return value.flatMap((item, index) => emptyPaths(item, join(path, String(index))))
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value)
    if (entries.length === 0) return [path]
    return entries.flatMap(([key, child]) => emptyPaths(child, join(path, key)))
  }
  return []
}

/** 언어 파일 하나에서 빈 문자열(trim 기준)·빈 배열·빈 객체 경로를 찾는다(`meta.sources` 빈 배열 제외). */
export function findEmptyValues(file: unknown): string[] {
  if (!isPlainObject(file)) return []
  return Object.entries(file).flatMap(([key, value]) => emptyPaths(value, key))
}

/** 주어진 코드 중 선언된 코드 목록에 없는 것을 중복 없이 돌려준다. */
export function findUnknownCodes(codes: readonly string[], declared: readonly string[]): string[] {
  const known = new Set(declared)
  return unique(codes.filter((code) => !known.has(code)))
}

// Zod 이슈를 점 경로 오류로 바꾼다. unrecognized_keys는 키마다 펼친다.
function zodIssues(issues: readonly z.core.$ZodIssue[]): { path: string; message: string }[] {
  return issues.flatMap((issue) => {
    const parent = issue.path.reduce<string>((acc, part) => join(acc, String(part)), '')
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ path: join(parent, key), message: '선언되지 않은 키' }))
    }
    return [{ path: parent, message: issue.message }]
  })
}

function describePlaceholderIssue(issue: PlaceholderIssue): string {
  const parts: readonly (readonly [string, readonly string[]])[] = [
    ['빠진 자리 표시자', issue.missing],
    ['알 수 없는 자리 표시자', issue.extra],
    ['형식 오류', issue.malformed],
  ]
  return parts
    .filter(([, list]) => list.length > 0)
    .map(([label, list]) => `${label}: ${list.join(', ')}`)
    .join('; ')
}

// 파일에 적힌 언어(meta.lang)가 검사 중인 언어와 다르면 보고한다(잘못 복사한 파일 차단)
function langMismatch(lang: Lang5, file: unknown): { path: string; message: string }[] {
  if (!isPlainObject(file) || !isPlainObject(file.meta)) return []
  const declared = file.meta.lang
  if (typeof declared !== 'string' || declared === lang) return []
  return [{ path: 'meta.lang', message: `파일 언어 불일치: meta.lang=${declared}, 기대=${lang}` }]
}

// 언어 파일 하나의 검사 결과(같은 경로 오류는 처음 것만 남긴다)
function checkOne(
  lang: Lang5,
  file: unknown,
): { data: LanguageFile | undefined; errors: LanguageIssue[] } {
  const parsed = LanguageFileSchema.safeParse(file)
  const found = [
    ...(parsed.success ? [] : zodIssues(parsed.error.issues)),
    ...langMismatch(lang, file),
    ...compareToContract(file).map(({ path, kind }) => ({
      path,
      message: kind === 'missing' ? '계약에 있는 키가 없음' : '계약에 없는 키',
    })),
    ...checkExpectedPlaceholders(file, EXPECTED_PLACEHOLDERS).map((issue) => ({
      path: issue.path,
      message: describePlaceholderIssue(issue),
    })),
    ...findEmptyValues(file).map((path) => ({ path, message: '빈 값' })),
  ]
  const seen = new Set<string>()
  const errors = found.flatMap(({ path, message }) => {
    if (seen.has(path)) return []
    seen.add(path)
    return [{ lang, path, message }]
  })
  return { data: parsed.success && errors.length === 0 ? parsed.data : undefined, errors }
}

/**
 * 5개 언어 원본 객체를 언어마다 독립적으로 검사한다:
 * Zod 구조 → 파일 언어 일치 → 계약 대비 빠진 키·추가 키 → 기대 자리 표시자 → 빈 값.
 * 오류가 난 언어만 `valid`에서 빠진다. 원본 텍스트 중복 키는 검사하지 않는다(R14).
 */
export function checkLanguageFiles(raw: Record<Lang5, unknown>): LanguageCheckResult {
  // 계약 위반 호출(객체가 아닌 raw)에도 예외 없이 5개 언어 오류로 보고한다
  const source: unknown = raw
  const files = isPlainObject(source) ? source : {}
  return LANG5.reduce<LanguageCheckResult>(
    (acc, lang) => {
      const { data, errors } = checkOne(lang, files[lang])
      return {
        valid: data === undefined ? acc.valid : { ...acc.valid, [lang]: data },
        errors: [...acc.errors, ...errors],
      }
    },
    { valid: {}, errors: [] },
  )
}
