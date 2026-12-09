// 작업 트리 내용 스냅숏 비교 도우미(플랜 R16)
// 스냅숏 = 경로별 { index: "<mode> <blob>" | null, worktree: "<blob>" | null }
// Node 내장 타입 제거로 실행하므로 지울 수 있는 문법만 쓴다

import { createHash } from 'node:crypto'
import { z } from 'zod'

const EntrySchema = z.object({
  index: z.string().nullable(),
  worktree: z.string().nullable(),
})

const SnapshotSchema = z.record(z.string(), EntrySchema)

export type SnapshotEntry = z.infer<typeof EntrySchema>
export type Snapshot = Readonly<Record<string, SnapshotEntry>>

export type ChangeKind = 'added' | 'modified' | 'deleted'

export type Change = {
  readonly path: string
  readonly kind: ChangeKind
}

export function parseSnapshot(input: unknown): Snapshot {
  return SnapshotSchema.parse(input)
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
