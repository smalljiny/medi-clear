# medi-clear-prescription 처방 입력: Research Report
*Generated: 2026-12-09 | Sources: 10 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: []*

## Executive Summary
KR Core IG v2.0.0의 공식 MedicationRequest 예시는 4개다. 01은 `medicationReference`(파일 밖 `Medication/…` 참조), 02~04는 `medicationCodeableConcept`(HIRA EDI 코드)를 쓰고, 성분 확장 `krcore-medicationIngredient`는 **`medicationCodeableConcept` 안의 `extension`**에 붙는다([예시 01](https://www.hl7korea.or.kr/fhir/krcore/MedicationRequest-krcore-medicationrequest-example-01.html), [확장 정의](http://www.hl7korea.or.kr/fhir/krcore/StructureDefinition-krcore-medicationIngredient-definitions.html)). 확장 정의상 `medicationCodeableConcept`를 쓰면 성분 확장이 필수(SHALL)이고, `medicationReference`를 쓰면 쓰지 않는 것이 권고(SHOULD NOT)다. 예시 03은 복합제로 성분 확장이 3개이며 ATC 계열 코드와 SNOMED 코드가 섞여 있고, 예시 04는 성분 코드가 `data-absent-reason#unknown`이다. 1회량 단위는 UCUM `{tbl}`(표시 "알"), 횟수는 `frequency`+`period=1`+`periodUnit=d`, 복용 시점은 `when: ["MORN","EVE"]`처럼 들어간다. 법정 처방전(의료법 시행규칙 별지 제9호서식)의 약 칸은 "처방 의약품의 명칭 및 코드 · 1회 투약량 · 1일 투여횟수 · 총 투약일수 · 용법"이고, 환자 성명·주민등록번호 칸이 위쪽에 따로 있다([별지 제9호서식](https://law.go.kr/LSW/flDownload.do?flSeq=164901887), [시행규칙 제12조](https://www.law.go.kr/LSW/lsLinkProc.do?joNo=001200&lsNm=%EC%9D%98%EB%A3%8C%EB%B2%95+%EC%8B%9C%ED%96%89%EA%B7%9C%EC%B9%99&mode=11)). pdfjs-dist의 `getTextContent()`는 스캔 PDF에서 오류 없이 거의 빈 텍스트를 돌려주므로, 쪽당 공백 아닌 글자 수(예: 20 미만)로 스캔 여부를 판정하는 방법이 쓰인다([Rebounder](https://tech.rebounder.jp/en/posts/gemini-pdf-ocr-fallback-threshold/)). 표는 PDF에 표로 저장되지 않으므로 글자 조각을 `transform[5]`(y좌표)로 묶어 줄을 만든다([iTechGuides](https://www.itechguides.com/extracting-tables-from-pdfs-in-javascript-with-pdf-js/)). LLM 추출의 환각은 원문 근거 대조(grounding)로 잡는 것이 가장 확실하다([Nutrient](https://www.nutrient.io/blog/extraction-hallucination-detection/)).

## Key Takeaways
- 성분 확장은 `medicationCodeableConcept.extension`에서 읽고, ATC 코드만 사전 조회에 쓴다. SNOMED·unknown·복합제는 제품명 + 노랑.
- 공식 예시 01의 `Medication/…` 참조는 파일 밖이라 해석할 수 없다. 예시 세트는 Bundle 안에 `Medication`을 함께 담는다.
- 스캔 PDF는 쪽당 글자 수 임계값으로 거절한다.
- PDF 줄은 y좌표로 묶는다. 서식 칸 이름(1회 투약량·1일 투여횟수·총 투약일수)이 표 머리다.
- AI가 옮긴 숫자는 원문 글자 대조(R4)로 검증한다.

## Sources
1. [KR Core MedicationRequest example 01](https://www.hl7korea.or.kr/fhir/krcore/MedicationRequest-krcore-medicationrequest-example-01.html)
2. [KR Core MedicationRequest examples 목록](https://www.hl7korea.or.kr/fhir/krcore/StructureDefinition-krcore-medicationrequest-examples.html)
3. [KR Core Medication Ingredient Extension 정의](http://www.hl7korea.or.kr/fhir/krcore/StructureDefinition-krcore-medicationIngredient-definitions.html)
4. [HIRA EDI Medication CodeSystem](https://www.hl7korea.or.kr/fhir/krcore/CodeSystem-hira-edi-medication.html)
5. [의료법 시행규칙 별지 제9호서식](https://law.go.kr/LSW/flDownload.do?flSeq=164901887)
6. [의료법 시행규칙 제12조](https://www.law.go.kr/LSW/lsLinkProc.do?joNo=001200&lsNm=%EC%9D%98%EB%A3%8C%EB%B2%95+%EC%8B%9C%ED%96%89%EA%B7%9C%EC%B9%99&mode=11)
7. [Rebounder — scanned PDF chars per page](https://tech.rebounder.jp/en/posts/gemini-pdf-ocr-fallback-threshold/)
8. [iTechGuides — tables with PDF.js](https://www.itechguides.com/extracting-tables-from-pdfs-in-javascript-with-pdf-js/)
9. [Nutrient — extraction hallucination detection](https://www.nutrient.io/blog/extraction-hallucination-detection/)
10. [TableCoder (ACL 2025 industry)](https://aclanthology.org/2025.acl-industry.98.pdf)

## Methodology
Searched 6 queries. Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: none. 공식 예시 JSON 4개(`MedicationRequest-krcore-medicationrequest-example-0{1..4}.json`)를 직접 받아 구조를 확인했다. Deep-read 6.
