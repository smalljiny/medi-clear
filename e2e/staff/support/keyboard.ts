// 키보드만 쓰는 e2e 도우미: 지금 포커스 요소 읽기, 조건에 맞는 요소까지 Tab, Tab 순회와 포커스 링 검사
import type { Page } from '@playwright/test'

/** 포커스 링 기준(tokens.css --color-primary #0F62FE, 2px) */
export const FOCUS_RING = { width: '2px', color: 'rgb(15, 98, 254)' } as const

/** Tab 순회 상한(무한 반복 방지) */
export const MAX_TABS = 200

/** 지금 포커스 요소의 요약. body면 tag가 'body'다 */
export interface ActiveInfo {
  readonly tag: string
  readonly type: string
  readonly role: string
  /** aria-label → 연결된 label 글자 → 요소 글자(앞 40자) 순서로 고른 이름 */
  readonly name: string
  /** 문서 안 위치를 나타내는 경로(같은 요소로 돌아왔는지 판정) */
  readonly path: string
  readonly checked: boolean
  readonly outlineWidth: string
  readonly outlineColor: string
  readonly outlineStyle: string
}

/** document.activeElement를 읽는다(상태 읽기만 하고 포커스를 바꾸지 않는다) */
export function activeInfo(page: Page): Promise<ActiveInfo> {
  return page.evaluate(() => {
    const el = document.activeElement ?? document.body
    const labelled = el.getAttribute('aria-label')
    const labels = 'labels' in el ? (el as HTMLInputElement).labels : null
    const labelText = labels?.[0]?.textContent?.trim() || null
    const name = (labelled || labelText || el.textContent || '').trim().slice(0, 40)
    const segments: string[] = []
    let node: Element | null = el
    while (node !== null && node !== document.documentElement) {
      const parent: Element | null = node.parentElement
      const index = parent === null ? 0 : Array.from(parent.children).indexOf(node)
      segments.unshift(`${node.tagName.toLowerCase()}:${index}`)
      node = parent
    }
    const style = getComputedStyle(el)
    return {
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type') ?? '',
      role: el.getAttribute('role') ?? '',
      name,
      path: segments.join('/'),
      checked: el instanceof HTMLInputElement && el.checked,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      outlineStyle: style.outlineStyle,
    }
  })
}

/** Tab을 눌러 조건에 맞는 요소에 닿을 때까지 간다. MAX_TABS 안에 못 닿으면 실패한다 */
export async function tabTo(
  page: Page,
  matches: (info: ActiveInfo) => boolean,
  description: string,
): Promise<ActiveInfo> {
  for (let count = 0; count < MAX_TABS; count += 1) {
    await page.keyboard.press('Tab')
    const info = await activeInfo(page)
    if (matches(info)) return info
  }
  throw new Error(`tabTo: ${description} not reached within ${MAX_TABS} Tabs`)
}

/** 이름이 name인(앞부분 일치 아님, 정확히 같은) 요소 */
export function named(name: string): (info: ActiveInfo) => boolean {
  return (info) => info.name === name
}

/**
 * 지금 위치에서 Tab을 눌러 포커스가 body로 빠지거나 처음 요소로 돌아올 때까지 지나간 요소를 모은다.
 * 날짜·시간 칸처럼 한 요소 안에 Tab 정지점이 여럿이면 activeElement가 연달아 같으므로 한 번만 모은다.
 * MAX_TABS를 넘으면(키보드 함정 의심) 실패한다
 */
export async function tabCycle(page: Page): Promise<ActiveInfo[]> {
  const visited: ActiveInfo[] = []
  for (let count = 0; count < MAX_TABS; count += 1) {
    await page.keyboard.press('Tab')
    const info = await activeInfo(page)
    if (info.tag === 'body') return visited
    const last = visited[visited.length - 1]
    if (info.path === last?.path) continue
    if (info.path === visited[0]?.path) return visited
    visited.push(info)
  }
  throw new Error(`tabCycle: focus did not leave the page within ${MAX_TABS} Tabs`)
}

/** 포커스 링 기준에 맞지 않는 요소를 "tag[name] width color style"로 돌려준다(빈 배열이면 통과) */
export function focusRingFailures(visited: readonly ActiveInfo[]): string[] {
  return visited
    .filter(
      (info) =>
        info.outlineWidth !== FOCUS_RING.width ||
        info.outlineColor !== FOCUS_RING.color ||
        info.outlineStyle !== 'solid',
    )
    .map(
      (info) =>
        `${info.tag}[${info.name}] ${info.outlineWidth} ${info.outlineColor} ${info.outlineStyle}`,
    )
}
