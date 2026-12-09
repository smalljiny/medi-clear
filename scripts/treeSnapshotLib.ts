// 작업 트리 내용 스냅숏 비교 도우미(플랜 R16)
// 스냅숏 = 경로별 { index: "<mode> <blob>" | null, worktree: "<blob>" | null }
// Node 내장 타입 제거로 실행하므로 지울 수 있는 문법만 쓴다

import { createHash } from 'node:crypto'
import { z } from 'zod'

const EntrySchema = z.object({
  index: z.string().nullable(),
  worktree: z.string().nullable(),
})

// z.record는 JSON의 자체 키 `__proto__`를 건너뛰므로 객체 모양만 보고 항목은 키마다 검증한다
const SnapshotObjectSchema = z.custom<Record<string, unknown>>(
  (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
  { message: '스냅숏은 객체여야 한다' },
)

export type SnapshotEntry = z.infer<typeof EntrySchema>
export type Snapshot = Readonly<Record<string, SnapshotEntry>>

export type ChangeKind = 'added' | 'modified' | 'deleted'

export type Change = {
  readonly path: string
  readonly kind: ChangeKind
}

// 자체 키를 모두 보존한다(Object.fromEntries는 `__proto__`도 자체 속성으로 만든다)
export function parseSnapshot(input: unknown): Snapshot {
  const raw = SnapshotObjectSchema.parse(input)
  return Object.fromEntries(
    Object.keys(raw).map((path): [string, SnapshotEntry] => {
      const entry = EntrySchema.safeParse(raw[path])
      if (!entry.success) throw new Error(`스냅숏 항목 형식 오류: ${path}: ${entry.error.message}`)
      return [path, entry.data]
    }),
  )
}

// `git hash-object`와 같은 SHA-1: "blob <길이>\0" + 내용
export function gitBlobHash(content: Buffer): string {
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex')
}

function entryOf(snapshot: Snapshot, path: string): SnapshotEntry | undefined {
  return Object.hasOwn(snapshot, path) ? snapshot[path] : undefined
}

function classify(start: SnapshotEntry | undefined, end: SnapshotEntry | undefined): ChangeKind {
  if (start === undefined) return 'added'
  if (end === undefined) return 'deleted'
  if (start.worktree !== null && end.worktree === null) return 'deleted'
  if (start.worktree === null && end.worktree !== null) return 'added'
  return 'modified'
}

function sameEntry(a: SnapshotEntry | undefined, b: SnapshotEntry | undefined): boolean {
  return a !== undefined && b !== undefined && a.index === b.index && a.worktree === b.worktree
}

// 인덱스 값이나 작업 트리 값 중 하나라도 다르면 변경으로 본다. 결과는 경로 순
export function diffSnapshots(start: Snapshot, end: Snapshot): Change[] {
  const paths = [...new Set([...Object.keys(start), ...Object.keys(end)])].sort()
  return paths.flatMap((path): Change[] => {
    const before = entryOf(start, path)
    const after = entryOf(end, path)
    return sameEntry(before, after) ? [] : [{ path, kind: classify(before, after) }]
  })
}

export function disallowed(changes: readonly Change[], allow: RegExp): Change[] {
  return changes.filter((change) => !allow.test(change.path))
}
