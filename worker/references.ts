import { quotaParams, uploadQuotaGuard, type UsageEnv } from './usage'
import { problem, readJson } from './admin-data'
import { readBytes } from './content-assets'
import { serveFile, type StoredFile } from './file-response'
import { checkedPdf, maxUploadPdfBytes } from './pdf-validation'
import { json } from './public-equipment'
import type { PublicEnv } from './public-equipment'

const columns = `v.id, v.reference_id AS referenceId, v.title, v.source, v.description, v.change_note AS note,
  v.asset_id AS assetId, v.created_at AS createdAt, v.version_no AS version`
const latest = 'SELECT id FROM reference_versions WHERE reference_id = d.id ORDER BY version_no DESC LIMIT 1'
const ref = `FROM reference_documents d JOIN reference_versions v ON v.id = (${latest})
  LEFT JOIN reference_publications p ON p.reference_id = d.id`
const missing = () => problem(404, '공통 참고자료를 찾을 수 없습니다.')
const conflict = () => problem(409, '공통 참고자료가 변경되었습니다. 새로고침 후 다시 시도하세요.')

export async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function search(db: D1DatabaseSession, url: URL) {
  const query = (url.searchParams.get('q') ?? '').trim().slice(0, 200)
  const offset = Math.max(0, Math.min(100_000, Math.trunc(Number(url.searchParams.get('offset')) || 0)))
  const results = await db.prepare(`SELECT ${columns}, p.version_id AS publishedId ${ref}
    WHERE d.deleted_at IS NULL AND (?1 = '' OR instr(lower(v.title),lower(?1)) > 0
    OR instr(lower(v.source),lower(?1)) > 0 OR instr(lower(v.description),lower(?1)) > 0)
    ORDER BY v.created_at DESC, d.id LIMIT 51 OFFSET ?2`).bind(query, offset).all()
  return json({ items: results.results.slice(0, 50), more: results.results.length > 50 })
}

async function detail(db: D1DatabaseSession, id: string) {
  const [versions, equipment] = await db.batch([
    db.prepare(`SELECT ${columns}, p.version_id AS publishedId FROM reference_versions v
      JOIN reference_documents d ON d.id = v.reference_id LEFT JOIN reference_publications p ON p.reference_id = d.id
      WHERE d.id = ? AND d.deleted_at IS NULL ORDER BY v.version_no DESC`).bind(id),
    db.prepare(`SELECT e.id, e.public_slug AS slug, max(r.name) AS name,
      max(CASE WHEN p.revision_id = r.id THEN 1 ELSE 0 END) AS published
      FROM footnotes f JOIN content_items c ON c.id = f.content_id JOIN equipment_revisions r ON r.id = c.revision_id
      JOIN equipment e ON e.id = r.equipment_id LEFT JOIN equipment_publications p ON p.equipment_id = e.id
      WHERE f.reference_id = ? AND e.deleted_at IS NULL AND (r.sealed_at IS NULL OR r.id = p.revision_id)
      GROUP BY e.id ORDER BY name`).bind(id),
  ])
  return versions.results.length ? json({ versions: versions.results, equipment: equipment.results }) : missing()
}

async function save(db: D1DatabaseSession, files: R2Bucket, request: Request, url: URL, editor: string, id: string | undefined, usageEnv: UsageEnv) {
  let fields = url.searchParams
  const header = request.headers.get('X-Rescue-Reference')
  if (header) {
    try {
      const value = JSON.parse(decodeURIComponent(header))
      fields = new URLSearchParams(Object.entries(value).filter((entry): entry is [string,string] => typeof entry[1] === 'string'))
    } catch { return problem(400, '참고자료 입력을 확인하세요.') }
  }
  const title = (fields.get('title') ?? '').trim()
  const source = fields.get('source')?.trim() || null
  const description = fields.get('description')?.trim() || null
  const note = fields.get('note')?.trim() || null
  if (!title || title.length > 200 || (source?.length ?? 0) > 500 || (description?.length ?? 0) > 3000 || (note?.length ?? 0) > 2000)
    return problem(400, '제목, 출처, 설명과 수정 메모를 확인하세요.')
  const previous = id ? await db.prepare(`SELECT v.id, v.version_no AS version, v.asset_id AS assetId ${ref}
    WHERE d.id = ? AND d.deleted_at IS NULL`).bind(id).first<{ id: string; version: number; assetId: string }>() : null
  if (id && (!previous || previous.id !== fields.get('base'))) return conflict()
  const referenceId = id ?? crypto.randomUUID()
  const versionId = crypto.randomUUID()
  let asset = previous?.assetId ?? ''
  const replace = request.headers.get('content-type') === 'application/pdf'
  if (replace) {
    const original = (fields.get('name') ?? '').trim()
    if (original.length > 255 || !/^[^/\\\p{Cc}]+\.pdf$/iu.test(original)) return problem(415, 'PDF 파일명을 확인하세요.')
    const bytes = await readBytes(request, maxUploadPdfBytes)
    if (!bytes) return problem(413, '참고자료 PDF는 25 MiB까지 등록할 수 있습니다.')
    try { await checkedPdf(bytes) } catch { return problem(422, 'PDF의 형식, 쪽수와 능동 콘텐츠를 확인하세요.') }
    asset = crypto.randomUUID()
    const key = `references/${referenceId}/${asset}.pdf`
    const hash = await sha256(bytes)
    const [reserved] = await db.batch([
      db.prepare(`INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256)
        SELECT ?,'reference_pdf',?,?,'application/pdf',?,? WHERE ${uploadQuotaGuard}`)
        .bind(asset,key,original,bytes.length,hash,...quotaParams(usageEnv,bytes.length)),
      db.prepare(`INSERT INTO reference_asset_checks(asset_id,reference_id,cleanup_candidate_at)
        SELECT id,?,CURRENT_TIMESTAMP FROM assets WHERE id=?`).bind(referenceId,asset),
    ])
    if (!reserved.meta.changes) return problem(413,'관리자가 설정한 신규 업로드 한도에 도달했습니다.')
    const object = await files.put(key, bytes, { sha256: hash, httpMetadata: { contentType: 'application/pdf' } })
    if (object.size !== bytes.length || object.checksums.toJSON().sha256 !== hash) return problem(503, '파일 저장 결과를 확인할 수 없습니다.')
  } else if (!asset) return problem(415, 'PDF 파일을 선택하세요.')
  const inserted = await db.batch([
    ...(!id ? [db.prepare('INSERT INTO reference_documents(id) VALUES (?)').bind(referenceId)] : []),
    db.prepare(`INSERT INTO reference_versions(id,reference_id,version_no,title,source,description,asset_id,editor_id,change_note)
      SELECT ?,d.id,?,?,?,?,?,?,? FROM reference_documents d WHERE d.id = ? AND d.deleted_at IS NULL AND (${latest}) IS ?`)
      .bind(versionId, (previous?.version ?? 0) + 1, title, source, description, asset, editor, note, referenceId, previous?.id ?? null),
    ...(replace ? [
      db.prepare(`UPDATE assets SET access_state='private' WHERE id = ? AND EXISTS (SELECT 1 FROM reference_versions WHERE id = ?)`).bind(asset, versionId),
      db.prepare(`UPDATE reference_asset_checks SET verified_at=CURRENT_TIMESTAMP,cleanup_candidate_at=NULL
        WHERE asset_id = ? AND EXISTS (SELECT 1 FROM reference_versions WHERE id = ?)`).bind(asset, versionId),
    ] : []),
  ])
  return inserted[id ? 0 : 1].meta.changes ? json({ id: referenceId, versionId }, 201) : conflict()
}

async function approve(db: D1DatabaseSession, files: R2Bucket, request: Request, id: string) {
  const input = await readJson(request, 4000)
  if (!input || typeof input.versionId !== 'string' || !(input.publishedId === null || typeof input.publishedId === 'string'))
    return problem(400, '검토한 자료 버전을 확인하세요.')
  const asset = await db.prepare(`SELECT a.id,a.object_key AS key,a.sha256 AS hash,a.size_bytes AS size FROM assets a
    JOIN reference_versions v ON v.asset_id = a.id WHERE v.id = ? AND v.reference_id = ?
    AND a.access_state IN ('private','approved')`).bind(input.versionId, id)
    .first<{ id: string; key: string; hash: string; size: number }>()
  const object = asset && await files.head(asset.key)
  if (!asset || !object || object.size !== asset.size || object.checksums.toJSON().sha256 !== asset.hash)
    return problem(422, '검증된 참고자료 PDF를 확인하세요.')
  // Legacy reference files must pass the current PDF policy before a new approval.
  if (!await db.prepare('SELECT 1 FROM reference_asset_checks WHERE asset_id = ? AND verified_at IS NOT NULL').bind(asset.id).first()) {
    if (asset.size > maxUploadPdfBytes) return problem(422, 'PDF 파일 크기 제한을 초과했습니다.')
    const stored = await files.get(asset.key)
    try { if (!stored) throw new Error(); await checkedPdf(new Uint8Array(await stored.arrayBuffer())) }
    catch { return problem(422, '참고자료 PDF의 안전 검증에 실패했습니다.') }
  }
  const guard = `SELECT v.id ${ref} WHERE d.id = ? AND d.deleted_at IS NULL AND v.id = ? AND p.version_id IS ?`
  const args = [id, input.versionId, input.publishedId]
  const [, result] = await db.batch([
    db.prepare(`UPDATE assets SET access_state='approved' WHERE id = ? AND access_state IN ('private','approved')
      AND EXISTS (${guard})`).bind(asset.id, ...args),
    db.prepare(`INSERT INTO reference_publications(reference_id,version_id,published_at)
      SELECT ?,v.id,CURRENT_TIMESTAMP FROM reference_versions v JOIN assets a ON a.id=v.asset_id
      WHERE v.id IN (${guard}) AND a.access_state='approved'
      ON CONFLICT(reference_id) DO UPDATE SET version_id=excluded.version_id,published_at=excluded.published_at`).bind(id, ...args),
  ])
  return result.meta.changes ? json({ ok: true }) : conflict()
}

export async function adminReferences(db: D1DatabaseSession, files: R2Bucket, request: Request, url: URL, editor: string, path: string, usageEnv: UsageEnv = {}) {
  const match = /^\/api\/admin\/references(?:\/([\w:-]+)(?:\/(approve|files)(?:\/([\w:-]+))?)?)?$/.exec(path)
  if (!match) return missing()
  const [, id, action, version] = match
  const { method } = request
  if (action === 'files' && version && (method === 'GET' || method === 'HEAD')) {
    const asset = await db.prepare(`SELECT a.object_key,a.media_type,a.size_bytes,a.original_name FROM reference_versions v
      JOIN assets a ON a.id=v.asset_id JOIN reference_documents d ON d.id=v.reference_id
      WHERE v.id=? AND d.id=? AND d.deleted_at IS NULL AND a.access_state IN ('private','approved')`).bind(version, id).first<StoredFile>()
    return asset ? serveFile(files, asset, request, url) : missing()
  }
  if (action === 'approve' && !version && method === 'POST') return approve(db, files, request, id)
  if (action) return missing()
  if (method === 'GET') return id ? detail(db, id) : search(db, url)
  if ((!id && method === 'POST') || (id && method === 'PUT')) return save(db, files, request, url, editor, id, usageEnv)
  return problem(405, '지원하지 않는 요청 방식입니다.')
}

export async function publicReference(request: Request, url: URL, env: PublicEnv) {
  const match = /^\/api\/references\/([\w:-]+)(\/pdf)?$/.exec(url.pathname.replace(/%3A/gi, ':'))
  if (!match) return missing()
  const [, id, pdf] = match
  const db = env.DB.withSession('first-primary')
  if (!pdf) {
    const version = await db.prepare(`SELECT id AS version,title,source,description FROM public_reference_versions WHERE reference_id = ?`).bind(id).first()
    return version ? json(version) : missing()
  }
  const asset = await db.prepare(`SELECT a.object_key,a.media_type,a.size_bytes,a.original_name FROM public_reference_versions v
    JOIN assets a ON a.id=v.asset_id WHERE v.reference_id=? AND (?2 IS NULL OR v.id=?2)`).bind(id,url.searchParams.get('version')).first<StoredFile>()
  return asset ? serveFile(env.FILES, asset, request, url) : missing()
}
