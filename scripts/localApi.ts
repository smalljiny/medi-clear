// 로컬 실사용 테스트용 Vite 플러그인: 개발 서버의 /api/<name> 요청을 api/<name>.ts의 POST(Request)로 넘긴다.
// Vercel 함수 런타임을 흉내 낸다(배포에는 쓰지 않는다). 함수가 읽는 OPENAI_* 환경 변수는 vite.local-api.config.ts가 채운다
import type { IncomingMessage } from 'node:http'
import type { Plugin } from 'vite'

const API_PATH = /^\/api\/(organize|translate|parse-text|question)(\?|$)/

/** 노드 요청을 웹 표준 Request로 바꾼다(문자열 헤더만 옮긴다) */
async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value)
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  return new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, {
    method: req.method,
    headers,
    body: hasBody ? Buffer.concat(chunks) : undefined,
  })
}

export function localApi(): Plugin {
  return {
    name: 'mediclear-local-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const match = API_PATH.exec(req.url ?? '')
        if (match === null) {
          next()
          return
        }
        try {
          const mod = (await server.ssrLoadModule(`/api/${match[1]}.ts`)) as {
            POST: (request: Request) => Promise<Response>
          }
          const response = await mod.POST(await toRequest(req))
          res.statusCode = response.status
          response.headers.forEach((value, key) => {
            res.setHeader(key, value)
          })
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch {
          res.statusCode = 502
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ error: 'local api failure' }))
        }
      })
    },
  }
}
