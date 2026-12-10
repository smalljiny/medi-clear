// 환자 화면 홈 메뉴 id(카드 순서 고정). 문구는 책자 언어 fixed.menu.<id>
export const MENU_IDS = [
  'review',
  'question',
  'callIf',
  'nextVisitMeds',
  'emergency',
  'help',
] as const
export type MenuId = (typeof MENU_IDS)[number]

/** 메뉴 id → 책자 언어 문구 */
export type MenuLabels = Readonly<Record<MenuId, string>>

/** history.state 등 외부 값이 메뉴 id인지 */
export function isMenuId(value: unknown): value is MenuId {
  return typeof value === 'string' && (MENU_IDS as readonly string[]).includes(value)
}
