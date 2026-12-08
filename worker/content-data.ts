import type { FootnoteLink } from '../shared/reference'
import { contentLabels, youtubeSource, type EditableContent, type EditableDocument } from '../shared/content-document'
import { identifier, inspectDocument } from './content-document'

const itemColumns = `id, coalesce(editor_key, id) AS key, section, title, source, description,
  production_mode AS mode, document_json AS document, document_schema_version AS schemaVersion,
  uploaded_asset_id AS fileId, (SELECT json_group_array(json_object('anchor',anchor_id,'referenceId',reference_id))
    FROM footnotes WHERE content_id = content_items.id) AS notes`

type StoredDocument = Omit<EditableDocument, 'document'> & { id: string; document: string | null; notes: string }

export async function loadContent(db: D1DatabaseSession, revisionId: string, coverId: string | null) {
  const [specs, documents, videos] = await db.batch([
    db.prepare('SELECT label, value FROM specification_rows WHERE revision_id = ? ORDER BY position').bind(revisionId),
    db.prepare(`SELECT ${itemColumns} FROM content_items WHERE revision_id = ?
      AND section <> 'combined' ORDER BY section, position`).bind(revisionId),
    db.prepare('SELECT title, source, description, url FROM video_links WHERE revision_id = ? ORDER BY position').bind(revisionId),
  ])
  return {
    coverId, specs: specs.results as EditableContent['specs'],
    documents: (documents.results as StoredDocument[]).map((row) => ({
      key: row.key, section: row.section, title: row.title, source: row.source, description: row.description,
      mode: row.mode, document: row.document === null ? null : JSON.parse(row.document),
      schemaVersion: row.schemaVersion, fileId: row.fileId, footnotes: JSON.parse(row.notes),
    })),
    videos: videos.results as EditableContent['videos'],
  }
}

const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max
const optional = (value: unknown, max: number) => value === null || text(value, max)
function metadata(value: EditableDocument | EditableContent['videos'][number]) {
  return value && text(value.title, 200) && Boolean(value.title.trim())
    && optional(value.source, 500) && optional(value.description, 3000)
}

export async function validateContent(db: D1DatabaseSession, id: string, revisionId: string, value: unknown) {
  const input = value as EditableContent
  if (!input || !Array.isArray(input.specs) || input.specs.length > 100
    || !Array.isArray(input.documents) || input.documents.length > 40
    || !Array.isArray(input.videos) || input.videos.length > 50
    || !(input.coverId === null || identifier(input.coverId))) return null
  if (!input.specs.every((row) => row && text(row.label, 200) && row.label.trim() && text(row.value, 1000))
    || !input.videos.every((row) => metadata(row) && text(row.url, 2048))) return null
  const previous = await db.batch([
    db.prepare(`SELECT ${itemColumns} FROM content_items WHERE revision_id = ? AND section <> 'combined'`).bind(revisionId),
    db.prepare(`SELECT coalesce(c.editor_key, c.id) AS key, f.anchor_id AS anchor, f.reference_id AS referenceId
      FROM footnotes f JOIN content_items c ON c.id = f.content_id WHERE c.revision_id = ?`).bind(revisionId),
    db.prepare(`SELECT a.id, a.kind FROM assets a WHERE a.access_state IN ('private','approved') AND (
      EXISTS (SELECT 1 FROM equipment_assets ea WHERE ea.asset_id = a.id AND ea.equipment_id = ?
        AND ea.verified_at IS NOT NULL AND ea.cleanup_candidate_at IS NULL)
      OR (NOT EXISTS (SELECT 1 FROM equipment_assets ea WHERE ea.asset_id = a.id) AND a.id IN (
        SELECT cover_asset_id FROM equipment_revisions WHERE id = ?2 UNION
        SELECT uploaded_asset_id FROM content_items WHERE revision_id = ?2 UNION
        SELECT i.asset_id FROM content_images i JOIN content_items c ON c.id = i.content_id WHERE c.revision_id = ?2
      ))
    )`).bind(id, revisionId),
  ])
  const invalidVideos = input.videos.filter(({ url }) => !youtubeSource(url))
  if (invalidVideos.length) {
    const stored = await db.prepare('SELECT title, source, description, url FROM video_links WHERE revision_id = ?').bind(revisionId)
      .all<EditableContent['videos'][number]>()
    const oldVideos = [...stored.results]
    for (const video of invalidVideos) {
      const index = oldVideos.findIndex((old) => old.title === video.title && old.url === video.url
        && old.source === video.source && old.description === video.description)
      if (index < 0) return null
      oldVideos.splice(index, 1)
    }
  }
  const old = new Map((previous[0].results as StoredDocument[]).map((row) => [row.key, row]))
  const footnotes = previous[1].results as (FootnoteLink & { key: string })[]
  const assets = new Map((previous[2].results as { id: string; kind: string }[]).map((row) => [row.id, row.kind]))
  if (input.coverId !== null && assets.get(input.coverId) !== 'cover') return null
  const positions = { usage: 0, maintenance: 0, precautions: 0, related: 0 }
  const keys = new Set<string>()
  const documents = []
  const referenceIds = new Set<string>()
  for (const item of input.documents) {
    if (!metadata(item) || !identifier(item.key) || keys.has(item.key) || !Object.hasOwn(contentLabels, item.section)) return null
    keys.add(item.key)
    const before = old.get(item.key)
    const notes = footnotes.filter(({ key }) => key === item.key)
    const document = item.document === null ? null : JSON.stringify(item.document)
    const previousDocument = before?.document == null ? before?.document : JSON.stringify(JSON.parse(before.document))
    const sameDocument = document === previousDocument && item.schemaVersion === before?.schemaVersion
    let images: string[] = []
    const links = item.footnotes === undefined ? notes.map(({ anchor, referenceId }) => ({ anchor, referenceId })) : item.footnotes
    if (!Array.isArray(links) || links.length > 200 || links.some((link) => !link || !identifier(link.anchor) || !identifier(link.referenceId))
      || new Set(links.map(({ anchor }) => anchor)).size !== links.length) return null
    const preserveNotes = item.footnotes === undefined || (links.length === notes.length && links.every((link) =>
      notes.some((note) => note.anchor === link.anchor && note.referenceId === link.referenceId)))
    if (item.mode === 'web') {
      if (item.fileId !== null) return null
      if (!sameDocument || !preserveNotes) {
        const inspection = inspectDocument(item.document)
        if (item.schemaVersion !== 1 || !inspection || links.length !== inspection.anchors.size
          || links.some(({ anchor }) => !inspection.anchors.has(anchor))) return null
        images = [...inspection.imageIds]
        if (images.some((asset) => assets.get(asset) !== 'inline_image')) return null
      }
    } else if (item.mode !== 'upload' || document !== null || item.schemaVersion !== null
      || !identifier(item.fileId) || assets.get(item.fileId) !== 'uploaded_pdf' || links.length || (!input.footnoteEdits && notes.length)) return null
    if (!preserveNotes) links.forEach(({ referenceId }) => referenceIds.add(referenceId))
    documents.push({
      key: item.key, section: item.section, position: positions[item.section]++, title: item.title,
      source: item.source, description: item.description, mode: item.mode, document: sameDocument ? before?.document : document,
      schemaVersion: item.schemaVersion, fileId: item.fileId, images, links, preserveNotes,
      preserveImages: sameDocument && before?.mode === item.mode,
    })
  }
  if (footnotes.some(({ key }) => !keys.has(key) && input.footnoteEdits !== true)) return null
  if (referenceIds.size) {
    const found = await db.prepare(`SELECT count(*) AS count FROM reference_documents WHERE deleted_at IS NULL
      AND id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...referenceIds])).first<number>('count')
    if (found !== referenceIds.size) return null
  }
  return {
    coverId: input.coverId,
    specs: input.specs.map(({ label, value }) => ({ label, value })),
    videos: input.videos.map(({ title, source, description, url }) => ({ title, source, description, url: youtubeSource(url) ?? url })),
    documents,
  }
}

export function writeContent(db: D1DatabaseSession, target: string, input: NonNullable<Awaited<ReturnType<typeof validateContent>>>,
  condition: string, guard: unknown[]) {
  const guarded = (sql: string, ...args: unknown[]) => db.prepare(sql.replaceAll('@guard', `EXISTS (SELECT 1 FROM equipment_revisions WHERE ${condition})`))
    .bind(...args, ...guard)
  const docs = JSON.stringify(input.documents)
  return [
    guarded('DELETE FROM specification_rows WHERE revision_id = ? AND @guard', target),
    guarded(`INSERT INTO specification_rows SELECT ?, key, value ->> '$.label', value ->> '$.value'
      FROM json_each(?) WHERE @guard`, target, JSON.stringify(input.specs)),
    guarded('DELETE FROM video_links WHERE revision_id = ? AND @guard', target),
    guarded(`INSERT INTO video_links SELECT ?, key, value ->> '$.title', value ->> '$.source',
      value ->> '$.description', value ->> '$.url' FROM json_each(?) WHERE @guard`, target, JSON.stringify(input.videos)),
    guarded(`DELETE FROM content_items WHERE revision_id = ? AND section <> 'combined'
      AND coalesce(editor_key,id) NOT IN (SELECT value ->> '$.key' FROM json_each(?)) AND @guard`, target, docs),
    guarded(`UPDATE content_items SET position = position + 1000000, editor_key = coalesce(editor_key,id)
      WHERE revision_id = ? AND section <> 'combined' AND @guard`, target),
    guarded(`INSERT INTO content_items(id, revision_id, editor_key, section, position, title, source, description,
        production_mode, document_json, document_schema_version, uploaded_asset_id)
      SELECT lower(hex(randomblob(16))), ?, value ->> '$.key', value ->> '$.section', value ->> '$.position',
        value ->> '$.title', value ->> '$.source', value ->> '$.description', value ->> '$.mode',
        value ->> '$.document', value ->> '$.schemaVersion', value ->> '$.fileId'
      FROM json_each(?) WHERE @guard
      ON CONFLICT(revision_id, editor_key) WHERE editor_key IS NOT NULL DO UPDATE SET
        section=excluded.section, position=excluded.position, title=excluded.title, source=excluded.source,
        description=excluded.description, production_mode=excluded.production_mode, document_json=excluded.document_json,
        document_schema_version=excluded.document_schema_version, uploaded_asset_id=excluded.uploaded_asset_id,
        generated_asset_id=CASE WHEN content_items.section IS excluded.section
          AND content_items.title IS excluded.title AND content_items.source IS excluded.source
          AND content_items.description IS excluded.description AND content_items.production_mode IS excluded.production_mode
          AND content_items.document_json IS excluded.document_json
          AND content_items.document_schema_version IS excluded.document_schema_version
          AND content_items.uploaded_asset_id IS excluded.uploaded_asset_id
          THEN content_items.generated_asset_id ELSE NULL END`, target, docs),
    guarded(`DELETE FROM footnotes WHERE content_id IN (
      SELECT c.id FROM content_items c JOIN json_each(?) j ON c.editor_key = j.value ->> '$.key'
      WHERE c.revision_id = ? AND NOT (j.value ->> '$.preserveNotes')
    ) AND @guard`, docs, target),
    guarded(`INSERT INTO footnotes(content_id,anchor_id,reference_id)
      SELECT c.id, n.value ->> '$.anchor', n.value ->> '$.referenceId'
      FROM content_items c JOIN json_each(?) j ON c.editor_key = j.value ->> '$.key'
      JOIN json_each(j.value, '$.links') n WHERE c.revision_id = ? AND NOT (j.value ->> '$.preserveNotes') AND @guard`, docs, target),
    guarded(`DELETE FROM content_images WHERE content_id IN (
      SELECT c.id FROM content_items c JOIN json_each(?) j ON c.editor_key = j.value ->> '$.key'
      WHERE c.revision_id = ? AND NOT (j.value ->> '$.preserveImages')
    ) AND @guard`, docs, target),
    guarded(`INSERT OR IGNORE INTO content_images(content_id, asset_id)
      SELECT c.id, i.value FROM content_items c JOIN json_each(?) j ON c.editor_key = j.value ->> '$.key'
      JOIN json_each(j.value, '$.images') i WHERE c.revision_id = ? AND @guard`, docs, target),
  ]
}
