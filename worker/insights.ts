import { uploadQuota } from './usage'
import { problem, readJson } from './admin-data'
import type { Env } from './admin'
import { inspectDocument } from './content-document'
import { readBytes, verifyUpload } from './content-assets'
import { serveFile, type StoredFile } from './file-response'
import { caller, originAllowed, type ChallengeVerifier } from './operations'
import { json } from './public-equipment'
import { sha256 } from './references'
import type { ContentNode } from '../shared/content-document'

const text = (value: unknown, min: number, max: number) => typeof value === 'string'
  && value.trim().length >= min && value.trim().length <= max ? value.trim() : null
const plainText = (node: ContentNode): string => node.text ?? (node.content ?? []).map(plainText).join(' ')
const validId = /^[a-z0-9-]{1,48}$/
const states = ['draft', 'published', 'private', 'deleted']
const suggestionStates = ['received', 'review', 'applied', 'closed']
const fields = 'p.id,p.title,p.category_id AS categoryId,c.name AS category,p.state,p.pinned,p.views,p.version,p.created_at AS createdAt,p.published_at AS publishedAt'
const postPath = /^\/([a-z0-9-]+)(?:\/files(?:\/([a-z0-9-]+))?)?$/

async function categories(db: D1DatabaseSession) {
  return (await db.prepare('SELECT id,name FROM insight_categories ORDER BY name').all()).results
}

async function image(db: D1DatabaseSession, env: Env, request: Request, url: URL, post: string, id: string, admin: boolean) {
  const asset = await db.prepare(`SELECT a.object_key,a.media_type,a.size_bytes,a.original_name FROM insight_assets i
    JOIN insight_posts p ON p.id=i.post_id JOIN assets a ON a.id=i.asset_id
    WHERE p.id=? AND a.id=? AND a.access_state='private' AND (?=1 OR (p.state='published'
      AND EXISTS (SELECT 1 FROM json_tree(p.document) n WHERE n.key='assetId' AND n.value=a.id)))`)
    .bind(post,id,Number(admin)).first<StoredFile>()
  return asset ? serveFile(env.FILES, asset, request, url) : problem(404,'사진을 찾을 수 없습니다.')
}

export async function publicInsights(request: Request, url: URL, env: Env, verify: ChallengeVerifier) {
  const db = env.DB.withSession('first-primary')
  const path = url.pathname.slice('/api/insights'.length)
  const match = postPath.exec(path)
  if (match?.[2] && ['GET','HEAD'].includes(request.method)) return image(db,env,request,url,match[1],match[2],false)
  if (path === '/suggestions' && request.method === 'POST') {
    if (!originAllowed(request,env)) return problem(403,'허용되지 않은 요청입니다.')
    const visitor = caller(request,env,url)
    if (!visitor || !env.CORRECTION_RATE_SECRET || !env.TURNSTILE_SITE_KEY || (env.DEPLOYMENT_MODE !== 'local' && !env.CORRECTION_LIMITER))
      return problem(503,'현재 건의 접수를 이용할 수 없습니다.')
    if (env.CORRECTION_LIMITER && !(await env.CORRECTION_LIMITER.limit({key:visitor})).success)
      return problem(429,'잠시 뒤 다시 시도하세요.')
    const data = await readJson(request,12000)
    const title = text(data?.title,2,150)
    const message = text(data?.message,10,2000)
    const category = text(data?.categoryId,1,48)
    const token = text(data?.token,1,2048)
    if (!title || !message || !category || !token || /[<>]/.test(title + message)) return problem(400,'제목, 분류, 건의 내용을 확인하세요.')
    const window = Math.floor(Date.now()/600000)
    const digest = await sha256(new Uint8Array(new TextEncoder().encode(`${env.CORRECTION_RATE_SECRET}|insights|${window}|${visitor}`)))
    const [, limit] = await db.batch([
      db.prepare('DELETE FROM correction_rate WHERE window < ?').bind(window),
      db.prepare('INSERT INTO correction_rate VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET count=count+1 WHERE count<5').bind(digest,window),
    ])
    if (!limit.meta.changes) return problem(429,'잠시 뒤 다시 시도하세요.')
    if (!await verify(token,env,url.hostname)) return problem(422,'스팸 방지 확인을 다시 진행하세요.')
    const result = await db.prepare(`INSERT INTO insight_suggestions(id,category_id,title,message)
      SELECT ?,id,?,? FROM insight_categories WHERE id=?`).bind(crypto.randomUUID(),title,message,category).run()
    return result.meta.changes ? json({ok:true},201) : problem(400,'분류를 확인하세요.')
  }
  const view = /^\/([a-z0-9-]+)\/view$/.exec(path)
  if (view && request.method === 'POST') {
    const visitor = caller(request,env,url)
    if (originAllowed(request,env) && visitor && env.VIEW_LIMITER && (await env.VIEW_LIMITER.limit({key:visitor})).success)
      await db.prepare("UPDATE insight_posts SET views=views+1 WHERE id=? AND state='published'").bind(view[1]).run()
    return new Response(null,{status:204})
  }
  if (request.method !== 'GET') return problem(405,'지원하지 않는 요청입니다.')
  if (match && !path.includes('/files')) {
    const row = await db.prepare(`SELECT ${fields},p.document FROM insight_posts p JOIN insight_categories c ON c.id=p.category_id
      WHERE p.id=? AND p.state='published'`).bind(match[1]).first<{document:string}>()
    return row ? json({...row,imageIds:[...(inspectDocument(JSON.parse(row.document))?.imageIds ?? [])]}) : problem(404,'게시글을 찾을 수 없습니다.')
  }
  if (path) return problem(404,'경로를 찾을 수 없습니다.')
  const query = (url.searchParams.get('q') ?? '').trim().slice(0,100)
  const category = (url.searchParams.get('category') ?? '').slice(0,48)
  const page = Math.min(1000,Math.max(1,Math.trunc(Number(url.searchParams.get('page')) || 1)))
  const items = await db.prepare(`SELECT ${fields} FROM insight_posts p JOIN insight_categories c ON c.id=p.category_id
    WHERE p.state='published' AND (?1='' OR p.category_id=?1) AND (?2='' OR instr(lower(p.title),lower(?2))>0 OR instr(lower(p.plain_text),lower(?2))>0)
    ORDER BY p.pinned DESC,p.published_at DESC,p.id LIMIT 21 OFFSET ?3`).bind(category,query,(page-1)*20).all()
  return json({items:items.results.slice(0,20),more:items.results.length>20,categories:await categories(db),siteKey:env.TURNSTILE_SITE_KEY ?? null})
}

export async function adminInsights(db: D1DatabaseSession, env: Env, request: Request, url: URL, path: string) {
  const route = path.slice('/api/admin/insights'.length)
  const { method } = request
  const match = postPath.exec(route)
  if (match?.[2] && ['GET','HEAD'].includes(method)) return image(db,env,request,url,match[1],match[2],true)
  if (match && route.endsWith('/files') && method === 'POST') {
    const mime = request.headers.get('content-type')
    if (mime !== 'image/jpeg' && mime !== 'image/png') return problem(415,'JPG 또는 PNG 사진을 등록하세요.')
    const existing = await db.prepare("SELECT id FROM insight_posts WHERE id=? AND state<>'deleted'").bind(match[1]).first()
    if (!existing) return problem(404,'편집할 게시글을 찾을 수 없습니다.')
    const bytes = await readBytes(request,10*1024**2)
    if (!bytes) return problem(413,'사진은 10 MiB까지 등록할 수 있습니다.')
    if (!await uploadQuota(db,env,bytes.length)) return problem(413,'관리자가 설정한 신규 업로드 한도에 도달했습니다.')
    if (!await verifyUpload(bytes,mime)) return problem(422,'사진이 손상되었거나 해상도 제한을 초과했습니다.')
    const id = crypto.randomUUID()
    const name = id + (mime === 'image/png' ? '.png' : '.jpg')
    const key = 'insights/' + match[1] + '/' + name
    const hash = await sha256(bytes)
    await db.batch([
      db.prepare("INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256) VALUES (?,'inline_image',?,?,?,?,?)")
        .bind(id,key,name,mime,bytes.length,hash),
      db.prepare('INSERT INTO insight_assets VALUES (?,?)').bind(id,match[1]),
    ])
    try { await env.FILES.put(key,bytes,{sha256:hash,httpMetadata:{contentType:mime}}) }
    catch { return problem(503,'사진 저장에 실패했습니다.') }
    await db.prepare("UPDATE assets SET access_state='private' WHERE id=?").bind(id).run()
    return json({id},201)
  }
  if (route === '/categories' && method === 'POST') {
    const data = await readJson(request,2000)
    const name = text(data?.name,2,60)
    const id = data?.id ?? crypto.randomUUID()
    if (!name || typeof id !== 'string' || !validId.test(id)) return problem(400,'분류 이름을 확인하세요.')
    const result = await db.prepare('INSERT OR IGNORE INTO insight_categories VALUES (?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name')
      .bind(id,name).run()
    return result.meta.changes ? json({id}) : problem(409,'같은 분류 이름이 있습니다.')
  }
  if (route === '/suggestions' && method === 'GET') {
    const offset = Math.min(20000,Math.max(0,Math.trunc(Number(url.searchParams.get('offset')) || 0)))
    return json((await db.prepare(`SELECT s.*,c.name AS category FROM insight_suggestions s JOIN insight_categories c ON c.id=s.category_id
      ORDER BY s.created_at DESC,s.id LIMIT 50 OFFSET ?`).bind(offset).all()).results)
  }
  const suggestion = /^\/suggestions\/([a-z0-9-]+)$/.exec(route)
  if (suggestion && method === 'PUT') {
    const data = await readJson(request,2000)
    if (!suggestionStates.includes(data?.state as string)) return problem(400,'처리 상태를 확인하세요.')
    const result = await db.prepare('UPDATE insight_suggestions SET state=? WHERE id=?').bind(data!.state as string,suggestion[1]).run()
    return result.meta.changes ? json({ok:true}) : problem(404,'건의를 찾을 수 없습니다.')
  }
  if (!route && method === 'GET') {
    const offset = Math.min(20000,Math.max(0,Math.trunc(Number(url.searchParams.get('offset')) || 0)))
    const items = await db.prepare(`SELECT ${fields} FROM insight_posts p JOIN insight_categories c ON c.id=p.category_id
      ORDER BY p.updated_at DESC,p.id LIMIT 50 OFFSET ?`).bind(offset).all()
    return json({items:items.results,categories:await categories(db)})
  }
  if (match && !route.includes('/files') && method === 'GET') {
    const row = await db.prepare(`SELECT ${fields},p.document FROM insight_posts p JOIN insight_categories c ON c.id=p.category_id WHERE p.id=?`).bind(match[1]).first()
    return row ? json(row) : problem(404,'게시글을 찾을 수 없습니다.')
  }
  if (!(method === 'POST' && !route) && !(method === 'PUT' && match && !route.includes('/files')))
    return problem(404,'경로를 찾을 수 없습니다.')
  const data = await readJson(request,110000)
  const title = text(data?.title,2,150)
  const category = text(data?.categoryId,1,48)
  const inspection = inspectDocument(data?.document)
  const state = method === 'POST' ? 'draft' : data?.state as string
  if (!title || !category || !inspection || inspection.anchors.size || inspection.imageIds.size > 20 || !states.includes(state)
    || !await db.prepare('SELECT 1 FROM insight_categories WHERE id=?').bind(category).first())
    return problem(400,'제목, 분류, 본문 또는 자료 연결을 확인하세요.')
  const document = JSON.stringify(data!.document)
  const searchable = plainText(data!.document as ContentNode).trim()
  if (state === 'published' && !searchable && !inspection.imageIds.size) return problem(400,'게시하려면 본문을 입력하세요.')
  const id = match?.[1] ?? crypto.randomUUID()
  if (inspection.imageIds.size) {
    const owned = await db.prepare(`SELECT count(*) AS count FROM insight_assets i JOIN assets a ON a.id=i.asset_id
      WHERE i.post_id=? AND a.access_state='private' AND i.asset_id IN (SELECT value FROM json_each(?))`)
      .bind(id,JSON.stringify([...inspection.imageIds])).first<number>('count')
    if (owned !== inspection.imageIds.size) return problem(422,'이 게시글에 저장된 사진만 연결할 수 있습니다.')
  }
  if (method === 'POST') {
    await db.prepare('INSERT INTO insight_posts(id,category_id,title,document,plain_text) VALUES (?,?,?,?,?)').bind(id,category,title,document,searchable).run()
  } else {
    const version = data?.version
    if (typeof version !== 'number' || !Number.isSafeInteger(version)) return problem(400,'편집 버전을 확인하세요.')
    const result = await db.prepare(`UPDATE insight_posts SET category_id=?1,title=?2,document=?3,plain_text=?4,state=?5,pinned=?6,
      published_at=CASE WHEN ?5='published' THEN coalesce(published_at,CURRENT_TIMESTAMP) ELSE published_at END,
      updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=?7 AND version=?8`)
      .bind(category,title,document,searchable,state,Number(data?.pinned === true),id,version).run()
    if (!result.meta.changes) return problem(409,'게시글이 변경되었습니다. 다시 열어 주세요.')
  }
  return json({id},method === 'POST' ? 201 : 200)
}
