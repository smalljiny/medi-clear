// 메뉴 화면이 뷰에서 쓰는 조회: id로 장 찾기, 응급 카드에 보일 항목 목록
import type {
  BilingualText,
  BookletView,
  Chapter,
  ChapterId,
  EmergencyChapter,
} from '../../booklet/viewTypes.ts'

type ChapterOf<Id extends ChapterId> = Extract<Chapter, { id: Id }>

/** 뷰에서 id로 장 하나를 찾는다(없으면 undefined) */
export function findChapter<Id extends ChapterId>(
  view: BookletView,
  id: Id,
): ChapterOf<Id> | undefined {
  return view.chapters.find((chapter): chapter is ChapterOf<Id> => chapter.id === id)
}

/** 앞뒤 공백을 지운 값. 없거나 비면 undefined(빈 값을 보이지 않는다) */
export function present(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

export interface EmergencyRow {
  readonly key: 'procedures' | 'meds' | 'allergies' | 'wardPhone'
  readonly label: BilingualText
  /** 한국어 값(약은 여러 개). 비어 있지 않은 행만 돌려준다 */
  readonly values: readonly string[]
}

/** 응급 카드에 보일 항목(수술·시술 → 약 → 알레르기 → 병동 전화 순서, 값이 있는 것만) */
export function emergencyRows(chapter: EmergencyChapter): readonly EmergencyRow[] {
  const { labels } = chapter
  const one = (value: string | undefined): readonly string[] => {
    const text = present(value)
    return text === undefined ? [] : [text]
  }
  const rows: readonly EmergencyRow[] = [
    { key: 'procedures', label: labels.procedures, values: one(chapter.procedures) },
    { key: 'meds', label: labels.meds, values: chapter.meds },
    { key: 'allergies', label: labels.allergies, values: one(chapter.allergies) },
    { key: 'wardPhone', label: labels.wardPhone, values: one(chapter.wardPhone) },
  ]
  return rows.filter((row) => row.values.length > 0)
}
