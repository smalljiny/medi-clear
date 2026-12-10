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
