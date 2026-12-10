import type { ApiErrorKind } from '../pipeline/index.ts'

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
  prescription: {
    label: '처방',
    tabs: {
      krcore: 'KR Core 파일',
      pdf: 'PDF',
      text: '글자 붙여 넣기',
    },
    krcoreFile: 'KR Core 처방 파일(JSON)',
    krcoreDrop: '파일을 여기에 끌어 놓거나 고르세요',
    pdfFile: '처방전 PDF',
    textLabel: '처방 글자',
    read: '읽기',
    busy: '처방을 읽는 중…',
    readFailed: '처방을 읽지 못했습니다. 다시 시도해 주세요',
    notKrCore: 'KR Core 처방 파일이 아닙니다',
    krcoreReasons: {
      notJson: 'JSON 형식이 아닙니다',
      noMedicationRequest: '처방(MedicationRequest)이 없습니다',
    },
    itemReasons: {
      invalidStructure: '형식이 맞지 않아 읽지 못했습니다',
      invalidMedication: '약 정보가 맞지 않아 읽지 못했습니다',
    },
    itemError: (n: number, reason: string) => `${n}번째 처방: ${reason}`,
    pdfReasons: {
      notTextPdf: '전산에서 PDF로 저장해 주세요',
      unreadable: 'PDF를 열 수 없습니다',
    },
    removed: (n: number) => `이름·주민번호 ${n}줄을 지우고 보냈습니다`,
  },
  medTable: {
    caption: '약 표 미리보기',
    product: '약 이름',
    dose: '1회 양',
    frequency: '하루 횟수',
    slots: '복용 시점',
    days: '일수',
    empty: '-',
    frequencyValue: (n: number) => `${n}번`,
    daysValue: (n: number) => `${n}일`,
  },
  confirm: {
    refusedRed: '빨강 줄은 고치거나 빼야 확인할 수 있습니다',
    refusedForwardFailed: '번역하지 못한 줄은 다시 시도하거나 고쳐야 확인할 수 있습니다',
    refusedNotFound: '확인할 줄을 찾을 수 없습니다',
    evidenceChecked: '체크한 교육',
    evidenceMemo: (lines: string, text: string) => `${lines}줄: ${text}`,
    evidenceMemoNone: '메모',
    evidencePrescription: (row: number) => `처방 ${row}행`,
    lockUnconfirmed: (count: number) => `확인 안 한 줄 ${count}개`,
    lockRed: (count: number) => `빨강 ${count}개`,
    lockNoWardPhone: '병동 전화 없음',
    lockMissingTemplate: '문장 틀 없음',
    dataError: (part: string, id: string) => `${part} 문장 틀 없음: ${id} — 관리자에게 알려 주세요`,
    // 틀 ID 접두어(언어 파일·성분 사전)의 표시 이름
    partNames: {
      ko: '한국어',
      en: '영어',
      zh: '중국어',
      vi: '베트남어',
      th: '태국어',
      ingredients: '성분 사전',
    },
  },
  bookletInfo: {
    legend: '책자 정보',
    dischargeDate: '퇴원일',
    patientName: '환자 이름 (선택)',
    patientNameHint: '인쇄 표지에만 씁니다',
    nextVisitDate: '다음 진료 날짜',
    nextVisitTime: '다음 진료 시간',
    nextVisitDept: '다음 진료 과',
    deptNone: '선택 안 함',
    allergies: '알레르기',
    procedures: '수술·시술',
    wardPhone: '병동 전화',
  },
  inputScreen: {
    build: '책자 만들기',
    blockedTitle: '책자를 만들려면',
  },
  confirmTable: {
    caption: '문장 확인 표',
    columns: {
      evidence: '메모 원문',
      ko: '정리된 한국어',
      back: '역번역',
      status: '상태',
    },
    empty: '확인할 문장이 없습니다',
    noBack: '-',
    forwardFailed: '번역하지 못했습니다',
    backFailed: '역번역하지 못했습니다',
    edit: '고치기',
    remove: '빼기',
    retry: '다시 시도',
    save: '저장',
    cancel: '취소',
    editKo: '문장',
    editEvidence: '근거 메모 줄',
    busy: '다시 번역 중',
    busyRefused: '다시 번역 중에는 확인할 수 없습니다',
  },
  processing: {
    stagesLabel: '처리 단계',
    stages: {
      organize: '정리',
      check: '검사',
      translate: '번역',
      back: '역번역',
    },
    sentenceCount: (done: number, total: number) => `${done}/${total} 문장`,
    retry: '다시 시도',
  },
} as const

// 오류 종류별 문구. Record라 ApiErrorKind에 종류가 늘면 타입 검사가 빠진 문구를 잡는다
const API_ERROR_MESSAGES: Readonly<Record<ApiErrorKind, string>> = {
  timeout: '60초 안에 응답이 없었습니다',
  rateLimited: '잠시 후 다시 시도해 주세요',
  network: '인터넷 연결을 확인해 주세요',
  badRequest: '책자를 만들지 못했습니다. 다시 시도해 주세요',
  aiFailed: '책자를 만들지 못했습니다. 다시 시도해 주세요',
}

/** 처리·처방 읽기 실패 종류별 문구(처리 화면과 처방 글자 읽기가 함께 쓴다) */
export function apiErrorMessage(kind: ApiErrorKind): string {
  return API_ERROR_MESSAGES[kind]
}
