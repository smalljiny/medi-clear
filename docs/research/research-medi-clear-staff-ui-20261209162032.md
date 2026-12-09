# medi-clear-staff-ui 의료진 화면: Research Report
*Generated: 2026-12-09 | Sources: 8 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: []*

## Executive Summary
WAI-ARIA APG의 grid 패턴은 방향키·Home·End로 안을 움직이는 복합 위젯이며, 안의 여러 포커스 대상 중 하나만 페이지 Tab 순서에 넣고 그 안의 포커스 이동은 작성자가 코드로 관리한다. 반면 table 패턴은 안의 모든 포커스 대상이 Tab 순서에 들어간다([APG Grid Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)). 포커스를 하나만 두고 옮기는 방법(roving tabindex, `tabindex="-1"`)은 APG 키보드 인터페이스 실무에 설명돼 있다([APG keyboard interface](https://github.com/w3c/aria-practices/blob/main/content/practices/keyboard-interface/keyboard-interface-practice.html)). Carbon 데이터 표는 셀 안의 링크·입력 같은 컨트롤을 일반 Tab 순서에 두고, 표에 접근 가능한 이름(`aria-label` 등)을 주도록 권한다([Carbon data table accessibility](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/accessibility)). 줄 번호 textarea는 왼쪽에 번호 칸을 두고 스크롤을 맞추며, 자동 줄바꿈을 꺼야 번호와 줄이 어긋나지 않는다([neko-note](https://neko-note.org/en/react-line-number-textarea-en/)). 접근성 이름은 textarea에 두고 번호 칸은 보조 기술에서 숨긴다([shadcn code editor](https://www.shadcn.io/ui/code-editor)). Playwright는 `@axe-core/playwright`로 자동 접근성 검사를 하되, 자동 검사는 일부 문제만 잡으므로 수동 평가와 키보드 테스트를 함께 권한다([Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing)). React 19의 `useActionState`는 액션의 결과 상태와 대기 상태를 함께 돌려준다([react.dev useActionState](https://react.dev/reference/react/useActionState)). `localStorage` 값은 `useSyncExternalStore`로 구독하면 상태와 저장소가 어긋나지 않는다([56kode](https://www.56kode.com/posts/using-usesyncexternalstore-with-localstorage/)).

## Key Takeaways
- 확인 표는 줄 목록을 Tab 정지점 하나로 두고 ↑↓로 움직이며, 줄 동작 버튼은 Tab으로 간다.
- 메모 편집기는 textarea + `aria-hidden` 번호 칸, `wrap="off"`.
- 접근성은 axe 자동 검사 + 키보드 e2e를 함께 쓴다.
- 이 PC 기억 값은 `useSyncExternalStore` 훅으로 `localStorage`와 맞춘다.

## Sources
1. [APG Grid Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/)
2. [APG Data Grid Examples](https://www.w3.org/WAI/ARIA/apg/patterns/grid/examples/data-grids/)
3. [APG keyboard interface practice](https://github.com/w3c/aria-practices/blob/main/content/practices/keyboard-interface/keyboard-interface-practice.html)
4. [Carbon data table accessibility](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/accessibility)
5. [neko-note — textarea with line numbers in React](https://neko-note.org/en/react-line-number-textarea-en/)
6. [Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing)
7. [react.dev useActionState](https://react.dev/reference/react/useActionState)
8. [56kode — useSyncExternalStore with localStorage](https://www.56kode.com/posts/using-usesyncexternalstore-with-localstorage/)

## Methodology
Searched 6 queries. Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: none. Deep-read 4.
