import { json, publicRequest, type PublicEnv } from './public-equipment'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const known = /^\/api\/(?:health$|equipment(?:\/|$)|categories\/|files\/)/.test(url.pathname)
    if (!known) return json({ error: 'Not Found' }, 404)
    if (request.method !== 'GET') {
      return Response.json(
        { error: 'Method Not Allowed' },
        { status: 405, headers: { Allow: 'GET' } },
      )
    }
    if (url.pathname === '/api/health') return json({ status: 'ok' })
    try {
      return await publicRequest(url, env)
    } catch (error) {
      console.error('Public equipment request failed', error)
      return json({ error: 'Service Unavailable' }, 503)
    }
  },
} satisfies ExportedHandler<PublicEnv>
