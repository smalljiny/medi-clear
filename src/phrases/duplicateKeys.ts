// 원본 JSON 텍스트의 중복 키 검사기(배포 전 테스트 전용).
// JSON.parse는 중복 키를 뒤 값으로 덮어써 알 수 없으므로, 작은 토크나이저로
// 객체마다 키 집합을 유지하며 직접 읽는다. 깨진 JSON이면 예외를 던진다.

export interface DuplicateKey {
  readonly path: string
  readonly key: string
}

const WHITESPACE = new Set([' ', '\t', '\n', '\r'])
// sticky(y) 정규식으로 현재 위치에서만 맞춰 본다(텍스트를 잘라 복사하지 않아 O(n))
const NUMBER_PATTERN = /-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y
// 제어 문자는 토큰을 JSON.parse로 풀 때 거부된다
const STRING_PATTERN = /"(?:[^"\\]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y
const LITERALS = ['true', 'false', 'null'] as const

// 부모 경로 뒤에 키(또는 배열 인덱스)를 점으로 잇는다
const childPath = (path: string, key: string) => (path === '' ? key : `${path}.${key}`)

class Scanner {
  private readonly text: string
  private pos = 0
  private readonly found: DuplicateKey[] = []

  constructor(text: string) {
    this.text = text
  }

  run(): DuplicateKey[] {
    this.value('')
    this.skipSpace()
    if (this.pos !== this.text.length) this.fail('값 뒤에 남은 문자')
    return this.found
  }

  private fail(reason: string): never {
    throw new SyntaxError(`깨진 JSON: ${reason} (위치 ${this.pos})`)
  }

  private skipSpace(): void {
    while (WHITESPACE.has(this.text.charAt(this.pos))) this.pos += 1
  }

  private peek(): string {
    this.skipSpace()
    return this.text.charAt(this.pos)
  }

  private expect(char: string): void {
    if (this.peek() !== char) this.fail(`'${char}' 필요`)
    this.pos += 1
  }

  private value(path: string): void {
    const char = this.peek()
    if (char === '{') this.object(path)
    else if (char === '[') this.array(path)
    else if (char === '"') this.string()
    else this.scalar()
  }

  private object(path: string): void {
    this.expect('{')
    // 이 객체 하나의 키 집합(중첩 객체는 재귀 호출마다 새 집합)
    const keys = new Set<string>()
    if (this.peek() === '}') {
      this.pos += 1
      return
    }
    for (;;) {
      if (this.peek() !== '"') this.fail('키는 문자열이어야 함')
      const key = this.string()
      if (keys.has(key)) this.found.push({ path: childPath(path, key), key })
      keys.add(key)
      this.expect(':')
      this.value(childPath(path, key))
      if (this.peek() === ',') {
        this.pos += 1
        continue
      }
      this.expect('}')
      return
    }
  }

  private array(path: string): void {
    this.expect('[')
    if (this.peek() === ']') {
      this.pos += 1
      return
    }
    for (let index = 0; ; index += 1) {
      this.value(childPath(path, String(index)))
      if (this.peek() === ',') {
        this.pos += 1
        continue
      }
      this.expect(']')
      return
    }
  }

  private matchHere(pattern: RegExp): string | undefined {
    pattern.lastIndex = this.pos
    return pattern.exec(this.text)?.[0]
  }

  // 문자열 토큰을 읽고 이스케이프를 푼 값을 돌려준다
  private string(): string {
    const token = this.matchHere(STRING_PATTERN)
    if (token === undefined) this.fail('잘못된 문자열')
    this.pos += token.length
    return JSON.parse(token) as string
  }

  private scalar(): void {
    const literal = LITERALS.find((word) => this.text.startsWith(word, this.pos))
    if (literal !== undefined) {
      this.pos += literal.length
      return
    }
    const token = this.matchHere(NUMBER_PATTERN)
    if (token === undefined) this.fail('알 수 없는 값')
    this.pos += token.length
  }
}

/** 원본 JSON 텍스트에서 같은 객체 안에 두 번 이상 나온 키를 찾는다. 깨진 JSON이면 예외. */
export function findDuplicateKeys(text: string): DuplicateKey[] {
  return new Scanner(text).run()
}
