import type { Status } from '../domain/index.ts'
import { strings } from './strings.ko.ts'

/** 검사 상태 배지. 색만으로 구분하지 않도록 글자 라벨을 늘 보인다 */
export function StatusBadge({
  status,
  confirmed = false,
}: {
  status: Status
  confirmed?: boolean
}) {
  return (
    <span className={`status-badge status-badge--${status}`}>
      {confirmed && (
        <>
          <span aria-hidden="true">✓ </span>
          {/* 읽기 프로그램이 "확인함"과 상태 라벨을 붙여 읽지 않도록 띄어 둔다 */}
          <span className="visually-hidden">{`${strings.status.confirmed} `}</span>
        </>
      )}
      {strings.status[status]}
    </span>
  )
}
