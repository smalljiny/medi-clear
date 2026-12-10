// 교육 아이콘: 교육 코드 15개마다 아이콘 하나, 자유 문장용 기본 아이콘 ✓(todo)·✕(dont).
// `?url`로 가져온다. 작은 SVG는 빌드에서 data URI로 들어가 오프라인·인쇄에서도 따로 불러오지 않는다
import type { EducationCode } from '../../pipeline/educationSections.ts'
import AWAY_CHILDREN from './AWAY_CHILDREN.svg?url'
import CALL_IF_RASH from './CALL_IF_RASH.svg?url'
import DIZZY_SIT from './DIZZY_SIT.svg?url'
import DONT_ICON from './dont.svg?url'
import FINISH_ANTIBIOTIC from './FINISH_ANTIBIOTIC.svg?url'
import GAP_DAIRY from './GAP_DAIRY.svg?url'
import MISSED_DOSE from './MISSED_DOSE.svg?url'
import NO_ALCOHOL from './NO_ALCOHOL.svg?url'
import NO_DRIVING from './NO_DRIVING.svg?url'
import NO_GRAPEFRUIT from './NO_GRAPEFRUIT.svg?url'
import NO_STOP from './NO_STOP.svg?url'
import SEEK_CARE_NOW from './SEEK_CARE_NOW.svg?url'
import STORE_FRIDGE from './STORE_FRIDGE.svg?url'
import STORE_ROOM from './STORE_ROOM.svg?url'
import SWALLOW_WHOLE from './SWALLOW_WHOLE.svg?url'
import TODO_ICON from './todo.svg?url'
import WITH_WATER from './WITH_WATER.svg?url'

/** 교육 코드 → 아이콘 주소. 코드가 하나라도 빠지면 타입 오류다 */
export const EDUCATION_ICONS: Readonly<Record<EducationCode, string>> = {
  SWALLOW_WHOLE,
  WITH_WATER,
  MISSED_DOSE,
  NO_ALCOHOL,
  NO_DRIVING,
  NO_GRAPEFRUIT,
  GAP_DAIRY,
  NO_STOP,
  FINISH_ANTIBIOTIC,
  SEEK_CARE_NOW,
  DIZZY_SIT,
  CALL_IF_RASH,
  STORE_ROOM,
  STORE_FRIDGE,
  AWAY_CHILDREN,
}

/** 해야 할 것(✓)·안 되는 것(✕) 기본 아이콘 */
export { DONT_ICON, TODO_ICON }
