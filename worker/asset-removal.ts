import { problem, readJson } from './admin-data'
import { serveFile, type StoredFile } from './file-response'
import { json } from './public-equipment'

const confirmation = '백업 후 삭제'
const removable = `NOT EXISTS (SELECT 1 FROM asset_references r WHERE r.asset_id=a.id)
  AND NOT EXISTS (SELECT 1 FROM measurement_internal_asset_references r WHERE r.asset_id=a.id)
  AND a.created_at <= datetime('now','-10 minutes')`
const columns = 'a.id,a.original_name AS name,a.size_bytes AS size,a.kind'
const scope = `CASE WHEN a.access_state='pending' OR a.kind='generated_pdf'
  OR EXISTS (SELECT 1 FROM equipment_assets e WHERE e.asset_id=a.id AND e.cleanup_candidate_at IS NOT NULL)
  OR EXISTS (SELECT 1 FROM reference_asset_checks r WHERE r.asset_id=a.id AND r.cleanup_candidate_at IS NOT NULL)
  THEN 'cleanup' ELSE 'unused' END`

interface Candidate { id: string; name: string; kind: string; size: number; key: string; hash: string; mime: string; state: string }
interface Removal { object_key: string; backup_key: string | null; removed_at: string | null; sha256: string; size_bytes: number }

async function finish(db: D1DatabaseSession, bucket: R2Bucket, id: string, removal: Removal) {
  if (removal.removed_at) return json({ok:true})
  try {
    if (removal.backup_key) {
      const copied = await bucket.head(removal.backup_key)
      if (copied?.size !== removal.size_bytes || copied.checksums.toJSON().sha256 !== removal.sha256) throw new Error()
    }
    await bucket.delete(removal.object_key)
    await db.prepare('UPDATE asset_removals SET removed_at=CURRENT_TIMESTAMP WHERE asset_id=? AND removed_at IS NULL').bind(id).run()
    return json({ok:true})
  } catch {
    return problem(503,'백업과 삭제 기록을 보존했습니다. 미완료 목록에서 다시 시도하세요.')
  }
}

export async function assetRemoval(db: D1DatabaseSession, bucket: R2Bucket, request: Request, url: URL, path: string, editor: string) {
  if (path === '/api/admin/file-cleanup' && request.method === 'GET') {
    const filter = url.searchParams.get('scope') === 'unused' ? 'unused' : 'cleanup'
    const offset = Math.max(0, Math.min(1_000_000, Math.trunc(Number(url.searchParams.get('offset')) || 0)))
    const [candidates, removals] = await db.batch([
      db.prepare(`SELECT ${columns} FROM assets a WHERE ${scope}=? AND ${removable}
        ORDER BY a.created_at,a.id LIMIT 51 OFFSET ?`).bind(filter,offset),
      db.prepare(`SELECT asset_id AS id,name,size_bytes AS size,removed_at AS removedAt,backup_key IS NOT NULL AS backedUp
        FROM asset_removals ORDER BY removed_at IS NULL DESC,requested_at DESC,asset_id LIMIT 100`),
    ])
    return json({items:candidates.results.slice(0,50),more:candidates.results.length>50,removals:removals.results})
  }
  const route = /^\/api\/admin\/file-cleanup\/([\w:-]{1,180})(\/backup)?$/.exec(path)
  if (!route) return problem(404,'정리 대상을 찾을 수 없습니다.')
  const [,id,download] = route
  if (download && ['GET','HEAD'].includes(request.method)) {
    const row = await db.prepare(`SELECT backup_key AS object_key,media_type,size_bytes,name AS original_name
      FROM asset_removals WHERE asset_id=? AND backup_key IS NOT NULL`).bind(id).first<StoredFile>()
    return row ? serveFile(bucket,row,request,url) : problem(404,'파일 백업을 찾을 수 없습니다.')
  }
  if (download || request.method !== 'POST') return problem(405,'지원하지 않는 요청 방식입니다.')
  const input = await readJson(request,500)
  if (input?.confirmation !== confirmation) return problem(400,'삭제 확인 문구를 입력하세요.')

  const getRemoval = () => db.prepare('SELECT * FROM asset_removals WHERE asset_id=?').bind(id).first<Removal>()
  const previous = await getRemoval()
  if (previous) return finish(db,bucket,id,previous)
  const asset = await db.prepare(`SELECT ${columns},a.object_key AS key,a.sha256 AS hash,a.media_type AS mime,a.access_state AS state
    FROM assets a WHERE a.id=? AND ${removable}`).bind(id).first<Candidate>()
  if (!asset) return problem(409,'파일이 연결되어 있거나 아직 정리할 수 없습니다. 목록을 새로 고쳐 주세요.')

  let backup: string | null = null
  try {
    const object = await bucket.get(asset.key)
    if (object) {
      // R2 verifies the read stream against the registered checksum while writing its backup.
      if (object.size !== asset.size) {
        await object.body.cancel()
        return problem(409,'원본 크기가 기록과 다릅니다. 원본을 보존했습니다.')
      }
      backup = `cleanup-backups/${asset.id}/${crypto.randomUUID()}`
      const copied = await bucket.put(backup,object.body,{sha256:asset.hash,httpMetadata:object.httpMetadata})
      if (copied.size !== asset.size || copied.checksums.toJSON().sha256 !== asset.hash) throw new Error()
    } else if (asset.state !== 'pending') {
      const concurrent = await getRemoval()
      if (concurrent) return finish(db,bucket,id,concurrent)
      return problem(409,'원본이 없어 백업을 확인할 수 없습니다. 파일 기록을 보존했습니다.')
    }
  } catch { return problem(503,'백업을 완료하지 못했습니다. 원본을 보존했습니다.') }

  // Bind deletion to the same checked metadata. FK references and the JSON image guard serialize linking with cleanup.
  const staged = await db.batch([
    db.prepare(`INSERT INTO asset_removals(asset_id,object_key,backup_key,name,media_type,size_bytes,sha256,requested_by)
      SELECT a.id,a.object_key,?,a.original_name,a.media_type,a.size_bytes,a.sha256,?
      FROM assets a WHERE a.id=? AND a.object_key=? AND a.sha256=? AND a.access_state=? AND ${removable}
      ON CONFLICT(asset_id) DO NOTHING RETURNING asset_id`).bind(backup,editor,id,asset.key,asset.hash,asset.state),
    ...['pdf_generated_files','equipment_assets','reference_asset_checks','insight_assets','measurement_model_assets'].map(table =>
      db.prepare(`DELETE FROM ${table} WHERE asset_id=? AND EXISTS (SELECT 1 FROM asset_removals WHERE asset_id=?)
        AND EXISTS (SELECT 1 FROM assets a WHERE a.id=? AND ${removable})`).bind(id,id,id)),
    db.prepare(`DELETE FROM assets AS a WHERE a.id=? AND ${removable}
      AND EXISTS (SELECT 1 FROM asset_removals WHERE asset_id=?)`).bind(id,id),
  ])
  const removal = await getRemoval()
  if (backup && removal?.backup_key !== backup) await bucket.delete(backup).catch(() => {})
  if (!removal || (!staged[0].meta.changes && !removal.removed_at
    && await db.prepare('SELECT 1 FROM assets WHERE id=?').bind(id).first())) {
    return problem(409,'삭제 전에 파일의 연결 상태가 변경됐습니다. 원본을 보존했습니다.')
  }
  return finish(db,bucket,id,removal)
}
