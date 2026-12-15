import { serveFile, type StoredFile } from './file-response'
import {
  type Category, type DocumentItem, type EquipmentDetail, type EquipmentSummary, youtubeUrl,
} from '../shared/public-equipment'

export interface PublicEnv {
  DB: D1Database
  FILES: R2Bucket
}

export const categoryPaths = `WITH RECURSIVE paths(id, parent_id, code, name, path, label, depth) AS (
  SELECT id, parent_id, code, name, code, name || '(' || code || ')', 1
  FROM categories WHERE parent_id IS NULL
  UNION ALL
  SELECT c.id, c.parent_id, c.code, c.name, p.path || '-' || c.code,
    p.label || ' > ' || c.name || '(' || c.code || ')', p.depth + 1
  FROM categories c JOIN paths p ON c.parent_id = p.id
)`

const summary = `SELECT e.public_slug AS slug, e.name, e.manufacturer, e.model,
  '03-' || p.path AS categoryCode, p.label AS categoryLabel, a.id AS coverId`
const publicRows = `FROM public_equipment e JOIN paths p ON e.category_id = p.id
  LEFT JOIN public_asset_ids a ON a.id = e.cover_asset_id`
const order = 'ORDER BY e.name COLLATE NOCASE, e.public_slug'

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
export const json = (data: unknown, status = 200) => Response.json(data, { status, headers })
const missing = () => json({ error: 'Not Found' }, 404)

const departmentCondition = `(?2 = '' OR (e.departments_public=1 AND EXISTS (
  SELECT 1 FROM equipment_revision_departments h WHERE h.revision_id=e.id AND h.department_id=?2)))`

async function search(db: D1DatabaseSession, q: string | null, department: string) {
  if (q === '') return json({ equipment: [] })
  const statement = q === null
    ? db.prepare(`${categoryPaths} ${summary} ${publicRows} WHERE ${departmentCondition} ${order}`).bind('',department)
    : db.prepare(`${categoryPaths} ${summary} ${publicRows}
      WHERE ${departmentCondition} AND (instr(lower(e.name), lower(?1)) > 0
        OR instr(lower(e.manufacturer), lower(?1)) > 0
        OR instr(lower(e.model), lower(?1)) > 0
        OR instr('03-' || p.path, ?1) > 0
        OR EXISTS (SELECT 1 FROM equipment_aliases aa
          WHERE aa.revision_id = e.id AND instr(lower(aa.alias), lower(?1)) > 0))
      ${order}`).bind(q,department)
  return json({ equipment: (await statement.all<EquipmentSummary>()).results })
}

async function category(db: D1DatabaseSession, path: string, department: string) {
  const [trail, children, equipment] = await db.batch([
    db.prepare(`${categoryPaths} SELECT code, name, path FROM paths
      WHERE path = ?1 OR instr(?1, path || '-') = 1 ORDER BY depth`).bind(path),
    db.prepare(`${categoryPaths} SELECT code, name, path FROM paths
      WHERE parent_id = (SELECT id FROM paths WHERE path = ?) ORDER BY code`).bind(path),
    db.prepare(`${categoryPaths} ${summary} ${publicRows}
      WHERE (p.path = ?1 OR instr(p.path, ?1 || '-') = 1) AND ${departmentCondition} ${order}`).bind(path,department),
  ])
  if ((trail.results.at(-1) as Category | undefined)?.path !== path) return missing()
  return json({ trail: trail.results, children: children.results, equipment: equipment.results })
}

async function detail(db: D1DatabaseSession, slug: string) {
  const [base, specs, items, videos, departments] = await db.batch([
    db.prepare(`${categoryPaths} ${summary}, p.path AS categoryPath,
      e.id AS revisionId, e.service_life_years AS serviceLife, e.updated_at AS updatedAt,
      coalesce((SELECT p.asset_id FROM current_equipment_pdfs p WHERE p.revision_id=e.id ORDER BY p.started_at DESC LIMIT 1),
        (SELECT a.id FROM content_items c JOIN public_asset_ids a ON a.id=c.generated_asset_id
          WHERE c.section='combined' AND c.revision_id=e.id)) AS combinedId,
      EXISTS(SELECT 1 FROM equipment_revisions prior WHERE prior.equipment_id=e.equipment_id AND prior.sealed_at IS NOT NULL AND (
        EXISTS (SELECT 1 FROM pdf_generation_jobs j WHERE j.revision_id=prior.id AND j.state='ready')
        OR EXISTS (SELECT 1 FROM content_items c WHERE c.revision_id=prior.id AND c.section='combined' AND c.generated_asset_id IS NOT NULL)
      )) AS hasPreviousPdf
      ${publicRows} WHERE e.public_slug = ?`).bind(slug),
    db.prepare(`SELECT s.label, s.value FROM specification_rows s
      JOIN public_equipment e ON e.id = s.revision_id
      WHERE e.public_slug = ? ORDER BY s.position`).bind(slug),
    db.prepare(`SELECT c.id, c.section, c.title, c.source, c.description, c.document_json AS document,
      a.id AS fileId, (SELECT json_group_array(i.asset_id) FROM content_images i
        JOIN public_asset_ids ia ON ia.id = i.asset_id WHERE i.content_id = c.id) AS images,
      (SELECT json_group_array(json_object('anchor',f.anchor_id,'referenceId',f.reference_id,'title',v.title,'version',v.id))
        FROM footnotes f JOIN public_reference_versions v ON v.reference_id=f.reference_id WHERE f.content_id=c.id) AS notes
      FROM content_items c JOIN public_equipment e ON e.id = c.revision_id
      LEFT JOIN public_asset_ids a ON a.id = coalesce(c.uploaded_asset_id, c.generated_asset_id)
      WHERE e.public_slug = ? AND c.section <> 'combined' ORDER BY c.position`).bind(slug),
    db.prepare(`SELECT v.title, v.source, v.description, v.url FROM video_links v
      JOIN public_equipment e ON e.id = v.revision_id
      WHERE e.public_slug = ? ORDER BY v.position`).bind(slug),
    db.prepare(`SELECT d.id,d.name FROM public_equipment e
      JOIN equipment_revision_departments h ON h.revision_id=e.id
      JOIN measurement_org_units d ON d.id=h.department_id
      WHERE e.public_slug=? AND e.departments_public=1 ORDER BY d.sort_order,d.name`).bind(slug),
  ])
  if (!base.results.length) return missing()
  return json({
    ...(base.results[0] as EquipmentSummary & Pick<EquipmentDetail, 'categoryPath' | 'serviceLife' | 'updatedAt' | 'combinedId'>),
    specs: specs.results,
    documents: (items.results as (Omit<DocumentItem, 'imageIds' | 'footnotes'> & { images: string; notes: string })[])
      .map(({ images, notes, ...item }) => ({ ...item, imageIds: JSON.parse(images), footnotes: JSON.parse(notes) })),
    videos: (videos.results as EquipmentDetail['videos']).flatMap((video) => {
      const url = youtubeUrl(video.url)
      return url ? [{ ...video, url }] : []
    }),
    departments: departments.results,
  })
}

async function publicDepartments(db:D1DatabaseSession) {
  return json({items:(await db.prepare(`SELECT d.id,d.name,s.name AS stationName
    FROM measurement_org_units d JOIN measurement_org_units s ON s.id=d.parent_id
    WHERE d.active=1 AND d.unit_type='department' AND (d.name='구조대' OR d.name LIKE '%안전센터')
    ORDER BY s.name,d.sort_order,d.name`).all()).results})
}

async function file(db: D1DatabaseSession, bucket: R2Bucket, id: string, request: Request, url: URL) {
  const asset = await db.prepare(`SELECT p.object_key, p.media_type, p.size_bytes, a.original_name
    FROM public_asset_ids p JOIN assets a ON a.id = p.id WHERE p.id = ?`).bind(id).first<StoredFile>()
  return asset ? serveFile(bucket, asset, request, url) : missing()
}

export function publicRequest(request: Request, url: URL, env: PublicEnv) {
  const [, , resource, key, ...rest] = url.pathname.split('/')
  if (rest.length || !url.pathname.startsWith('/api/')) return missing()
  if (!['equipment', 'categories', 'files', 'equipment-departments'].includes(resource)) return missing()
  const db = env.DB.withSession('first-primary')
  const department=url.searchParams.get('department')??''
  if (department.length>100 || (department && !/^[\w-]+$/.test(department))) return missing()
  if (resource === 'equipment-departments' && key===undefined) return publicDepartments(db)
  if (resource === 'equipment' && key === undefined) return search(db, url.searchParams.get('q')?.trim() ?? null,department)
  if (resource === 'equipment' && /^[a-z0-9-]+$/.test(key ?? '')) return detail(db, key)
  if (resource === 'categories' && /^\d+(?:-\d+){0,3}$/.test(key ?? '')) return category(db, key,department)
  if (resource === 'files' && key) {
    try {
      return file(db, env.FILES, decodeURIComponent(key), request, url)
    } catch {
      return missing()
    }
  }
  return missing()
}
