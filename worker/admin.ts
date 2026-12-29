import { assetRemoval } from './asset-removal'
import { usage, type UsageEnv } from './usage'
import { adminInsights } from './insights'
import { adminBackup } from './backup'
import { adminOperations, type OperationsEnv } from './operations'
import { pdfPublishing } from './pdf-publishing'
import type { WithPrinter } from './browser-print'
import { adminReferences } from './references'
import { approveAsset, listAssets, uploadAsset } from './content-assets'
import { loadContent } from './content-data'
import { verifyAccess, type AccessConfig, type AdminIdentity } from './admin-auth'
import {
  adminAsset, categories, equipmentDepartments, changeVisibility, createEquipment, dashboard, duplicateEquipment,
  equipmentDetail, listEquipment, preview, problem, readBasic, readJson, saveEquipment, revisionList, restoreRevision, trashList, restoreTrash,
} from './admin-data'
import { json, type PublicEnv } from './public-equipment'
import { adminCalibration } from './measurement-calibration'
import { adminMeasurementDevices } from './measurement-devices'
import { adminMeasurements } from './measurements'
import { accessRecovery, changeStationPassword, logoutAdmin, passwordSettings, sharedIdentity } from './shared-admin-auth'

export interface Env extends PublicEnv, AccessConfig, OperationsEnv, UsageEnv {
  ASSETS: Fetcher
  BROWSER?: Fetcher
  PUBLIC_SITE_ORIGIN?: string
}

export function adminPath(path: string) {
  return /^\/(?:admin|api\/admin)(?:[/\\]|$)/i.test(path)
}

function loginPage(status: number) {
  const title = status === 401 ? '관리자 로그인' : status === 403 ? '관리자 권한이 필요합니다' : '관리자 인증 설정이 필요합니다'
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · 구조위키</title>
    <style>:root{color-scheme:light dark}body{margin:0;font-family:system-ui,sans-serif}
      header{background:#008275;color:white;padding:1rem max(1rem,calc((100vw - 68rem)/2));font-weight:700}
      header img{vertical-align:middle;border-radius:50%}
      main{max-width:32rem;margin:6vh auto;padding:1.5rem}a{color:inherit;margin-right:1rem}
      a:focus-visible{outline:2px solid #008275;outline-offset:4px}</style>
    <header><img src="/brand/rescue-wiki.png" width="36" height="36" alt=""> 구조위키</header><main><h1>${title}</h1>
    <p>관서 공용 비밀번호 또는 총괄관리자 Access 인증을 확인하세요.</p>
    <a href="/staff-login">공용 비밀번호 로그인</a><a href="/admin/access">총괄관리자 Access 로그인</a>
    <a href="/">일반 사용자 화면</a></main></html>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

async function api(request: Request, url: URL, env: Env, identity: AdminIdentity, pdf: ReturnType<typeof pdfPublishing>) {
  const { method } = request
  if (method !== 'GET' && method !== 'HEAD' && (request.headers.get('origin') !== env.ADMIN_ORIGIN
    || request.headers.get('x-rescue-csrf') !== '1')) return problem(403, '허용되지 않은 변경 요청입니다.')

  const db = env.DB.withSession('first-primary')
  const path = url.pathname.replace(/\/$/, '')
  if (/^\/api\/admin\/measurements\/(?:calibrations|certificates|projects)(?:\/|$)/.test(path)) return adminCalibration(db,env.FILES,request,url,identity.sub,env)
  if (/^\/api\/admin\/measurements\/(?:devices|org-units|lookups)(?:\/|$)/.test(path)) return adminMeasurementDevices(db,request,url,identity.sub)
  if (/^\/api\/admin\/measurements\//.test(path)) return adminMeasurements(db,env.FILES,request,url,identity.sub,env)
  if (/^\/api\/admin\/file-cleanup(?:\/|$)/.test(path)) return assetRemoval(db,env.FILES,request,url,path,identity.sub)
  if (/^\/api\/admin\/insights(?:\/|$)/.test(path)) return adminInsights(db,env,request,url,path)
  if (/^\/api\/admin\/references(?:\/|$)/.test(path)) return adminReferences(db, env.FILES, request, url, identity.sub, path.replace(/%3A/gi, ':'), env)
  if (/^\/api\/admin\/backup(?:\/|$)/.test(path)) return await adminBackup(db,env.FILES,request,path) ?? problem(404,'백업 경로를 찾을 수 없습니다.')
  const operations = await adminOperations(db, env, request, url, identity.sub, path)
  if (operations) return operations
  if (path === '/api/admin/usage' && (method === 'GET' || method === 'POST')) return usage(db, env, method === 'POST')
  if (method === 'GET') {
    if (path === '/api/admin/session') return json({sub:identity.sub,email:identity.email,expiresAt:identity.expiresAt,
      authMethod:identity.authMethod,stationId:identity.stationId})
    if (path === '/api/admin/password') return passwordSettings(db)
    if (path === '/api/admin/files') return listAssets(db, url.searchParams)
    if (path === '/api/admin/dashboard') return dashboard(db)
    if (path === '/api/admin/categories') return categories(db)
    if (path === '/api/admin/equipment-departments') return equipmentDepartments(db)
    if (path === '/api/admin/equipment') return listEquipment(db, url.searchParams)
  }
  if (method === 'POST' && path === '/api/admin/logout') return logoutAdmin(db,identity,request)
  if (method === 'POST' && path === '/api/admin/password') return identity.authMethod
    ? changeStationPassword(request,db,identity,env.VIEW_RATE_SECRET) : problem(403,'비밀번호 변경 권한을 확인하세요.')
  if (method === 'POST' && path === '/api/admin/equipment') {
    const input = await readBasic(request, db)
    return input ? createEquipment(db, input.basic, identity.sub) : problem(400, '입력값을 확인하세요.')
  }
  if (path === '/api/admin/trash' && method === 'GET') return trashList(db,url.searchParams.get('q') ?? '')
  const removed = /^\/api\/admin\/trash\/([\w-]+)$/.exec(path)
  if (removed && method === 'POST') return restoreTrash(db,removed[1])
  const history = /^\/api\/admin\/equipment\/([\w-]+)\/history(?:\/([\w-]+))?$/.exec(path)
  if (history && method === 'GET') return history[2] ? preview(db,history[1],false,null,history[2]) : revisionList(db,history[1])
  if (history?.[2] && method === 'POST') return restoreRevision(db,history[1],history[2],identity.sub)
  const match = /^\/api\/admin\/equipment\/([\w-]+)(?:\/(preview|files|duplicate|unpublish|trash|publish|pdf))?(?:\/([\w-]+))?$/.exec(path)
  if (!match) return problem(404, '경로를 찾을 수 없습니다.')
  const [, id, action, assetId] = match
  const published = url.searchParams.get('version') === 'published'
  if (action === 'files' && assetId && (method === 'GET' || method === 'HEAD')) return adminAsset(db, env.FILES, id, assetId, published, request, url)
  if (action === 'files' && assetId && method === 'POST') return approveAsset(db, env.FILES, id, assetId, url.searchParams)
  if (action === 'files' && !assetId && method === 'POST') return uploadAsset(db, env.FILES, request, id, url.searchParams, env)
  if (assetId) return problem(404, '경로를 찾을 수 없습니다.')
  if (action === 'pdf' && method === 'GET') return pdf.status(db, id)
  if (action === 'preview' && method === 'GET') return preview(db, id, published, url.searchParams.get('review'))
  if (!action && method === 'GET') {
    const item = await equipmentDetail(db, id)
    return item ? json({ ...item, publishable: Boolean(item.publishable), content: await loadContent(db, item.revisionId, item.coverId) })
      : problem(404, '장비를 찾을 수 없습니다.')
  }
  if (!action && method === 'PUT') return saveEquipment(db, id, request, identity.sub)
  if (method === 'POST' && action && ['duplicate', 'publish', 'unpublish', 'trash', 'pdf'].includes(action)) {
    const expected = await readJson(request, 24_000)
    if (!expected || typeof expected.revisionId !== 'string' || !Number.isSafeInteger(expected.editVersion))
      return problem(400, '수정본 ID와 편집 버전을 확인하세요.')
    if (action === 'pdf') return pdf.generate(db, env, id, expected)
    if (action === 'publish') return pdf.publish(db, env, id, expected, identity.expiresAt)
    return action === 'duplicate' ? duplicateEquipment(db, id, identity.sub, expected)
      : changeVisibility(db, id, action, expected)
  }
  return problem(405, '지원하지 않는 요청 방식입니다.')
}

export function adminHandler(authenticate = verifyAccess(), print?: WithPrinter) {
  const pdf = pdfPublishing(print)
  return async (request: Request, url: URL, env: Env) => {
    const isApi = /^\/api\//i.test(url.pathname)
    let response
    try {
      if (url.pathname === '/admin/access' && (request.method === 'GET' || request.method === 'HEAD')) {
        const access = await authenticate(request,env)
        return typeof access === 'number' ? loginPage(access) : accessRecovery(env.DB,access)
      }
      const access = await authenticate(request, env)
      const identity = typeof access === 'number' ? await sharedIdentity(request,env.DB) ?? access : access
      if (typeof identity === 'number') {
        response = !isApi && identity === 401 && (request.method === 'GET' || request.method === 'HEAD')
          ? Response.redirect(new URL('/staff-login',url).href,303)
          : isApi ? problem(identity, identity === 401 ? '관리자 로그인이 필요합니다.'
          : identity === 403 ? '관리자 권한이 필요합니다.' : '관리자 인증이 설정되지 않았습니다.') : loginPage(identity)
      } else if (isApi) {
        response = await api(request, url, env, identity, pdf)
      } else if (request.method === 'GET' || request.method === 'HEAD') {
        response = await env.ASSETS.fetch(new Request(new URL('/', url), { method: request.method }))
      } else {
        response = problem(405, '지원하지 않는 요청 방식입니다.')
      }
    } catch (error) {
      console.error('Admin request failed', error)
      response = problem(503, '관리 서비스에 연결할 수 없습니다.')
    }
    const headers = new Headers(response.headers)
    headers.set('Cache-Control', 'private, no-store')
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('X-Robots-Tag', 'noindex, nofollow')
    headers.set('Referrer-Policy', 'same-origin')
    headers.set('X-Frame-Options', 'DENY')
    return new Response(response.body, { status: response.status, headers })
  }
}
