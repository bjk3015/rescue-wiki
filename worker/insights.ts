import { quotaParams, uploadQuota, uploadQuotaGuard } from './usage'
import { problem, readJson } from './admin-data'
import type { Env } from './admin'
import { identifier, inspectDocument } from './content-document'
import { readBytes, uploadValidationVersion, verifyUpload } from './content-assets'
import { serveFile, type StoredFile } from './file-response'
import { caller, originAllowed, type ChallengeVerifier } from './operations'
import { json } from './public-equipment'
import { sha256 } from './sha256'
import type { ContentNode } from '../shared/content-document'

const text = (value: unknown, min: number, max: number) => typeof value === 'string'
  && value.trim().length >= min && value.trim().length <= max ? value.trim() : null
const plainText = (node: ContentNode): string => node.text ?? (node.content ?? []).map(plainText).join(' ')
const validId = /^[a-z0-9-]{1,48}$/
const publishedPosts = `FROM insight_publications live JOIN insight_posts p ON p.id=live.post_id
  JOIN insight_revisions v ON v.post_id=p.id AND v.version=live.version
  JOIN insight_categories c ON c.id=v.category_id`
const publicFields = 'p.id,v.title,v.category_id AS categoryId,c.name AS category,p.state,v.pinned,p.views,v.version,p.created_at AS createdAt,v.published_at AS publishedAt'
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
    WHERE p.id=? AND a.id=? AND a.access_state IN ('private','approved') AND (?=1 OR EXISTS (
      SELECT 1 FROM insight_publications live JOIN insight_revisions v ON v.post_id=live.post_id AND v.version=live.version,
      json_tree(v.document) n WHERE live.post_id=p.id AND p.state='published' AND n.key='assetId' AND n.value=a.id))`)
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
    const local = env.DEPLOYMENT_MODE === 'local'
    if (originAllowed(request,env) && visitor && env.VIEW_RATE_SECRET && (local || env.VIEW_LIMITER)
      && !request.headers.has('Cf-Access-Jwt-Assertion') && !request.headers.get('Cookie')?.includes('CF_Authorization=')
      && (!env.VIEW_LIMITER || (await env.VIEW_LIMITER.limit({key:visitor})).success)) {
      const now = Math.floor(Date.now()/1000)
      const digest = await sha256(new Uint8Array(new TextEncoder().encode(`${env.VIEW_RATE_SECRET}|insights|${Math.floor(now/60)}|${visitor}`)))
      await db.prepare(`INSERT OR IGNORE INTO insight_view_windows(post_id,visitor_digest,viewed_at)
        SELECT post_id,?,? FROM insight_publications WHERE post_id=?`).bind(digest,now,view[1]).run()
    }
    return new Response(null,{status:204})
  }
  if (request.method !== 'GET') return problem(405,'지원하지 않는 요청입니다.')
  if (match && !path.includes('/files')) {
    const row = await db.prepare(`SELECT ${publicFields},v.document,v.footnotes ${publishedPosts}
      WHERE p.id=? AND p.state='published'`).bind(match[1]).first<{document:string;footnotes:string}>()
    if (!row) return problem(404,'게시글을 찾을 수 없습니다.')
    const notes = await db.prepare(`SELECT value ->> '$.anchor' AS anchor,v.reference_id AS referenceId,v.title,v.id AS version
      FROM json_each(?) JOIN public_reference_versions v ON v.reference_id=value ->> '$.referenceId'
      ORDER BY json_each.key`).bind(row.footnotes).all()
    return json({...row,footnotes:notes.results,imageIds:[...(inspectDocument(JSON.parse(row.document))?.imageIds ?? [])]})
  }
  if (path) return problem(404,'경로를 찾을 수 없습니다.')
  const query = (url.searchParams.get('q') ?? '').trim().slice(0,100)
  const category = (url.searchParams.get('category') ?? '').slice(0,48)
  const page = Math.min(1000,Math.max(1,Math.trunc(Number(url.searchParams.get('page')) || 1)))
  const items = await db.prepare(`SELECT ${publicFields} ${publishedPosts}
    WHERE p.state='published' AND (?1='' OR v.category_id=?1) AND (?2='' OR instr(lower(v.title),lower(?2))>0 OR instr(lower(v.plain_text),lower(?2))>0)
    ORDER BY v.pinned DESC,v.published_at DESC,p.id LIMIT 21 OFFSET ?3`).bind(category,query,(page-1)*20).all()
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
    const hash = await sha256(bytes)
    const postId = match[1]
    const identity = [postId,mime,hash,uploadValidationVersion]
    const same = `SELECT a.id,a.object_key AS key,a.access_state AS state FROM insight_assets i
      JOIN assets a ON a.id=i.asset_id WHERE i.post_id=? AND a.media_type=? AND a.sha256=? AND a.validation_version=?
      AND a.access_state IN ('pending','private','approved') ORDER BY a.access_state='pending',a.created_at LIMIT 1`
    const find = () => db.prepare(same).bind(...identity).first<{id:string;key:string;state:string}>()
    let asset = await find()
    if (!asset) {
      if (!await verifyUpload(bytes,mime)) return problem(422,'사진이 손상되었거나 해상도 제한을 초과했습니다.')
      const id = crypto.randomUUID()
      const name = id + (mime === 'image/png' ? '.png' : '.jpg')
      const key = 'insights/' + postId + '/' + name
      const [reserved] = await db.batch([
        db.prepare(`INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256,validation_version)
          SELECT ?,'inline_image',?,?,?,?,?,? WHERE ${uploadQuotaGuard}
          AND EXISTS (SELECT 1 FROM insight_posts WHERE id=? AND state<>'deleted') AND NOT EXISTS (${same})`)
          .bind(id,key,name,mime,bytes.length,hash,uploadValidationVersion,...quotaParams(env,bytes.length),postId,...identity),
        db.prepare('INSERT INTO insight_assets SELECT id,? FROM assets WHERE id=?').bind(postId,id),
      ])
      asset = reserved.meta.changes ? {id,key,state:'pending'} : await find()
      if (!asset) return await uploadQuota(db,env,bytes.length)
        ? problem(409,'게시글이 변경되었습니다.') : problem(413,'관리자가 설정한 신규 업로드 한도에 도달했습니다.')
    }
    const active = "EXISTS (SELECT 1 FROM insight_posts WHERE id=? AND state<>'deleted')"
    if (asset.state !== 'pending') {
      const object = await env.FILES.head(asset.key)
      const live = await db.prepare(`SELECT 1 FROM assets WHERE id=? AND access_state IN ('private','approved') AND ${active}`).bind(asset.id,postId).first()
      if (!live) return problem(409,'게시글 또는 사진이 변경되었습니다.')
      return object?.size === bytes.length && object.checksums.toJSON().sha256 === hash
        ? json({id:asset.id,reused:true}) : problem(503,'기존 사진의 저장 상태를 확인할 수 없습니다.')
    }
    const pending = await db.prepare(`UPDATE assets SET created_at=CURRENT_TIMESTAMP
      WHERE id=? AND access_state='pending' AND ${active}`).bind(asset.id,postId).run()
    if (!pending.meta.changes) return problem(409,'같은 파일이 처리 중이거나 게시글이 변경되었습니다.')
    try {
      const stored = await env.FILES.put(asset.key,bytes,{sha256:hash,httpMetadata:{contentType:mime}})
      if (stored.size !== bytes.length || stored.checksums.toJSON().sha256 !== hash) throw new Error('R2 checksum')
    } catch { return problem(503,'사진 저장에 실패했습니다. 잠시 뒤 다시 시도하세요.') }
    const result = await db.prepare(`UPDATE assets SET access_state='approved'
      WHERE id=? AND access_state IN ('pending','private','approved') AND ${active}`).bind(asset.id,postId).run()
    return result.meta.changes ? json({id:asset.id},201) : problem(409,'사진 저장 중 게시글이 변경되었습니다.')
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
  const history = /^\/([a-z0-9-]+)\/history(?:\/(\d+))?$/.exec(route)
  if (history && method === 'GET') {
    const offset = history[2] ? 0 : Math.min(1_000_000,Math.max(0,Math.trunc(Number(url.searchParams.get('offset')) || 0)))
    const rows = await db.prepare(`SELECT v.version,v.title,v.published_at AS publishedAt,
      v.document,v.footnotes,coalesce(live.version=v.version,0) AS current
      FROM insight_revisions v LEFT JOIN insight_publications live ON live.post_id=v.post_id
      WHERE v.post_id=? AND (? IS NULL OR v.version=?) ORDER BY v.version DESC LIMIT 51 OFFSET ?`)
      .bind(history[1],history[2] ?? null,history[2] ?? null,offset).all()
    return history[2] ? rows.results.length ? json(rows.results[0]) : problem(404,'이전 버전을 찾을 수 없습니다.')
      : json({items:rows.results.slice(0,50).map(({version,title,publishedAt,current})=>({version,title,publishedAt,current})),
        more:rows.results.length>50})
  }
  if (history?.[2] && method === 'POST') {
    const data = await readJson(request,1000)
    if (data?.confirmation !== 'restore' || !Number.isSafeInteger(data.version))
      return problem(400,'복원할 버전과 현재 편집 버전을 확인하세요.')
    const restored = await db.prepare(`UPDATE insight_posts AS p SET
      (category_id,title,document,plain_text,pinned,footnotes)=(SELECT category_id,title,document,plain_text,pinned,footnotes
        FROM insight_revisions WHERE post_id=p.id AND version=?1),
      updated_at=CURRENT_TIMESTAMP,version=version+1
      WHERE p.id=?2 AND p.version=?3 AND state<>'deleted'
      AND EXISTS (SELECT 1 FROM insight_revisions WHERE post_id=p.id AND version=?1)`)
      .bind(history[2],history[1],data.version).run()
    return restored.meta.changes ? json({id:history[1]}) : problem(409,'게시글 또는 편집 버전이 변경되었습니다.')
  }
  if (match && !route.includes('/files') && method === 'GET') {
    const row = await db.prepare(`SELECT ${fields},p.document,p.footnotes,live.version AS publishedVersion
      FROM insight_posts p JOIN insight_categories c ON c.id=p.category_id
      LEFT JOIN insight_publications live ON live.post_id=p.id WHERE p.id=?`).bind(match[1]).first<{footnotes:string}>()
    return row ? json({...row,footnotes:JSON.parse(row.footnotes)}) : problem(404,'게시글을 찾을 수 없습니다.')
  }
  if (!(method === 'POST' && !route) && !(method === 'PUT' && match && !route.includes('/files')))
    return problem(404,'경로를 찾을 수 없습니다.')
  const data = await readJson(request,150000)
  const state = method === 'POST' ? 'draft' : data?.state as string
  const id = match?.[1] ?? crypto.randomUUID()
  const version = data?.version
  if (!states.includes(state) || (method === 'PUT' && (typeof version !== 'number' || !Number.isSafeInteger(version))))
    return problem(400,'조작과 편집 버전을 확인하세요.')
  if (state === 'private' || state === 'deleted') {
    const [updated] = await db.batch([
      db.prepare('UPDATE insight_posts SET state=?,updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=? AND version=?')
        .bind(state,id,version),
      db.prepare('DELETE FROM insight_publications WHERE post_id=? AND EXISTS (SELECT 1 FROM insight_posts WHERE id=? AND state=?)')
        .bind(id,id,state),
    ])
    return updated.meta.changes ? json({id}) : problem(409,'게시글이 변경되었습니다. 다시 열어 주세요.')
  }
  const title = text(data?.title,2,150)
  const category = text(data?.categoryId,1,48)
  const inspection = inspectDocument(data?.document)
  const notes = data?.footnotes ?? []
  if (!title || !category || !inspection || inspection.imageIds.size > 20 || !Array.isArray(notes) || notes.length > 30
    || notes.length !== inspection.anchors.size || new Set(notes.map(note => note?.anchor)).size !== notes.length
    || notes.some(note => !identifier(note?.referenceId) || !inspection.anchors.has(note?.anchor))
    || !await db.prepare('SELECT 1 FROM insight_categories WHERE id=?').bind(category).first())
    return problem(400,'제목, 분류, 본문 또는 자료 연결을 확인하세요.')
  const refs = JSON.stringify(notes.map(({anchor,referenceId})=>({anchor,referenceId})))
  const refGuard = `NOT EXISTS (SELECT 1 FROM json_each(?) n WHERE NOT EXISTS
    (SELECT 1 FROM public_reference_versions v WHERE v.reference_id=n.value ->> '$.referenceId'))`
  const document = JSON.stringify(data!.document)
  const searchable = plainText(data!.document as ContentNode).trim()
  if (state === 'published' && !searchable && !inspection.imageIds.size) return problem(400,'게시하려면 본문을 입력하세요.')
  const imageIds = JSON.stringify([...inspection.imageIds])
  const imageGuard = `NOT EXISTS (SELECT 1 FROM json_each(?) n WHERE NOT EXISTS (
    SELECT 1 FROM insight_assets i JOIN assets a ON a.id=i.asset_id
    WHERE i.post_id=? AND i.asset_id=n.value AND a.access_state IN ('private','approved')))`
  if (!await db.prepare(`SELECT 1 WHERE ${imageGuard} AND ${refGuard}`).bind(imageIds,id,refs).first())
    return problem(422,'이 글의 저장된 사진과 게시된 참고자료만 연결할 수 있습니다.')
  if (method === 'POST') {
    const inserted = await db.prepare(`INSERT INTO insight_posts(id,category_id,title,document,plain_text,footnotes)
      SELECT ?,?,?,?,?,? WHERE ${imageGuard} AND ${refGuard}`)
      .bind(id,category,title,document,searchable,refs,imageIds,id,refs).run()
    return inserted.meta.changes ? json({id},201) : problem(409,'자료 연결이 변경됐습니다.')
  }
  const publish = state === 'published'
  const nextVersion = Number(version) + 1
  const updated = db.prepare(`UPDATE insight_posts SET category_id=?,title=?,document=?,plain_text=?,footnotes=?,pinned=?,
    state=CASE WHEN ? THEN 'published' ELSE state END,
    published_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE published_at END,
    updated_at=CURRENT_TIMESTAMP,version=version+1
    WHERE id=? AND version=? AND state<>'deleted' AND ${imageGuard} AND ${refGuard} RETURNING version`)
    .bind(category,title,document,searchable,refs,Number(data?.pinned === true),Number(publish),Number(publish),id,version,imageIds,id,refs)
  const [saved] = await db.batch([updated,...(publish ? [
    db.prepare(`INSERT INTO insight_revisions(post_id,version,category_id,title,document,plain_text,pinned,footnotes,published_at)
      SELECT id,version,category_id,title,document,plain_text,pinned,footnotes,published_at
      FROM insight_posts WHERE id=? AND version=? AND changes()=1`).bind(id,nextVersion),
    db.prepare(`INSERT INTO insight_publications(post_id,version)
      SELECT post_id,version FROM insight_revisions WHERE post_id=? AND version=? AND changes()=1
      ON CONFLICT(post_id) DO UPDATE SET version=excluded.version`).bind(id,nextVersion),
  ] : [])])
  return saved.meta.changes ? json({id}) : problem(409,'게시글 또는 자료 연결이 변경되었습니다. 다시 열어 주세요.')
}
