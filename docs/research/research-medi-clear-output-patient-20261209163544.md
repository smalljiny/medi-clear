# medi-clear-output-patient A4 책자·QR·환자 화면: Research Report
*Generated: 2026-12-09 | Sources: 8 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: []*

## Executive Summary
크롬은 인쇄할 때 `position: fixed` 상자를 모든 쪽에 반복해 그리므로, 모든 쪽 바닥글을 고정 요소 하나로 만들 수 있다([turbo-html2pdf paged media](https://github.com/miaskiewicz/turbo-html2pdf/blob/main/docs/paged-media.md), [Stack Overflow](https://stackoverflow.com/questions/1360869/how-to-use-html-to-print-header-and-footer-on-every-printed-page-of-a-document)). 표 머리글은 진짜 `<thead>`(`display: table-header-group`)여야 쪽마다 반복되고, `break-inside: avoid`로 줄이 쪽 경계에서 잘리는 것을 막는다. 크롬은 `@page` 여백 상자와 `counter(pages)`를 스스로 구현하지 않아 "3/12쪽" 같은 쪽 번호는 만들 수 없다([Galley PDF](https://galleypdf.com/blog/repeat-table-headers/)). QR 버전 40의 바이트 모드 용량은 레벨 L 2,953바이트, 레벨 M 2,331바이트이며 UTF-8에서 중국어 글자는 3바이트다([qr.technology](https://qr.technology/learn/qr-code-capacity/)). 실제 스캔이 편한 URL 길이는 훨씬 짧다는 의견도 있다([Lenkli](https://lenkli.com/questions/what-is-the-maximum-url-length-a-qr-code-can-hold)). lz-string의 `compressToEncodedURIComponent`는 URI에 안전한 base64 계열 문자열을 만들고, 원래 `compress` 결과보다 약 2.7배 길다([pieroxy lz-string guide](https://pieroxy.net/blog/pages/lz-string/guide.html)). vite-plugin-pwa(generateSW)는 workbox-build로 빌드 결과를 훑어 기본적으로 css·js·html만 precache 목록에 넣는다([vite-plugin-pwa precache](https://github.com/vite-pwa/vite-plugin-pwa/blob/main/docs/guide/service-worker-precache.md)). iCalendar는 RFC 5545로 표준화된 텍스트 형식이며 브라우저에서 Blob으로 만들어 내려받을 수 있다([IONOS](https://www.ionos.com/digitalguide/websites/web-development/icalendar/), [DEV](https://dev.to/countmydays/add-to-calendar-from-the-browser-generating-ics-files-for-countdown-dates-5hf9)). 비라틴 문자를 인쇄하려면 해당 글리프가 있는 글꼴을 넣어야 하며, 없으면 빈 상자로 찍힌다([pdf4.dev](https://pdf4.dev/blog/multilingual-pdf-from-html)).

## Key Takeaways
- 모든 쪽 고지문은 `position: fixed` 바닥글, 기록표는 `<thead>` 반복, 줄 단위 `break-inside: avoid`.
- 쪽 번호·쪽 단위 미리보기는 크롬이 계산하지 않으므로 장 단위 미리보기로 둔다.
- QR 상한 2,331바이트(40-M)는 다바이트 언어에서 빨리 찬다. 실측이 필요하다.
- precache 기본 범위는 css·js·html이다. 글꼴은 따로 정한다.
- .ics는 RFC 5545 텍스트를 Blob으로 내려받는다.

## Sources
1. [turbo-html2pdf — paged media](https://github.com/miaskiewicz/turbo-html2pdf/blob/main/docs/paged-media.md)
2. [Stack Overflow — header and footer on every printed page](https://stackoverflow.com/questions/1360869/how-to-use-html-to-print-header-and-footer-on-every-printed-page-of-a-document)
3. [Galley PDF — repeat table headers in Chrome PDF](https://galleypdf.com/blog/repeat-table-headers/)
4. [qr.technology — QR capacity by version](https://qr.technology/learn/qr-code-capacity/)
5. [pieroxy — lz-string guide](https://pieroxy.net/blog/pages/lz-string/guide.html)
6. [vite-plugin-pwa — service worker precache](https://github.com/vite-pwa/vite-plugin-pwa/blob/main/docs/guide/service-worker-precache.md)
7. [IONOS — iCalendar and ICS](https://www.ionos.com/digitalguide/websites/web-development/icalendar/)
8. [pdf4.dev — multilingual PDFs from HTML](https://pdf4.dev/blog/multilingual-pdf-from-html)

## Methodology
Searched 6 queries. Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: none. Deep-read 5.
