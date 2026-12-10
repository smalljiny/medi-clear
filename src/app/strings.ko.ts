// 의료진 화면 문구(한국어만). Story마다 자기 묶음을 뒤에 더한다
export const strings = {
  app: {
    name: 'MediClear',
  },
  steps: {
    label: '진행 단계',
    input: '입력',
    confirm: '확인',
    output: '출력',
  },
  status: {
    pass: '통과',
    phrase: '검수 문장',
    yellow: '노랑',
    red: '빨강',
    confirmed: '확인함',
  },
  screens: {
    input: '교육 메모 입력',
    processing: '안내책자 만드는 중',
    confirm: '번역 확인',
  },
  draft: {
    memoEmpty: '교육 메모를 입력해 주세요',
    langMissing: '안내책자 언어를 골라 주세요',
    dischargeDateInvalid: '퇴원일을 실제 있는 날짜로 넣어 주세요',
    nextVisitDateRequired: '다음 진료 날짜를 넣거나 시간·과를 지워 주세요',
    nextVisitDateInvalid: '다음 진료 날짜를 실제 있는 날짜로 넣어 주세요',
    nextVisitTimeInvalid: '다음 진료 시간을 HH:MM 형식으로 넣어 주세요',
    wardPhoneInvalid: '병동 전화는 숫자와 -로 9~13자를 넣어 주세요',
    wardPhoneMissing: '병동 전화가 없으면 인쇄·QR이 잠깁니다',
    invalidInput: '입력값을 확인해 주세요',
  },
  inputControls: {
    memoLabel: '교육 메모',
    languageLegend: '안내책자 언어',
    languages: {
      en: '영어 (en)',
      zh: '중국어 (zh)',
      vi: '베트남어 (vi)',
      th: '태국어 (th)',
    },
    phraseMissing: '문장 틀 없음',
    phraseMissingAction: '관리자에게 알려 주세요',
    educationGroups: {
      howToTake: '어떻게 먹나',
      avoid: '하면 안 되는 것',
      ifUnwell: '이상하면',
      storage: '보관',
    },
    recommended: '추천',
  },
} as const
