// 전화 큰 버튼(tel: 링크). 이름이 있으면 이름과 번호를, 없으면 번호만 보인다
interface TelLinkProps {
  readonly tel: string
  readonly label?: string
}

export function TelLink({ tel, label }: TelLinkProps) {
  return (
    <a className="patient-card patient-call" href={`tel:${tel}`}>
      {label === undefined ? null : <span>{label}</span>}
      <span className="patient-call__tel">{tel}</span>
    </a>
  )
}
