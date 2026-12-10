// 환자 화면(/p/) 오프라인 다시 열기용 Service Worker 설정(vite-plugin-pwa generateSW).
// 등록은 src/patient/main.tsx가 직접 하고(injectRegister: null), 설치 기능(매니페스트)은 쓰지 않는다
import type { VitePWAOptions } from 'vite-plugin-pwa'

/**
 * 같은 출처의 /api/ 요청인지(workbox 런타임 캐시 urlPattern).
 * workbox의 정규식 규칙은 전체 주소(href)에 맞추므로 경로(pathname)로 판단하는 함수를 쓴다.
 * 이 함수는 sw.js에 소스 그대로 옮겨지므로 바깥 변수를 참조하지 않는다
 */
export const isApiRequest = ({ url }: { readonly url: URL }): boolean =>
  url.pathname.startsWith('/api/')

export const pwaOptions: Partial<VitePWAOptions> = {
  strategies: 'generateSW',
  injectRegister: null,
  manifest: false,
  // 새 Service Worker가 기다리지 않고 바로 페이지를 제어한다(첫 방문 직후 오프라인에서도 다시 열리게)
  registerType: 'autoUpdate',
  // sw.js는 루트(/sw.js)에 두되, 의료진 앱(/)은 제어하지 않게 범위를 환자 화면으로 좁힌다
  scope: '/p/',
  workbox: {
    // svg가 아직 산출물에 없어 빌드 때 '맞는 파일 없음' 경고가 나온다(의도된 것)
    globPatterns: ['**/*.{js,css,html}', '**/*.svg'],
    // 범위가 /p/라 의료진 앱 진입 HTML·main 번들은 쓰지 않는다: 환자 휴대폰이 첫 방문에 받지 않게 뺀다
    globIgnores: ['index.html', 'assets/main-*.js', 'assets/main-*.css'],
    navigateFallback: '/p/index.html',
    navigateFallbackAllowlist: [/^\/p\//],
    runtimeCaching: [
      // 해시가 붙은 옛 글꼴이 배포마다 쌓이지 않게 개수를 제한한다
      {
        urlPattern: /\.woff2$/,
        handler: 'CacheFirst',
        options: { cacheName: 'patient-fonts', expiration: { maxEntries: 60 } },
      },
      // GET /api/는 캐시하지 않는다(POST 질문 번역은 workbox 라우팅 대상이 아니라 그대로 네트워크로 간다)
      { urlPattern: isApiRequest, handler: 'NetworkOnly' },
    ],
  },
}
