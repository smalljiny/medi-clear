// 확인 화면 표(문장 표·약 표)가 함께 쓰는 aria-live 알림 상태
import { useState } from 'react'

/** aria-live 알림. 같은 문구를 다시 내도 읽히도록 낼 때마다 번호를 올려 안쪽 요소를 새로 그린다 */
export function useAnnouncement() {
  const [announcement, setAnnouncement] = useState({ message: '', count: 0 })
  const announce = (message: string) =>
    setAnnouncement((previous) => ({ message, count: previous.count + 1 }))
  return { announcement, announce }
}
