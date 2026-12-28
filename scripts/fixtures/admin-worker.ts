import { adminHandler, type Env } from '../../worker/admin'
import { verifyAccess } from '../../worker/admin-auth'
import { createWorker } from '../../worker/index'

interface TestEnv extends Env {
  TEST_ACCESS_KEY: string
  TEST_PRINT_URL?: string
  TEST_OPERATIONS?: string
  TEST_PRODUCTION_MODE?: string
}

export default {
  async fetch(request, bindings, context) {
    const url = new URL(request.url)
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return new Response(null, { status: 403 })

    const cookie = 'rescue-local-access'
    if (url.pathname === '/cdn-cgi/access/logout') {
      return new Response(null, { status: 303, headers: {
        Location: '/admin', 'Set-Cookie': cookie + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0',
        'Cache-Control': 'no-store',
      } })
    }
    const headers = new Headers(request.headers)
    const token = headers.get('Cookie')?.match(/(?:^|; *)rescue-local-access=([^;]+)/)?.[1]
    if (token && !headers.has('Cf-Access-Jwt-Assertion')) headers.set('Cf-Access-Jwt-Assertion', token)
    const worker = createWorker(adminHandler(verifyAccess(async (_issuer, kid) => {
      const key = JSON.parse(bindings.TEST_ACCESS_KEY)
      return key.kid === kid ? key : undefined
    }), bindings.TEST_PRINT_URL ? async (_binding, operation, usage) => {
      const started = Date.now()
      try {
        return await operation(async (input) => {
          const endpoint = new URL(bindings.TEST_PRINT_URL!)
          if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1') throw new Error('테스트 생성기 주소를 확인하세요.')
          const result = await fetch(endpoint, { method: 'POST', body: JSON.stringify(input), redirect: 'manual' })
          if (!result.ok) throw new Error('로컬 테스트 인쇄에 실패했습니다.')
          return new Uint8Array(await result.arrayBuffer())
        })
      } finally { usage(Date.now() - started) }
    } : undefined), bindings.TEST_OPERATIONS
      ? async (value) => value === 'isolated-challenge'
      : undefined)
    return worker.fetch!(new Request(request, { headers }), {
      ...bindings, VIEW_RATE_SECRET: bindings.TEST_OPERATIONS ?? 'isolated-admin-password-pepper-only-32-bytes',
      ...(bindings.TEST_OPERATIONS ? { TURNSTILE_SITE_KEY: 'isolated-test-key', CORRECTION_RATE_SECRET: bindings.TEST_OPERATIONS } : {}),
      DEPLOYMENT_MODE: bindings.TEST_PRODUCTION_MODE ? 'production' : 'local', ADMIN_ORIGIN: url.origin,
      ACCESS_TEAM_DOMAIN: 'test-only.cloudflareaccess.com',
      ACCESS_AUD: 'rescue-wiki-local-tests', ADMIN_EMAILS: 'admin@example.test',
    }, context)
  },
} satisfies ExportedHandler<TestEnv>
