import { defaultSettings, requestKinds, requestStates, sections, seoulDay, validSettings } from '../shared/operations'
import { equipmentAddress } from '../shared/equipment-qr'
import { problem, readJson } from './admin-data'
import type { Env } from './admin'
import { categoryPaths, json } from './public-equipment'
import { sha256 } from './references'

export interface OperationsEnv {
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET?: string
  CORRECTION_RATE_SECRET?: string
  VIEW_RATE_SECRET?: string
  VIEW_LIMITER?: RateLimit
  CORRECTION_LIMITER?: RateLimit
  DEPLOYMENT_MODE?: string
  PUBLIC_SITE_ORIGIN?: string
}

export async function settings(db: D1DatabaseSession) {
  const stored = await db.prepare("SELECT value_json FROM site_settings WHERE key='operations'").first<string>('value_json')
  const value = stored ? JSON.parse(stored) as unknown : null
  return validSettings(value) ? value : defaultSettings
}

export function originAllowed(request: Request, env: OperationsEnv) {
  const origin = new URL(request.url).origin
  return request.headers.get('Origin') === origin && (!env.PUBLIC_SITE_ORIGIN || env.PUBLIC_SITE_ORIGIN === origin)
}

export function caller(request: Request, env: OperationsEnv, url: URL) {
  if (env.DEPLOYMENT_MODE === 'local' && ['127.0.0.1', 'localhost'].includes(url.hostname)) {
    return 'loopback'
  }
  return env.PUBLIC_SITE_ORIGIN === url.origin ? request.headers.get('CF-Connecting-IP') : null
}

export async function pruneViewWindows(db: D1Database) {
  const before = Math.floor(Date.now() / 1000) - 600
  const remove = db.prepare(`DELETE FROM view_windows WHERE rowid IN (
    SELECT rowid FROM view_windows WHERE viewed_at < ? ORDER BY viewed_at LIMIT 5000
  )`).bind(before)
  for (let batch = 0; batch < 4; batch++) {
    if ((await remove.run()).meta.changes < 5000) break
  }
}

export type ChallengeVerifier = (token: string, env: OperationsEnv, host: string) => Promise<boolean>
export const verifyChallenge: ChallengeVerifier = async (token, env, host) => {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return false
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }), redirect: 'manual',
  })
  if (!response.ok) return false
  const verified = await response.json<{ success: boolean; action: string; hostname: string }>()
  return verified.success && verified.action === 'correction' && verified.hostname === host
}

export async function publicOperations(request: Request, url: URL, env: Env, verify: ChallengeVerifier) {
  if (url.pathname === '/api/settings' && request.method === 'GET') {
    const values = await settings(env.DB.withSession('first-primary'))
    return json({ ...values, turnstileKey: values.corrections ? env.TURNSTILE_SITE_KEY ?? null : null })
  }
  const match = /^\/api\/equipment\/([a-z0-9-]{1,180})\/(view|corrections)$/.exec(url.pathname)
  if (!match || request.method !== 'POST') return problem(405, '지원하지 않는 요청 방식입니다.')
  if (!originAllowed(request, env)) return problem(403, '허용되지 않은 요청입니다.')
  const [, slug, action] = match
  const visitor = caller(request, env, url)
  const local = env.DEPLOYMENT_MODE === 'local'
  if (action === 'view') {
    if (!visitor || !env.VIEW_RATE_SECRET || (!local && !env.VIEW_LIMITER)
      || request.headers.has('Cf-Access-Jwt-Assertion')) return new Response(null, { status: 204 })
    if (env.VIEW_LIMITER && !(await env.VIEW_LIMITER.limit({ key: visitor })).success)
      return new Response(null, { status: 204 })
    const time = Date.now()
    const date = seoulDay(time)
    const now = Math.floor(time / 1000)
    const digest = await sha256(new Uint8Array(new TextEncoder().encode([env.VIEW_RATE_SECRET, Math.floor(now / 60), visitor].join('|'))))
    await env.DB.prepare(`INSERT OR IGNORE INTO view_windows(equipment_id,visitor_digest,viewed_at,view_date)
      SELECT equipment_id,?,?,? FROM public_equipment WHERE public_slug=?`).bind(digest,now,date,slug).run()
    return new Response(null, {status:204})
  }
  if (!visitor || !env.CORRECTION_RATE_SECRET || (!local && !env.CORRECTION_LIMITER))
    return problem(503, '현재 수정 요청 접수를 이용할 수 없습니다.')
  if (env.CORRECTION_LIMITER && !(await env.CORRECTION_LIMITER.limit({ key: visitor })).success)
    return problem(429, '요청이 많습니다. 잠시 뒤 다시 시도하세요.')
  const db = env.DB.withSession('first-primary')
  if (!(await settings(db)).corrections) return problem(503, '현재 수정 요청 접수를 이용할 수 없습니다.')
  const data = await readJson(request, 11000)
  if (!data || typeof data.revisionId !== 'string' || typeof data.kind !== 'string' || !Object.hasOwn(requestKinds, data.kind)
    || typeof data.section !== 'string' || !Object.hasOwn(sections, data.section) || typeof data.message !== 'string'
    || typeof data.token !== 'string' || !data.token || data.token.length > 2048)
    return problem(400, '접수 항목을 확인하세요.')
  const message = data.message.trim()
  if (message.length < 10 || message.length > 2000 || /[<>]/.test(message)) return problem(400, '내용을 일반 텍스트 10~2,000자로 입력하세요.')
  const publicRow = await db.prepare('SELECT id FROM public_equipment WHERE public_slug=?').bind(slug).first<string>('id')
  if (!publicRow) return problem(404, '공개 장비를 찾을 수 없습니다.')
  if (publicRow !== data.revisionId) return problem(409, '공개 내용이 변경되었습니다. 장비를 다시 열어 주세요.')
  const window = Math.floor(Date.now() / 600_000)
  const bucket = await sha256(new Uint8Array(new TextEncoder().encode([env.CORRECTION_RATE_SECRET, window, visitor].join('|'))))
  const [, rate] = await db.batch([
    db.prepare('DELETE FROM correction_rate WHERE window < ?').bind(window),
    db.prepare(`INSERT INTO correction_rate VALUES(?,?,1)
      ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<5`).bind(bucket, window),
  ])
  if (!rate.meta.changes) return problem(429, '요청이 많습니다. 잠시 뒤 다시 시도하세요.')
  if (!await verify(data.token, env, url.hostname)) return problem(422, '스팸 방지 확인을 다시 진행하세요.')
  const result = await db.prepare(`INSERT INTO correction_requests(id,equipment_id,reported_revision_id,kind,section,message)
    SELECT ?,e.equipment_id,e.id,?,?,? FROM public_equipment e WHERE e.public_slug=? AND e.id=?
    AND coalesce((SELECT json_extract(value_json,'$.corrections') FROM site_settings WHERE key='operations'),1)=1
    AND NOT EXISTS(SELECT 1 FROM correction_requests c WHERE c.reported_revision_id=e.id
      AND c.kind=? AND c.section=? AND c.message=? AND c.created_at>=datetime('now','-1 day'))`)
    .bind(crypto.randomUUID(), data.kind, data.section, message, slug, data.revisionId, data.kind, data.section, message).run()
  return result.meta.changes ? json({ ok: true }, 201) : problem(409, '이미 접수되었거나 공개 내용이 변경되었습니다.')
}

const validDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
  && new Date(value).toISOString().slice(0, 10) === value

export async function statistics(db: D1DatabaseSession, params: URLSearchParams) {
  const to = params.get('to') ?? seoulDay()
  const from = params.get('from') ?? seoulDay(Date.now() - 29 * 86400000)
  if (!validDay(from) || !validDay(to) || from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000)
    return problem(400, '시작일과 종료일을 확인하세요. 최대 1년간 조회할 수 있습니다.')
  const [items, trends, totals] = await db.batch([
    db.prepare(`${categoryPaths} SELECT e.id,r.name,p.label AS category,
      CASE WHEN e.deleted_at IS NOT NULL THEN '휴지통' WHEN pub.revision_id IS NOT NULL THEN '공개' ELSE '비공개' END AS state,
      sum(v.view_count) AS count FROM equipment_daily_views v JOIN equipment e ON e.id=v.equipment_id
      LEFT JOIN equipment_publications pub ON pub.equipment_id=e.id
      JOIN equipment_revisions r ON r.id=coalesce(pub.revision_id,
        (SELECT id FROM equipment_revisions WHERE equipment_id=e.id ORDER BY revision_no DESC LIMIT 1))
      JOIN paths p ON p.id=r.category_id WHERE v.view_date BETWEEN ? AND ?
      GROUP BY e.id ORDER BY count DESC,r.name,e.id`).bind(from,to),
    db.prepare('SELECT view_date AS date,sum(view_count) AS count FROM equipment_daily_views WHERE view_date BETWEEN ? AND ? GROUP BY view_date ORDER BY view_date').bind(from,to),
    db.prepare('SELECT coalesce(sum(view_count),0) AS total, coalesce(sum(CASE WHEN view_date=? THEN view_count ELSE 0 END),0) AS today FROM equipment_daily_views').bind(seoulDay()),
  ])
  if (params.has('csv')) {
    const cell = (value: unknown) => {
      const text = String(value ?? '')
      return '"' + (/^\s*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"'
    }
    const csv = [['장비','분류','상태','조회수'], ...(items.results as {name:string;category:string;state:string;count:number}[]).map(({ name, category, state, count }) => [name,category,state,count])]
      .map(row => row.map(cell).join(',')).join('\r\n')
    return new Response('\ufeff' + csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename=views.csv' } })
  }
  return json({ items: items.results, trends: trends.results, totals: totals.results[0], from, to })
}

export async function adminOperations(db: D1DatabaseSession, env: Env, request: Request, url: URL, editor: string, path: string) {
  const {method} = request
  if (path === '/api/admin/settings') {
    if (method === 'GET') return json(await settings(db))
    if (method === 'PUT') {
      const data: unknown = await readJson(request, 12000)
      if (!validSettings(data)) return problem(400, '설정 값과 길이를 확인하세요.')
      await db.prepare(`INSERT INTO site_settings(key,value_json,updated_by) VALUES('operations',?,?)
        ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`).bind(JSON.stringify(data),editor).run()
      return json(data)
    }
  }
  if (path === '/api/admin/maintenance' && method === 'GET') {
    const [failures,candidates] = await db.batch([
      db.prepare(`SELECT j.id,r.name,j.error,j.finished_at AS finishedAt FROM pdf_generation_jobs j
        JOIN equipment_revisions r ON r.id=j.revision_id WHERE j.state='failed'
        OR (j.state='running' AND j.expires_at<?) ORDER BY j.started_at DESC LIMIT 10`).bind(Date.now()),
      db.prepare(`SELECT (SELECT count(*) FROM equipment_assets WHERE cleanup_candidate_at IS NOT NULL)
        + (SELECT count(*) FROM reference_asset_checks WHERE cleanup_candidate_at IS NOT NULL) AS count`),
    ])
    return json({failures:failures.results,candidates:candidates.results[0]})
  }
  if (path === '/api/admin/operations-metrics' && method === 'GET') {
    const [counts,recent] = await db.batch([
      db.prepare(`SELECT (SELECT coalesce(sum(view_count),0) FROM equipment_daily_views WHERE view_date=?1) AS today,
        (SELECT coalesce(sum(view_count),0) FROM equipment_daily_views WHERE view_date BETWEEN ?2 AND ?1) AS month,
        (SELECT count(*) FROM correction_requests WHERE status IN ('open','reviewing')) AS pending,
        (SELECT max(created_at) FROM backup_runs) AS backup`).bind(seoulDay(),seoulDay(Date.now()-29*86400000)),
      db.prepare('SELECT equipment_id AS id,name,published_at AS date FROM public_equipment ORDER BY published_at DESC LIMIT 8'),
    ])
    return json({...(counts.results[0] as Record<string,unknown>),published:recent.results})
  }
  if (path === '/api/admin/statistics' && method === 'GET') return statistics(db, url.searchParams)
  if (path === '/api/admin/qr' && method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 150)
    const rows = await db.prepare(`SELECT e.id,e.public_slug AS slug,r.name,r.manufacturer,r.model,p.revision_id IS NOT NULL AS published
      FROM equipment e LEFT JOIN equipment_publications p ON p.equipment_id=e.id
      JOIN equipment_revisions r ON r.id=coalesce(p.revision_id,
        (SELECT id FROM equipment_revisions WHERE equipment_id=e.id ORDER BY revision_no DESC LIMIT 1))
      WHERE e.deleted_at IS NULL AND instr(lower(r.name),lower(?))>0 ORDER BY r.name,e.id LIMIT 100`).bind(q).all<{slug:string}>()
    return json(rows.results.map(row => {
      const address = equipmentAddress(env.PUBLIC_SITE_ORIGIN,row.slug)
      return {...row,...address,test:address.test || env.DEPLOYMENT_MODE === 'staging'}
    }))
  }
  if (path === '/api/admin/requests' && method === 'GET') {
    const state = url.searchParams.get('status') ?? ''
    const q = (url.searchParams.get('q') ?? '').trim().slice(0,150)
    const order = url.searchParams.get('order') === 'oldest' ? 'ASC' : 'DESC'
    return json((await db.prepare(`SELECT c.*,r.name,e.deleted_at FROM correction_requests c
      JOIN equipment_revisions r ON r.id=c.reported_revision_id JOIN equipment e ON e.id=c.equipment_id
      WHERE (?1='' OR c.status=?1) AND instr(lower(r.name),lower(?2))>0 ORDER BY c.created_at ${order}, c.id LIMIT 100`).bind(state,q).all()).results)
  }
  const match = /^\/api\/admin\/requests\/([\w-]+)$/.exec(path)
  if (match && method === 'PUT') {
    const value = await readJson(request, 16000)
    if (!value || typeof value.status !== 'string' || !Object.hasOwn(requestStates,value.status)
      || typeof value.resolution !== 'string' || value.resolution.length > 2000
      || typeof value.note !== 'string' || value.note.length > 2000) return problem(400,'처리 내용을 확인하세요.')
    const changed = await db.prepare(`UPDATE correction_requests SET status=?,resolution=?,handling_note=?,handled_by=?,handled_at=CURRENT_TIMESTAMP
      WHERE id=? AND handled_at IS ? AND status=? AND resolution IS ? AND handling_note IS ?`)
      .bind(value.status,value.resolution,value.note,editor,match[1],value.expectedAt ?? null,value.expectedStatus ?? null,value.expectedResolution ?? null,value.expectedNote ?? null).run()
    return changed.meta.changes ? json({ok:true}) : problem(409,'요청을 다시 불러오세요.')
  }
  return null
}
