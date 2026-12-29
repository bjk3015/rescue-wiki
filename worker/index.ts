import { publicInsights } from './insights'
import { pruneViewWindows, publicOperations, verifyChallenge, type ChallengeVerifier } from './operations'
import { publicReference } from './references'
import { adminHandler, adminPath, type Env } from './admin'
import { json, publicRequest } from './public-equipment'
import { publicMeasurements } from './measurements'
import { pruneAdminSessions, staffAuth } from './shared-admin-auth'

export function createWorker(admin = adminHandler(), verify: ChallengeVerifier = verifyChallenge): ExportedHandler<Env> {
  return {
    async scheduled(_controller, env) {
      await pruneViewWindows(env.DB)
      await pruneAdminSessions(env.DB)
      await env.DB.prepare(`DELETE FROM insight_view_windows WHERE rowid IN (
        SELECT rowid FROM insight_view_windows WHERE viewed_at < ? ORDER BY viewed_at LIMIT 5000
      )`).bind(Math.floor(Date.now()/1000)-600).run()
    },
    async fetch(request, env) {
      const url = new URL(request.url)
      if (url.pathname.startsWith('/api/staff-auth/')) return staffAuth(request,url,env.DB,env.ADMIN_ORIGIN,env.VIEW_RATE_SECRET)
      if (adminPath(url.pathname)) return admin(request, url, env)
      if (/^\/api\/insights(?:\/|$)/.test(url.pathname)) {
        try { return await publicInsights(request,url,env,verify) }
        catch { return json({error:'게시판 요청을 처리할 수 없습니다.'},503) }
      }
      if (url.pathname === '/api/settings' || /\/(view|corrections)$/.test(url.pathname) && url.pathname.startsWith('/api/equipment/')) {
        try { return await publicOperations(request, url, env, verify) }
        catch { return json({ error: '요청을 처리할 수 없습니다.' }, 503) }
      }
      if (/^\/api\/measurements\//.test(url.pathname)) {
        try { return await publicMeasurements(request,url,env) }
        catch (error) { console.error('Measurement request failed',error); return json({error:'Service Unavailable'},503) }
      }
      const known = /^\/api\/(?:health$|equipment-departments$|equipment(?:\/|$)|categories\/|files\/|references\/)/.test(url.pathname)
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
