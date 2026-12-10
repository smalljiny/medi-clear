// 환자 화면 e2e 공통 도우미: 픽스처(Vitest 파일 스냅숏) 읽기와 홈·메뉴 화면 열기.
// 앱 모듈을 import하지 않는다(픽스처 JSON과 화면 구조만 쓴다)
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { z } from 'zod'

const FixtureSchema = z.object({
  example: z.string(),
  lang: z.enum(['en', 'zh', 'vi', 'th']),
  hash: z.string().min(1),
  callIf: z.number().int().nonnegative(),
  wardPhone: z.string().min(1),
  nextVisit: z
    .object({ date: z.string(), time: z.string().optional(), deptCode: z.string().optional() })
    .nullable(),
  irregularMeds: z.number().int().nonnegative(),
})
export type PatientFixture = z.infer<typeof FixtureSchema>

export const FIXTURES: Readonly<Record<string, PatientFixture>> = z
  .record(z.string(), FixtureSchema)
  .parse(JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/payloads.json'), 'utf8')))

/** 픽스처 하나(없으면 던진다) */
export function fixture(key: string): PatientFixture {
  const found = FIXTURES[key]
  if (found === undefined) throw new Error(`unknown patient fixture: ${key}`)
  return found
}

/** 언어별 픽스처 키(책자 언어 4종) */
export const LANG_KEYS = ['en', 'zh', 'vi', 'th'] as const

/** 홈 카드 순서(src/patient/menu.ts MENU_IDS와 같다) */
export const MENU_ORDER = [
  'review',
  'question',
  'callIf',
  'nextVisitMeds',
  'emergency',
  'help',
] as const
export type MenuName = (typeof MENU_ORDER)[number]

/** 환자 화면 주소로 홈을 열고 카드가 그려지기를 기다린다 */
export async function openHome(page: Page, hash: string): Promise<void> {
  await page.goto(`/p/#${hash}`)
  await expect(page.locator('.patient-home .patient-card')).toHaveCount(MENU_ORDER.length)
  await page.evaluate(async () => {
    await document.fonts.ready
  })
}

/** 홈에서 메뉴 카드를 눌러 메뉴 화면을 열고, 제목(h1)에 초점이 오기를 기다린다 */
export async function openMenu(page: Page, menu: MenuName): Promise<void> {
  await page.locator('.patient-home .patient-card').nth(MENU_ORDER.indexOf(menu)).click()
  await expect(page.locator('main h1')).toBeFocused()
}
