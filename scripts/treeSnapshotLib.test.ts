import { describe, expect, it } from 'vitest'
import {
  diffSnapshots,
  disallowed,
  gitBlobHash,
  parseSnapshot,
  type Snapshot,
} from './treeSnapshotLib.ts'

const TRACKED = { index: '100644 aaa', worktree: 'aaa' }

describe('diffSnapshots', () => {
  it('변경이 없으면 빈 목록', () => {
    const snap: Snapshot = { 'a.txt': TRACKED }
    expect(diffSnapshots(snap, { ...snap })).toEqual([])
  })

  it('추가: 시작에 없고 끝에 미추적 파일 → added', () => {
    const end: Snapshot = { 'a.txt': TRACKED, 'new.txt': { index: null, worktree: 'bbb' } }
    expect(diffSnapshots({ 'a.txt': TRACKED }, end)).toEqual([{ path: 'new.txt', kind: 'added' }])
  })

  it('수정: 추적 파일의 작업 트리 해시가 바뀌면 modified', () => {
    const end: Snapshot = { 'a.txt': { index: '100644 aaa', worktree: 'ccc' } }
    expect(diffSnapshots({ 'a.txt': TRACKED }, end)).toEqual([{ path: 'a.txt', kind: 'modified' }])
  })

  it('삭제: 끝에 작업 트리가 null이면 deleted', () => {
    const end: Snapshot = { 'a.txt': { index: '100644 aaa', worktree: null } }
    expect(diffSnapshots({ 'a.txt': TRACKED }, end)).toEqual([{ path: 'a.txt', kind: 'deleted' }])
  })

  it('삭제: 인덱스에서도 빠져 경로가 없어지면 deleted', () => {
    expect(diffSnapshots({ 'a.txt': TRACKED }, {})).toEqual([{ path: 'a.txt', kind: 'deleted' }])
  })

  it('이동: A 삭제 + B 추가', () => {
    const end: Snapshot = { 'b.txt': { index: '100644 aaa', worktree: 'aaa' } }
    expect(diffSnapshots({ 'a.txt': TRACKED }, end)).toEqual([
      { path: 'a.txt', kind: 'deleted' },
      { path: 'b.txt', kind: 'added' },
    ])
  })

  it('검증 예 1: 상태가 계속 " M"인 채 내용만 바뀐 파일 → modified', () => {
    // 시작 때 이미 인덱스(HEAD)와 다른 작업 트리 내용(" M")이고, 끝에도 " M"이지만 내용이 또 바뀌었다
    const start: Snapshot = { 'docs/design/DESIGN.md': { index: '100644 head', worktree: 'm1' } }
    const end: Snapshot = { 'docs/design/DESIGN.md': { index: '100644 head', worktree: 'm2' } }
    expect(diffSnapshots(start, end)).toEqual([{ path: 'docs/design/DESIGN.md', kind: 'modified' }])
  })

  it('검증 예 2: 시작 때 있던 상태 줄이 사라진 파일(HEAD 내용으로 되돌림) → modified', () => {
    // 시작 때 " M"(작업 트리 m1), 끝에는 HEAD와 같은 내용이라 git status에 나오지 않는다
    const start: Snapshot = { '.gitignore': { index: '100644 head', worktree: 'm1' } }
    const end: Snapshot = { '.gitignore': { index: '100644 head', worktree: 'head' } }
    expect(diffSnapshots(start, end)).toEqual([{ path: '.gitignore', kind: 'modified' }])
  })

  it('스테이징만 변경: 작업 트리는 같고 인덱스 blob이 다르면 modified', () => {
    const start: Snapshot = { 'a.txt': { index: '100644 aaa', worktree: 'ddd' } }
    const end: Snapshot = { 'a.txt': { index: '100644 ddd', worktree: 'ddd' } }
    expect(diffSnapshots(start, end)).toEqual([{ path: 'a.txt', kind: 'modified' }])
  })

  it('결과는 경로 순으로 정렬한다', () => {
    const end: Snapshot = {
      'z.txt': { index: null, worktree: '1' },
      'b.txt': { index: null, worktree: '2' },
    }
    expect(diffSnapshots({}, end).map((c) => c.path)).toEqual(['b.txt', 'z.txt'])
  })
})

describe('disallowed', () => {
  it('허용 정규식에 맞지 않는 변경만 돌려준다', () => {
    const changes = [
      { path: 'fixtures/examples/a.json', kind: 'added' as const },
      { path: 'src/main.tsx', kind: 'modified' as const },
    ]
    expect(disallowed(changes, /^fixtures\//)).toEqual([{ path: 'src/main.tsx', kind: 'modified' }])
  })

  it("'^$'는 모든 변경을 허용 밖으로 본다", () => {
    const changes = [{ path: 'a.txt', kind: 'modified' as const }]
    expect(disallowed(changes, /^$/)).toEqual(changes)
  })
})

describe('gitBlobHash', () => {
  it('빈 파일은 git hash-object와 같은 값', () => {
    expect(gitBlobHash(Buffer.alloc(0))).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
  })

  it('내용이 있는 파일도 git hash-object와 같은 값', () => {
    // printf 'hello\n' | git hash-object --stdin
    expect(gitBlobHash(Buffer.from('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
  })
})

describe('parseSnapshot', () => {
  it('올바른 스냅숏 JSON을 받아들인다', () => {
    const snap = { 'a.txt': { index: '100644 aaa', worktree: null } }
    expect(parseSnapshot(snap)).toEqual(snap)
  })

  it('__proto__ 파일 경로도 자체 키로 보존하고 변경을 잡는다', () => {
    const start = parseSnapshot(
      JSON.parse('{"__proto__": {"index": "100644 aaa", "worktree": "aaa"}}'),
    )
    expect(Object.keys(start)).toEqual(['__proto__'])
    const end = parseSnapshot(
      JSON.parse('{"__proto__": {"index": "100644 aaa", "worktree": "bbb"}}'),
    )
    expect(diffSnapshots(start, end)).toEqual([{ path: '__proto__', kind: 'modified' }])
    expect(diffSnapshots(start, parseSnapshot({}))).toEqual([
      { path: '__proto__', kind: 'deleted' },
    ])
  })

  it('형식이 틀리면 예외를 던진다', () => {
    expect(() => parseSnapshot({ 'a.txt': { index: 1 } })).toThrow(/a\.txt/)
    expect(() => parseSnapshot([])).toThrow()
    expect(() => parseSnapshot(null)).toThrow()
  })
})
