// 환자 화면 홈 접근성 e2e(spec §3.9): 4개 언어 홈에서 axe 위반이 0건인지 본다
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { fixture, LANG_KEYS, openHome } from './support.ts'

for (const key of LANG_KEYS) {
  test(`patient home has no axe violations for ${key}`, async ({ page }) => {
    await openHome(page, fixture(key).hash)

    const { violations } = await new AxeBuilder({ page }).analyze()

    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([])
  })
}
