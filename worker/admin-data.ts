import { serveFile, type StoredFile } from './file-response'
import { loadContent, validateContent, writeContent } from './content-data'
import type { AdminDetail, BasicEquipment } from '../shared/admin-equipment'
import { type DocumentItem, type EquipmentDetail, youtubeUrl } from '../shared/public-equipment'
import { categoryPaths, json } from './public-equipment'

export const problem = (status: number, error: string) => json({ error }, status)
const missing = () => problem(404, '장비를 찾을 수 없습니다.')
const conflict = () => problem(409, '장비가 변경되었습니다. 내용을 확인한 뒤 다시 시도하세요.')

const rows = `${categoryPaths}, managed AS (
  SELECT e.id, e.public_slug AS slug, r.id AS revisionId, pub.revision_id AS publicationId,
    draft.id AS draftId, r.edit_version AS editVersion, r.name, r.manufacturer, r.model,
    r.category_id AS categoryId, '03-' || p.path AS categoryCode, p.label AS categoryLabel,
    r.service_life_years AS serviceLife, r.change_note AS note, r.cover_asset_id AS coverId,
    e.created_at AS createdAt, r.updated_at AS updatedAt
  FROM equipment e
  LEFT JOIN equipment_publications pub ON pub.equipment_id = e.id
  LEFT JOIN equipment_revisions draft ON draft.equipment_id = e.id AND draft.sealed_at IS NULL
  JOIN equipment_revisions r ON r.id = coalesce(draft.id, pub.revision_id, (
    SELECT id FROM equipment_revisions WHERE equipment_id = e.id ORDER BY revision_no DESC LIMIT 1
  ))
  JOIN paths p ON p.id = r.category_id
  WHERE e.deleted_at IS NULL
)`

export async function dashboard(db: D1DatabaseSession) {
  const [counts, recent] = await db.batch([
    db.prepare(`${rows} SELECT count(*) AS total, count(publicationId) AS published,
      count(*) - count(publicationId) AS private, count(draftId) AS drafting FROM managed`),
    db.prepare(`${rows} SELECT * FROM managed ORDER BY updatedAt DESC, id LIMIT 8`),
  ])
  return json({ counts: counts.results[0], recent: recent.results })
}

export async function listEquipment(db: D1DatabaseSession, params: URLSearchParams) {
  const q = (params.get('q') ?? '').trim().slice(0, 200)
  const category = Number(params.get('category'))
  if (!Number.isSafeInteger(category) || category < 0) return problem(400, '분류를 확인하세요.')
  const state = params.get('state') ?? ''
  const page = Math.min(1000000, Math.max(1, Math.trunc(Number(params.get('page'))) || 1))
  const order = params.get('sort') === 'name' ? 'name COLLATE NOCASE'
    : params.get('sort') === 'created' ? 'createdAt DESC' : 'updatedAt DESC'
  const filter = `FROM managed WHERE
    (?1 = '' OR instr(lower(name), lower(?1)) > 0 OR instr(lower(manufacturer), lower(?1)) > 0
      OR instr(lower(model), lower(?1)) > 0 OR instr(categoryCode, ?1) > 0
      OR EXISTS (SELECT 1 FROM equipment_aliases a WHERE a.revision_id = revisionId AND instr(lower(a.alias), lower(?1)) > 0))
    AND (?2 = 0 OR EXISTS (SELECT 1 FROM paths p JOIN paths parent ON parent.id = ?2
      WHERE p.id = categoryId AND (p.path = parent.path OR instr(p.path, parent.path || '-') = 1)))
    AND CASE ?3 WHEN 'public' THEN publicationId IS NOT NULL WHEN 'private' THEN publicationId IS NULL
      WHEN 'draft' THEN draftId IS NOT NULL ELSE 1 END`
  const [items, counts] = await db.batch([
    db.prepare(`${rows} SELECT * ${filter} ORDER BY ${order}, id LIMIT 20 OFFSET ?4`).bind(q, category, state, (page - 1) * 20),
    db.prepare(`${rows} SELECT count(*) AS total ${filter}`).bind(q, category, state),
  ])
  return json({ items: items.results, total: (counts.results[0] as { total: number }).total, page })
}

export async function categories(db: D1DatabaseSession) {
  return json((await db.prepare(`${categoryPaths} SELECT id, parent_id AS parentId, code, name, label FROM paths ORDER BY path`).all()).results)
}

export async function equipmentDetail(db: D1DatabaseSession, id: string) {
  return db.prepare(`${rows} SELECT managed.*,
    (SELECT json_group_array(alias) FROM (SELECT alias FROM equipment_aliases WHERE revision_id = managed.revisionId ORDER BY alias)) AS aliases,
    EXISTS(SELECT 1 FROM publishable_equipment_revisions WHERE id = managed.revisionId) AS publishable,
    (SELECT name FROM equipment_revisions WHERE id = publicationId) AS publishedName
    FROM managed WHERE id = ?`).bind(id).first<Omit<AdminDetail, 'aliases'> & { aliases: string }>()
}

const textValue = (value: unknown, max: number): value is string | null =>
  value === null || (typeof value === 'string' && value.length <= max)

export async function readJson(request: Request, maxBytes: number) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' || !request.body) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    raw += decoder.decode(value, { stream: true })
  }
  try { return JSON.parse(raw + decoder.decode()) } catch { return null }
}

export async function readBasic(request: Request, db: D1DatabaseSession) {
  const body = await readJson(request, request.method === 'PUT' ? 850_000 : 24_000)
  if (!body || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 200
    || !textValue(body.manufacturer, 200) || !textValue(body.model, 200) || !textValue(body.note, 2000)
    || !Number.isSafeInteger(body.categoryId)
    || (body.serviceLife !== null && (!Number.isSafeInteger(body.serviceLife) || body.serviceLife < 1))
    || !Array.isArray(body.aliases) || body.aliases.length > 40
    || !body.aliases.every((alias: unknown) => typeof alias === 'string' && alias.length <= 200)) return null
  if (!await db.prepare('SELECT id FROM categories WHERE id = ?').bind(body.categoryId).first()) return null
  const basic: BasicEquipment = {
    name: body.name.trim(), manufacturer: body.manufacturer?.trim() || null,
    model: body.model?.trim() || null, note: body.note?.trim() || null,
    categoryId: body.categoryId, serviceLife: body.serviceLife,
    aliases: [...new Set<string>(body.aliases.map((alias: string) => alias.trim()).filter(Boolean))],
  }
  return { basic, revisionId: body.revisionId, editVersion: body.editVersion, content: body.content as unknown }
}

function addAliases(db: D1DatabaseSession, revisionId: string, aliases: string[], exists: string, guard: unknown[]) {
  return db.prepare(`INSERT INTO equipment_aliases(revision_id, alias)
    SELECT ?, value FROM json_each(?) WHERE EXISTS (${exists})`).bind(revisionId, JSON.stringify(aliases), ...guard)
}

const values = (basic: Omit<BasicEquipment, 'aliases'>) => [
  basic.categoryId, basic.name, basic.manufacturer, basic.model, basic.serviceLife, basic.note,
]

const active = 'SELECT 1 FROM equipment WHERE id = ? AND deleted_at IS NULL'

export async function createEquipment(db: D1DatabaseSession, basic: BasicEquipment, editor: string) {
  const id = crypto.randomUUID()
  const slug = crypto.randomUUID()
  const revisionId = crypto.randomUUID()
  await db.batch([
    db.prepare('INSERT INTO equipment(id, public_slug) VALUES (?, ?)').bind(id, slug),
    db.prepare(`INSERT INTO equipment_revisions
      (id, equipment_id, revision_no, category_id, name, manufacturer, model, service_life_years, change_note, editor_id)
      VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`).bind(revisionId, id, ...values(basic), editor),
    addAliases(db, revisionId, basic.aliases, 'SELECT 1', []),
  ])
  return json({ id, slug }, 201)
}

function copyContent(db: D1DatabaseSession, source: string, target: string, sameEquipment: boolean) {
  const exists = 'EXISTS (SELECT 1 FROM equipment_revisions WHERE id = ?2)'
  const statements = [
    db.prepare(`INSERT INTO specification_rows SELECT ?2, position, label, value FROM specification_rows
      WHERE revision_id = ?1 AND ${exists}`).bind(source, target),
    db.prepare(`INSERT INTO video_links SELECT ?2, position, title, source, description, url FROM video_links
      WHERE revision_id = ?1 AND ${exists}`).bind(source, target),
    db.prepare(`INSERT INTO content_items(id, revision_id, section, position, title, source, description,
        production_mode, document_json, document_schema_version, uploaded_asset_id, editor_key)
      SELECT ?2 || ':' || section || ':' || position, ?2, section, position, title, source, description,
        production_mode, document_json, document_schema_version, uploaded_asset_id, coalesce(editor_key, id)
      FROM content_items WHERE revision_id = ?1 AND ${exists}
        AND (?3 OR production_mode = 'web')`).bind(source, target, sameEquipment ? 1 : 0),
    db.prepare(`INSERT INTO footnotes SELECT next.id, f.anchor_id, f.reference_id
      FROM footnotes f JOIN content_items old ON old.id = f.content_id
      JOIN content_items next ON next.revision_id = ?2 AND next.section = old.section AND next.position = old.position
      WHERE old.revision_id = ?1`).bind(source, target),
  ]
  if (sameEquipment) statements.push(db.prepare(`INSERT INTO content_images(content_id, asset_id)
    SELECT next.id, i.asset_id FROM content_images i JOIN content_items old ON old.id = i.content_id
    JOIN content_items next ON next.revision_id = ?2 AND next.section = old.section AND next.position = old.position
    WHERE old.revision_id = ?1`).bind(source, target))
  return statements
}

export async function saveEquipment(db: D1DatabaseSession, id: string, request: Request, editor: string) {
  const input = await readBasic(request, db)
  if (!input || typeof input.revisionId !== 'string' || !Number.isSafeInteger(input.editVersion)) {
    return problem(400, '입력값을 확인하세요.')
  }
  const item = await equipmentDetail(db, id)
  if (!item) return missing()
  if (item.revisionId !== input.revisionId || item.editVersion !== input.editVersion) return conflict()
  const content = input.content === undefined ? undefined : await validateContent(db, id, item.revisionId, input.content)
  if (content === null) return problem(400, '제원, 문서, 영상 또는 연결 파일을 확인하세요. 기존 각주가 있는 문서는 앵커를 보존해야 합니다.')
  const coverId = content === undefined ? item.coverId : content.coverId
  const { basic } = input
  const unchanged = values(basic).every((value, index) => value === values(item)[index])
    && JSON.stringify([...basic.aliases].sort()) === JSON.stringify((JSON.parse(item.aliases) as string[]).sort())
  if (unchanged && !content) return json({ revisionId: item.revisionId, editVersion: item.editVersion })

  if (!item.draftId) {
    const target = crypto.randomUUID()
    const [result] = await db.batch([
      db.prepare(`${rows} INSERT INTO equipment_revisions
        (id, equipment_id, revision_no, category_id, name, manufacturer, model, service_life_years,
          change_note, cover_asset_id, editor_id, based_on_revision_id, edit_version)
        SELECT ?, r.equipment_id, (SELECT max(revision_no) + 1 FROM equipment_revisions WHERE equipment_id = m.id),
          ?, ?, ?, ?, ?, ?, ?, ?, r.id, 1
        FROM managed m JOIN equipment_revisions r ON r.id = m.revisionId
        WHERE m.id = ? AND m.revisionId = ? AND m.editVersion = ? AND m.draftId IS NULL
          AND m.publicationId IS ?`).bind(target, ...values(basic), coverId, editor, id, item.revisionId, item.editVersion, item.publicationId),
      ...copyContent(db, item.revisionId, target, true),
      addAliases(db, target, basic.aliases, 'SELECT 1 FROM equipment_revisions WHERE id = ?', [target]),
      ...(content ? writeContent(db, target, content, 'id = ?', [target]) : []),
    ])
    return result.meta.changes ? json({ revisionId: target, editVersion: 1 }) : conflict()
  }

  const condition = `id = ? AND equipment_id = ? AND sealed_at IS NULL AND edit_version = ? AND EXISTS (${active})`
  const guard = [item.revisionId, id, item.editVersion, id]
  const exists = `SELECT 1 FROM equipment_revisions WHERE ${condition}`
  const result = await db.batch([
    db.prepare(`DELETE FROM equipment_aliases WHERE revision_id = ? AND EXISTS (${exists})`).bind(item.revisionId, ...guard),
    addAliases(db, item.revisionId, basic.aliases, exists, guard),
    db.prepare(`UPDATE content_items SET generated_asset_id = NULL
      WHERE revision_id = ? AND generated_asset_id IS NOT NULL
        AND EXISTS (${exists})`).bind(item.revisionId, ...guard),
    ...(content ? writeContent(db, item.revisionId, content, condition, guard) : []),
    db.prepare(`UPDATE equipment_revisions SET category_id = ?, name = ?, manufacturer = ?, model = ?,
      service_life_years = ?, change_note = ?, cover_asset_id = ?, editor_id = ?, updated_at = CURRENT_TIMESTAMP, edit_version = edit_version + 1
      WHERE ${condition}`).bind(...values(basic), coverId, editor, ...guard),
  ])
  return result.at(-1)?.meta.changes ? json({ revisionId: item.revisionId, editVersion: item.editVersion + 1 }) : conflict()
}

interface ExpectedEdit { revisionId: string; editVersion: number }
export const matchesEdit = (item: ExpectedEdit, edit: ExpectedEdit) =>
  item.revisionId === edit.revisionId && item.editVersion === edit.editVersion

export async function duplicateEquipment(db: D1DatabaseSession, sourceId: string, editor: string, expected: ExpectedEdit) {
  const source = await equipmentDetail(db, sourceId)
  if (!source) return missing()
  if (!matchesEdit(source, expected)) return conflict()
  const id = crypto.randomUUID()
  const slug = crypto.randomUUID()
  const target = crypto.randomUUID()
  const sourceContent = await loadContent(db, source.revisionId, source.coverId)
  let omitted = Number(Boolean(source.coverId)) + sourceContent.documents.filter((item) => item.mode === 'upload').length
  function removePhotos(node: import('../shared/content-document').ContentNode): import('../shared/content-document').ContentNode {
    if (!Array.isArray(node.content)) return node
    return { ...node, content: node.content.filter((child) => {
      if (child?.type !== 'image') return true
      omitted++
      return false
    }).map(removePhotos) }
  }
  const clean = sourceContent.documents.filter((item) => item.document).map((item) => ({
    key: item.key, document: JSON.stringify(removePhotos(item.document!)),
  }))
  const [result] = await db.batch([
    db.prepare(`${rows} INSERT INTO equipment(id, public_slug)
      SELECT ?, ? FROM managed WHERE id = ? AND revisionId = ? AND editVersion = ?`)
      .bind(id, slug, sourceId, source.revisionId, source.editVersion),
    db.prepare(`INSERT INTO equipment_revisions
      (id, equipment_id, revision_no, category_id, name, manufacturer, model, service_life_years, editor_id)
      SELECT ?, ?, 1, category_id, name, manufacturer, model, service_life_years, ?
      FROM equipment_revisions WHERE id = ? AND EXISTS (${active})`).bind(target, id, editor, source.revisionId, id),
    addAliases(db, target, JSON.parse(source.aliases), 'SELECT 1 FROM equipment_revisions WHERE id = ?', [target]),
    ...copyContent(db, source.revisionId, target, false),
    db.prepare(`UPDATE content_items SET document_json = (
      SELECT value ->> '$.document' FROM json_each(?1) WHERE value ->> '$.key' = editor_key
    ) WHERE revision_id = ?2 AND production_mode = 'web' AND section <> 'combined'`).bind(JSON.stringify(clean), target),
  ])
  return result.meta.changes ? json({ id, slug, omitted }, 201) : conflict()
}

export async function changeVisibility(db: D1DatabaseSession, id: string, action: string, expected: ExpectedEdit) {
  const item = await equipmentDetail(db, id)
  if (!item) return missing()
  if (!matchesEdit(item, expected)) return conflict()
  const guard = `SELECT id FROM managed WHERE id = ? AND revisionId = ? AND editVersion = ?`
  const args = [id, expected.revisionId, expected.editVersion]
  if (action === 'trash') {
    const [result] = await db.batch([
      db.prepare(`${rows} UPDATE equipment SET deleted_at = CURRENT_TIMESTAMP WHERE id IN (${guard})`).bind(...args),
      db.prepare('DELETE FROM equipment_publications WHERE equipment_id = ? AND changes() = 1').bind(id),
    ])
    return result.meta.changes ? json({ ok: true }) : conflict()
  }
  if (action === 'unpublish') {
    const result = await db.prepare(`${rows} DELETE FROM equipment_publications WHERE equipment_id IN (${guard})`).bind(...args).run()
    return result.meta.changes ? json({ ok: true }) : conflict()
  }
  return problem(405, '지원하지 않는 요청 방식입니다.')
}

export const reviewFilesMatch = `NOT EXISTS (SELECT 1 FROM content_items c WHERE c.revision_id=r.id AND c.production_mode='web'
  AND NOT EXISTS (SELECT 1 FROM pdf_generated_files f WHERE f.job_id=j.id AND f.content_id=c.id AND f.asset_id=c.generated_asset_id))
  AND EXISTS (SELECT 1 FROM content_items c WHERE c.revision_id=r.id AND c.section='combined')`

export async function preview(db: D1DatabaseSession, id: string, published: boolean, review: string | null) {
  const [base, specs, content, videos] = await db.batch([
    db.prepare(`${rows} SELECT m.slug, r.name, r.manufacturer, r.model, r.cover_asset_id AS coverId,
      r.service_life_years AS serviceLife, r.updated_at AS updatedAt, p.path AS categoryPath,
      '03-' || p.path AS categoryCode, p.label AS categoryLabel,
      (SELECT generated_asset_id FROM content_items WHERE revision_id=r.id AND section='combined') AS combinedId
      FROM managed m JOIN equipment_revisions r ON r.id = CASE WHEN ?2 THEN m.publicationId ELSE m.revisionId END
      JOIN paths p ON p.id = r.category_id WHERE m.id = ?1 AND (?3 IS NULL OR EXISTS (
        SELECT 1 FROM pdf_generation_jobs j WHERE j.id=?3 AND j.revision_id=r.id AND j.edit_version=r.edit_version
        AND j.state='ready' AND j.publication_id IS m.publicationId AND ${reviewFilesMatch} AND j.reference_snapshot = (
          SELECT json_group_array(json_array(reference_id,version_id)) FROM (
            SELECT reference_id,version_id FROM revision_pdf_references WHERE revision_id=r.id ORDER BY reference_id
          )
        )
      ))`).bind(id, Number(published), review),
    ...[
      'SELECT label, value FROM specification_rows',
      `SELECT id, section, title, source, description, document_json AS document,
        coalesce(uploaded_asset_id, generated_asset_id) AS fileId,
        (SELECT json_group_array(asset_id) FROM content_images WHERE content_id = content_items.id) AS images,
        (SELECT json_group_array(json_object('anchor',f.anchor_id,'referenceId',f.reference_id,'title',v.title))
          FROM footnotes f JOIN public_reference_versions v ON v.reference_id=f.reference_id WHERE f.content_id=content_items.id) AS notes
        FROM content_items`,
      'SELECT title, source, description, url FROM video_links',
    ].map((sql) => db.prepare(`${rows} ${sql} WHERE revision_id = (
      SELECT CASE WHEN ?2 THEN publicationId ELSE revisionId END FROM managed WHERE id = ?1
    ) ORDER BY position`).bind(id, Number(published))),
  ])
  if (!base.results.length) return review ? problem(409, '검토한 수정본이 변경되었습니다. 새 PDF를 생성하고 다시 검토하세요.') : missing()
  return json({
    ...(base.results[0] as Record<string, unknown>), specs: specs.results,
    documents: (content.results as (Omit<DocumentItem, 'imageIds' | 'footnotes'> & { images: string; notes: string })[]).map(({ images, notes, ...item }) => ({ ...item, imageIds: JSON.parse(images), footnotes: JSON.parse(notes) })),
    videos: (videos.results as EquipmentDetail['videos']).flatMap((video) => {
      const url = youtubeUrl(video.url)
      return url ? [{ ...video, url }] : []
    }),
  })
}

export async function adminAsset(db: D1DatabaseSession, files: R2Bucket, id: string, assetId: string, published: boolean, request: Request, url: URL) {
  const asset = await db.prepare(`${rows}, selected AS (
    SELECT r.id, r.cover_asset_id FROM managed m JOIN equipment_revisions r
      ON r.id = CASE WHEN ?3 THEN m.publicationId ELSE m.revisionId END WHERE m.id = ?1
  ), linked AS (
    SELECT cover_asset_id AS id FROM selected UNION
    SELECT uploaded_asset_id FROM content_items WHERE revision_id IN (SELECT id FROM selected) UNION
    SELECT generated_asset_id FROM content_items WHERE revision_id IN (SELECT id FROM selected) UNION
    SELECT asset_id FROM content_images WHERE content_id IN (
      SELECT id FROM content_items WHERE revision_id IN (SELECT id FROM selected)
    )
  ) SELECT object_key, media_type, size_bytes, original_name FROM assets a
    WHERE (a.id IN (SELECT id FROM linked) OR (?3 = 0 AND EXISTS (
      SELECT 1 FROM equipment_assets ea WHERE ea.asset_id = a.id AND ea.equipment_id = ?1
        AND ea.verified_at IS NOT NULL AND ea.cleanup_candidate_at IS NULL AND EXISTS (SELECT 1 FROM selected)
    ))) AND a.id = ?2 AND a.access_state IN ('private', 'approved')`).bind(id, assetId, Number(published))
    .first<StoredFile>()
  return asset ? serveFile(files, asset, request, url) : missing()
}
