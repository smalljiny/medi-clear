// 작업 트리 내용 스냅숏 저장·비교(플랜 R16)
//   node scripts/tree-snapshot.ts save <out.json>
//   node scripts/tree-snapshot.ts diff <start.json> <end.json> --allow <regex>
// diff는 변경 목록 전체를 `kind path`로 출력하고, 허용 밖 변경이 있으면 따로 출력한 뒤 exit 1
// 스냅숏 파일은 git이 무시하는 경로(docs/_local/active/<topic>/)에 둔다. 무시되지 않는 경로면 save가 거부한다
// 종료는 process.exitCode로만 정한다(파이프 출력에서 process.exit가 버퍼를 버리지 않도록)

import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  type Change,
  diffSnapshots,
  disallowed,
  gitBlobHash,
  parseSnapshot,
  type Snapshot,
  type SnapshotEntry,
} from './treeSnapshotLib.ts'

const USAGE = [
  '사용법:',
  '  node scripts/tree-snapshot.ts save <out.json>',
  '  node scripts/tree-snapshot.ts diff <start.json> <end.json> --allow <regex>',
]

type Outcome = {
  readonly code: number
  readonly out: readonly string[]
  readonly err: readonly string[]
}

const usageError = (): Outcome => ({ code: 2, out: [], err: USAGE })
const errorOutcome = (message: string): Outcome => ({ code: 2, out: [], err: [message] })

function firstLine(error: unknown): string {
  return error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error)
}

function git(root: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function splitZ(output: string): string[] {
  return output.split('\0').filter((part) => part.length > 0)
}

// `git ls-files -s -z`: "<mode> <blob> <stage>\t<path>". 충돌 중에는 단계별 항목을 모두 잇는다
function readIndex(root: string): Map<string, string> {
  const index = new Map<string, string>()
  for (const line of splitZ(git(root, ['ls-files', '-s', '-z']))) {
    const tab = line.indexOf('\t')
    const [mode, blob] = line.slice(0, tab).split(' ')
    const path = line.slice(tab + 1)
    const value = `${mode} ${blob}`
    const prev = index.get(path)
    index.set(path, prev === undefined ? value : `${prev},${value}`)
  }
  return index
}

// 작업 트리 값 "<mode> <blob>". mode는 git과 같은 120000(링크)·100755(실행)·100644.
// 심볼릭 링크는 git처럼 링크 대상 문자열을 해시한다. 없거나 디렉터리(서브모듈·중첩 저장소)면 null
function worktreeValue(root: string, path: string): string | null {
  const full = join(root, path)
  try {
    const stat = lstatSync(full)
    if (stat.isSymbolicLink()) return `120000 ${gitBlobHash(Buffer.from(readlinkSync(full)))}`
    if (!stat.isFile()) return null
    const mode = (stat.mode & 0o111) !== 0 ? '100755' : '100644'
    return `${mode} ${gitBlobHash(readFileSync(full))}`
  } catch {
    return null
  }
}

function takeSnapshot(root: string): Snapshot {
  const index = readIndex(root)
  const listed = splitZ(git(root, ['ls-files', '-co', '--exclude-standard', '-z']))
  const paths = [...new Set([...index.keys(), ...listed])].sort()
  return Object.fromEntries(
    paths.map((path): [string, SnapshotEntry] => [
      path,
      { index: index.get(path) ?? null, worktree: worktreeValue(root, path) },
    ]),
  )
}

function readSnapshot(file: string): Snapshot | string {
  try {
    return parseSnapshot(JSON.parse(readFileSync(file, 'utf8')))
  } catch (error) {
    return `스냅숏을 읽을 수 없습니다: ${file} (${firstLine(error)})`
  }
}

function isIgnored(root: string, path: string): boolean {
  try {
    git(root, ['check-ignore', '-q', '--', path])
    return true
  } catch {
    return false
  }
}

function formatChanges(changes: readonly Change[]): string[] {
  return changes.map((c) => `${c.kind} ${c.path}`)
}

function runSave(args: readonly string[]): Outcome {
  const [out] = args
  if (out === undefined || args.length !== 1) return usageError()
  try {
    const root = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim()
    const outPath = resolve(out)
    if (!isIgnored(root, outPath)) {
      return errorOutcome(
        `스냅숏 경로가 git 무시 경로가 아닙니다(자기 자신이 변경으로 잡힘): ${outPath}`,
      )
    }
    writeFileSync(outPath, `${JSON.stringify(takeSnapshot(root), null, 2)}\n`, 'utf8')
    return { code: 0, out: [`스냅숏 저장: ${outPath}`], err: [] }
  } catch (error) {
    return errorOutcome(`스냅숏을 만들 수 없습니다: ${firstLine(error)}`)
  }
}

function runDiff(args: readonly string[]): Outcome {
  const [startFile, endFile, flag, allowSource] = args
  if (
    startFile === undefined ||
    endFile === undefined ||
    flag !== '--allow' ||
    allowSource === undefined ||
    args.length !== 4
  ) {
    return usageError()
  }
  const start = readSnapshot(startFile)
  if (typeof start === 'string') return errorOutcome(start)
  const end = readSnapshot(endFile)
  if (typeof end === 'string') return errorOutcome(end)
  let allow: RegExp
  try {
    allow = new RegExp(allowSource)
  } catch {
    return errorOutcome(`--allow 정규식이 올바르지 않습니다: ${allowSource}`)
  }
  const changes = diffSnapshots(start, end)
  const outside = disallowed(changes, allow)
  const report = ['변경 목록:', ...(changes.length === 0 ? ['(없음)'] : formatChanges(changes))]
  if (outside.length > 0) {
    return { code: 1, out: report, err: ['허용 밖 변경:', ...formatChanges(outside)] }
  }
  return { code: 0, out: report, err: [] }
}

function run(argv: readonly string[]): Outcome {
  const [command, ...rest] = argv
  if (command === 'save') return runSave(rest)
  if (command === 'diff') return runDiff(rest)
  return usageError()
}

const outcome = run(process.argv.slice(2))
if (outcome.out.length > 0) process.stdout.write(`${outcome.out.join('\n')}\n`)
if (outcome.err.length > 0) process.stderr.write(`${outcome.err.join('\n')}\n`)
process.exitCode = outcome.code
