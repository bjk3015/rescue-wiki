import { adminHandler, type Env } from '../../worker/admin'
import { verifyAccess } from '../../worker/admin-auth'
import { createWorker } from '../../worker/index'

interface TestEnv extends Env {
  TEST_ACCESS_KEY: string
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
    })))
    return worker.fetch!(new Request(request, { headers }), {
      ...bindings, ADMIN_ORIGIN: url.origin,
      ACCESS_TEAM_DOMAIN: 'test-only.cloudflareaccess.com',
      ACCESS_AUD: 'rescue-wiki-local-tests', ADMIN_EMAILS: 'admin@example.test',
    }, context)
  },
} satisfies ExportedHandler<TestEnv>
