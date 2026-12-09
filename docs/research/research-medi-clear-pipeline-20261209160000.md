# medi-clear-pipeline 정리·번역 API와 처리 흐름: Research Report
*Generated: 2026-12-09 | Sources: 9 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: []*

## Executive Summary
OpenAI Structured Outputs는 완료되고 거절되지 않은 출력을 주어진 JSON Schema로 제한하지만, 앱은 거절·중단 응답을 따로 처리해야 한다([OpenAI guide](https://developers.openai.com/api/docs/guides/structured-outputs)). 공식 Node SDK는 Responses API의 `responses.parse()`와 `zodTextFormat()`을 권장하며, 중단된 응답은 `output_parsed`가 `null`이다([openai-node structured-outputs](https://github.com/openai/openai-node/blob/main/docs/structured-outputs.md)). SDK는 기본으로 408·409·429·5xx와 연결 오류를 2번 재시도하고 기본 요청 시간 제한은 10분이다([openai-node configuration](https://github.com/openai/openai-node/blob/main/docs/configuration.md)). Vercel Functions(Fluid compute)는 기본·최대 실행 시간이 Hobby 300초다([Vercel limits](https://vercel.com/docs/functions/limitations)). WAF Rate Limiting은 모든 요금제에서 쓸 수 있고 경로·IP 조건으로 고정 창(fixed window) 제한을 걸며 초과 시 429를 돌려준다. 카운터는 지역별로 센다([Vercel WAF rate limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)). GPT-3.5로 만든 환자용 퇴원 안내 100건 중 18%에 위해 가능 문제가 있었고(환각 6%, 새 약 추가 3%) 신중한 도입이 필요하다([Stanceski et al., npj Digit Med 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11579500/)). LLM으로 퇴원 요약을 환자 친화 언어로 바꾸면 읽기 쉬워지지만 누락·부정확이 남는다([JAMA Netw Open 2024](https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2815868)). 왕복 번역은 참조 번역 없이 쓸 수 있는 평가 신호다([Rethinking Round-Trip Translation, ACL Findings 2023](https://doi.org/10.18653/v1/2023.findings-acl.22)).

## Key Takeaways
- strict JSON schema로 형식을 강제하되 거절·중단·파싱 실패를 형식 오류로 처리한다.
- SDK의 기본 재시도·시간 제한은 앱 규칙(호출당 60초, 재시도 1번)과 겹친다. `fetch`로 직접 부르면 정책을 한 곳에서 정한다.
- 요청 수 제한은 Vercel WAF 규칙으로 코드 없이 건다.
- AI가 만든 퇴원 안내의 환각·새 약 추가 위험이 실측돼 있어 근거 줄 검사(R1)가 필요하다.

## Sources
1. [OpenAI Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs)
2. [openai-node docs/structured-outputs.md](https://github.com/openai/openai-node/blob/main/docs/structured-outputs.md)
3. [openai-node docs/configuration.md](https://github.com/openai/openai-node/blob/main/docs/configuration.md)
4. [Vercel Functions Limits](https://vercel.com/docs/functions/limitations)
5. [Vercel WAF Rate Limiting](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting)
6. [Stanceski et al. 2024, npj Digital Medicine](https://pmc.ncbi.nlm.nih.gov/articles/PMC11579500/)
7. [JAMA Network Open 2024 — discharge summaries to patient-friendly language](https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2815868)
8. [Rethinking Round-Trip Translation (ACL Findings 2023)](https://doi.org/10.18653/v1/2023.findings-acl.22)
9. [Vercel — Configuring Maximum Duration](https://vercel.com/docs/functions/configuring-functions/duration)

## Methodology
Searched 6 queries. Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: none. Deep-read 5.
