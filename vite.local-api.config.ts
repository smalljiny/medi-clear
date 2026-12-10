// 로컬 실사용 테스트용 개발 서버 설정: 기본 설정(vite.config.ts)에 /api/* 함수 실행(scripts/localApi.ts)을 더한다.
// .env의 OPENAI_API_KEY·OPENAI_MODEL을 서버 프로세스 환경에 넣는다(이미 셸에 있는 값이 우선). 브라우저 번들에는 들어가지 않는다
import { defineConfig, loadEnv, mergeConfig } from 'vite'
import { localApi } from './scripts/localApi.ts'
import base from './vite.config.ts'

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), 'OPENAI_')
  for (const [key, value] of Object.entries(fileEnv)) {
    if (process.env[key] === undefined) process.env[key] = value
  }
  return mergeConfig(base, { plugins: [localApi()] })
})
