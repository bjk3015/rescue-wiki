import { backupLimit, backupSchema, backupTables, backupVersion, type BackupManifest, type BackupRow } from '../shared/backup-format'
import { problem } from './admin-data'
import { json } from './public-equipment'
import { sha256 } from './references'
import { base64 } from './print-layout'

export async function adminBackup(db:D1DatabaseSession,bucket:R2Bucket,request:Request,path:string) {
  if (path === '/api/admin/backup' && request.method === 'GET') {
    return json((await db.prepare('SELECT id,size_bytes AS size,created_at AS createdAt,sha256 FROM backup_runs ORDER BY created_at DESC LIMIT 20').all()).results)
  }
  if (path === '/api/admin/backup' && request.method === 'POST') {
    // D1 batch reads one consistent snapshot. All referenced R2 object keys are immutable.
    const snapshot = await db.batch(backupTables.map(table => db.prepare(`SELECT * FROM ${table} LIMIT 2001`)))
    if (snapshot.some(result => result.results.length > 2000)) return problem(413,'현재 백업의 테이블당 2,000행 한도를 초과했습니다.')
    const tables = Object.fromEntries(backupTables.map((table,index) => [table,snapshot[index].results as BackupRow[]]))
    const manifest: BackupManifest = {version:backupVersion,schema:backupSchema,createdAt:new Date().toISOString(),tables,files:[]}
    let remaining = backupLimit - new TextEncoder().encode(JSON.stringify(manifest)).byteLength
    const stored: BackupRow[] = [...tables.assets.filter(asset=>asset.access_state !== 'pending'),
      ...tables.asset_removals.filter(row=>row.backup_key).map(row=>({...row,object_key:row.backup_key}))]
    for (const asset of stored) {
      const key = String(asset.object_key)
      const size = Number(asset.size_bytes)
      remaining -= Math.ceil(size / 3) * 4 + new TextEncoder().encode(key).length + 180
      if (remaining < 0) return problem(413,'현재 백업의 8 MiB 한도를 초과했습니다.')
      const object = await bucket.get(key)
      if (!object || object.size !== size) { await object?.body.cancel(); return problem(409,'백업 대상 파일이 없거나 크기가 다릅니다.') }
      const bytes = new Uint8Array(await object.arrayBuffer())
      const checksum = await sha256(bytes)
      if (checksum !== asset.sha256) return problem(409,'백업 대상 파일의 체크섬이 다릅니다.')
      manifest.files.push({key,size,sha256:checksum,data:base64(bytes)})
    }
    const data = new TextEncoder().encode(JSON.stringify(manifest))
    if (data.length > backupLimit) return problem(413,'현재 백업의 8 MiB 한도를 초과했습니다.')
    const id = crypto.randomUUID()
    const key = 'backups/' + id + '.json'
    const checksum = await sha256(new Uint8Array(data))
    const written = await bucket.put(key,data,{sha256:checksum})
    if (written.checksums.toJSON().sha256 !== checksum || written.size !== data.length) return problem(503,'백업의 저장 결과를 확인할 수 없습니다.')
    await db.prepare('INSERT INTO backup_runs(id,object_key,sha256,size_bytes) VALUES(?,?,?,?)').bind(id,key,checksum,data.length).run()
    return json({id},201)
  }
  const match = /^\/api\/admin\/backup\/([a-f0-9-]+)$/.exec(path)
  if (!match || request.method !== 'GET') return null
  const record = await db.prepare('SELECT object_key,sha256,size_bytes FROM backup_runs WHERE id=?').bind(match[1])
    .first<{object_key:string;sha256:string;size_bytes:number}>()
  const object = record && await bucket.get(record.object_key)
  if (!record || !object || object.size !== record.size_bytes || object.checksums.toJSON().sha256 !== record.sha256)
    return problem(404,'검증된 백업을 찾을 수 없습니다.')
  return new Response(object.body,{headers:{'Content-Type':'application/json','Content-Disposition':`attachment; filename="rescue-wiki-${match[1]}.json"`}})
}
