import { publicReference } from './references'
import { adminHandler, adminPath, type Env } from './admin'
import { json, publicRequest } from './public-equipment'

export function createWorker(admin = adminHandler()): ExportedHandler<Env> {
  return {
    async fetch(request, env) {
      const url = new URL(request.url)
      if (adminPath(url.pathname)) return admin(request, url, env)
      const known = /^\/api\/(?:health$|equipment(?:\/|$)|categories\/|files\/|references\/)/.test(url.pathname)
      if (!known) return json({ error: 'Not Found' }, 404)
      if (request.method !== 'GET' && !(request.method === 'HEAD' && /^\/api\/(files|references)\//.test(url.pathname))) {
        return Response.json(
          { error: 'Method Not Allowed' },
          { status: 405, headers: { Allow: 'GET' } },
        )
      }
      if (url.pathname === '/api/health') return json({ status: 'ok' })
      try {
        return await (url.pathname.startsWith('/api/references/') ? publicReference(request, url, env) : publicRequest(request, url, env))
      } catch (error) {
        console.error('Public equipment request failed', error)
        return json({ error: 'Service Unavailable' }, 503)
      }
    },
  }
}

export default createWorker()
