// 의료진 화면 e2e용 axe 접근성 검사 도우미
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { AxeResults } from 'axe-core'

/** 지금 페이지를 WCAG 2.x A·AA 규칙으로 검사해 위반 목록을 돌려준다 */
export async function axeViolations(page: Page): Promise<AxeResults['violations']> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  return results.violations
}
