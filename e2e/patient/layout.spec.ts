// 환자 화면 360px 배치 e2e(O4): 4개 언어 × 홈과 6개 메뉴 화면에서 가로 넘침이 없고,
// 누르는 요소(button·a)가 모두 48px 이상이며, 다시 보기 본문 글자가 17px 이상인지 본다
import { expect, type Page, test } from '@playwright/test'
import { fixture, LANG_KEYS, MENU_ORDER, openHome, openMenu } from './support.ts'

const VIEWPORT = { width: 360, height: 780 }
const MIN_TOUCH = 48
const MIN_BODY_FONT = 17

test.use({ viewport: VIEWPORT })

interface Layout {
  readonly scrollWidth: number
  readonly clientWidth: number
  /** 약 시간표 상자들의 오른쪽 끝 중 가장 큰 값(상자가 없으면 0) */
  readonly scheduleRight: number
  /** 높이가 48px보다 작은 보이는 button·a(태그와 글자) */
  readonly smallTargets: readonly string[]
}

async function measureLayout(page: Page): Promise<Layout> {
  return page.evaluate((min) => {
    const smallTargets = Array.from(document.querySelectorAll('button, a'))
      .filter((el) => {
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0 && rect.height < min
      })
      .map((el) => `${el.tagName} "${el.textContent?.trim() ?? ''}"`)
    const scheduleRight = Math.max(
      0,
      ...Array.from(document.querySelectorAll('.patient-schedule')).map(
        (el) => el.getBoundingClientRect().right,
      ),
    )
    const { scrollWidth, clientWidth } = document.documentElement
    return { scrollWidth, clientWidth, scheduleRight, smallTargets }
  }, MIN_TOUCH)
}

async function expectFits(page: Page, where: string): Promise<void> {
  const layout = await measureLayout(page)
  expect(layout.scrollWidth, `${where}: scrollWidth`).toBeLessThanOrEqual(layout.clientWidth)
  expect(layout.clientWidth, `${where}: clientWidth`).toBeLessThanOrEqual(VIEWPORT.width)
  // 시간표는 자기 상자 안에서만 가로로 넘친다(상자 자체는 화면 안)
  expect(layout.scheduleRight, `${where}: schedule box right`).toBeLessThanOrEqual(
    layout.clientWidth,
  )
  expect(layout.smallTargets, `${where}: targets under ${MIN_TOUCH}px`).toEqual([])
}

// 다시 보기 본문(문장·문단·표 칸) 글자 크기 계산값
async function reviewBodyFontSizes(page: Page): Promise<number[]> {
  return page
    .locator('.patient-review :is(p, li, dd, td)')
    .evaluateAll((els) => els.map((el) => Number.parseFloat(getComputedStyle(el).fontSize)))
}

for (const key of LANG_KEYS) {
  test(`360px layout fits for ${key} home and every menu`, async ({ page }) => {
    const { hash } = fixture(key)
    await openHome(page, hash)
    await expectFits(page, `${key} home`)

    for (const menu of MENU_ORDER) {
      await openMenu(page, menu)
      await expectFits(page, `${key} ${menu}`)
      if (menu === 'review') {
        const sizes = await reviewBodyFontSizes(page)
        expect(sizes.length, `${key} review body elements`).toBeGreaterThan(0)
        expect(Math.min(...sizes), `${key} review body font-size`).toBeGreaterThanOrEqual(
          MIN_BODY_FONT,
        )
      }
      await page.goBack()
      await expect(page.locator('.patient-home .patient-card')).toHaveCount(MENU_ORDER.length)
    }
  })
}

// 다음 진료 블록·자유 용법 약이 있는 상태의 다음 진료·약 화면도 360px 안에 들어오는지
for (const key of ['visitTime', 'irregularMed']) {
  test(`360px layout fits for ${key} next visit and meds screen`, async ({ page }) => {
    await openHome(page, fixture(key).hash)
    await openMenu(page, 'nextVisitMeds')
    await expectFits(page, `${key} nextVisitMeds`)
  })
}
