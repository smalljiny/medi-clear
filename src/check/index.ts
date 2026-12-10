// 검사 엔진 공개 진입점(spec §3.1)
export { computeLock } from './lock.ts'
export { type RecheckOutput, recheck } from './recheck.ts'
export { checkStageA, type StageAOptions } from './stageA.ts'
export { checkStageB, type StageBOptions } from './stageB.ts'
export { type Change, ChangeSchema, type CheckState, CheckStateSchema } from './state.ts'
