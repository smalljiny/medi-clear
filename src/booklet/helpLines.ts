// 도움 전화 목록(spec §3.2): 이름·운영 시간 문구는 언어 파일 fixed.help.<id>.*, 전화번호는 JSON 값
import { z } from 'zod'
import bundled from '../data/help-lines.json'

const HelpLineSchema = z
  .strictObject({
    id: z.enum(['1345', 'danuri', '119']),
    tel: z.string().min(1),
    hoursKey: z.string(),
  })
  // 운영 시간 문구는 항상 같은 id의 fixed 경로를 가리킨다
  .refine((line) => line.hoursKey === `help.${line.id}.hours`, {
    message: 'hoursKey는 help.<id>.hours여야 한다',
    path: ['hoursKey'],
  })

export const HelpLinesSchema = z
  .array(HelpLineSchema)
  .refine((lines) => new Set(lines.map((line) => line.id)).size === lines.length, {
    message: 'id가 중복됨',
  })

export type HelpLine = z.infer<typeof HelpLineSchema>

/** 번들 도움 전화 목록. 형식은 helpLines.test.ts가 지킨다(깨지면 불러올 때 바로 실패한다) */
export const HELP_LINES: readonly HelpLine[] = HelpLinesSchema.parse(bundled)
