// 환자 화면 시작: 주소 해시 → 페이로드 → 책자 뷰 + 홈 메뉴 문구.
// 어느 단계든 실패하면 { ok: false }로 알리고 예외를 던지지 않는다(오류 화면은 뷰 없이 그린다)
import { decodePayload } from '../booklet/qrDecode.ts'
import { buildView } from '../booklet/view.ts'
import { fixedText } from '../booklet/viewLookup.ts'
import type { BookletView } from '../booklet/viewTypes.ts'
import type { LoadPhrasesResult, PhraseData } from '../phrases/load.ts'
import type { LanguageFile } from '../phrases/schema.ts'
import { MENU_IDS, type MenuId, type MenuLabels } from './menu.ts'

export type BootResult =
  | {
      readonly ok: true
      readonly view: BookletView
      readonly menu: MenuLabels
      /** 홈 상단 띠의 제목(표지 장 제목) */
      readonly title: string
      /** 검증을 마친 문장 데이터(메뉴 화면이 책자 언어 fixed 문구를 찾을 때 쓴다) */
      readonly phrases: PhraseData
    }
  | { readonly ok: false }

const FAILED: BootResult = { ok: false }

/** 해시와 문장 데이터 로더로 환자 화면을 시작한다 */
export function bootPatient(hash: string, loadData: () => LoadPhrasesResult): BootResult {
  const decoded = decodePayload(hash)
  if (!decoded.ok) return FAILED
  const loaded = loadData()
  if (!loaded.ok) return FAILED
  const built = buildView(decoded.payload, loaded.data)
  if (!built.ok) return FAILED
  const menu = menuLabels(loaded.data.languages[built.view.lang])
  const title = built.view.chapters.find((chapter) => chapter.id === 'cover')?.title
  if (menu === undefined || title === undefined) return FAILED
  return { ok: true, view: built.view, menu, title, phrases: loaded.data }
}

// 책자 언어의 메뉴 문구 6개. 하나라도 없으면 undefined
function menuLabels(file: LanguageFile): MenuLabels | undefined {
  const entries = MENU_IDS.map((id): readonly [MenuId, string | undefined] => [
    id,
    fixedText(file, `menu.${id}`),
  ])
  const labels: Partial<Record<MenuId, string>> = Object.fromEntries(entries)
  return isComplete(labels) ? labels : undefined
}

// 메뉴 6개 문구가 모두 있는가
function isComplete(labels: Partial<Record<MenuId, string>>): labels is MenuLabels {
  return MENU_IDS.every((id) => labels[id] !== undefined)
}
