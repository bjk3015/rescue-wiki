import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import process from 'node:process'
import console from 'node:console'
import { backupLimit, backupSchema, backupTables, backupVersion } from '../shared/backup-format.ts'
import { startAdminHarness } from './fixtures/admin-harness.mjs'

const hash = data => createHash('sha256').update(data).digest('hex')
const invariant = (condition, message) => { if (!condition) throw new Error(message) }

export async function restoreBackup(file, apply = false) {
  invariant((await stat(file)).size <= backupLimit,'백업 크기 한도를 초과했습니다.')
  const archive = JSON.parse(await readFile(file,'utf8'))
  invariant(archive?.version === backupVersion && [5, 6, 7, 8, 9, 10, 11, 12, 13, backupSchema].includes(archive.schema) && Number.isFinite(Date.parse(archive.createdAt)), '백업 형식 또는 스키마 버전이 일치하지 않습니다.')
  const added = ['insight_revisions','insight_publications','asset_removals']
  const calibrationTables = ['measurement_projects','measurement_project_targets','measurement_calibration_events','measurement_certificates','measurement_event_certificates','measurement_project_files']
  const deviceTables = ['measurement_org_units','measurement_lookup_values','measurement_devices','measurement_schedules','measurement_device_events','measurement_audit_log']
  const sourceTables = backupTables.filter(table=>(archive.schema>=14 || table!=='equipment_revision_departments')
    && (archive.schema>=12 || table!=='measurement_import_receipts')
    && (archive.schema>=11 || !calibrationTables.includes(table))
    && (archive.schema>=10 || !deviceTables.includes(table))
    && (archive.schema>=9 || !table.startsWith('measurement_'))
    && (archive.schema>=7 || (!added.includes(table) && (archive.schema===6 || !table.startsWith('insight_')))))
  invariant(Object.keys(archive.tables).length === sourceTables.length && sourceTables.every(table => Array.isArray(archive.tables[table]) && archive.tables[table].length <= 2000), '백업 테이블 목록이 일치하지 않습니다.')
  if (archive.schema === 5) archive.tables.pdf_generation_jobs = archive.tables.pdf_generation_jobs.map(row => ({...row,layout_version:1}))
  if (archive.schema < 8) {
    archive.tables.assets = archive.tables.assets.map(row => ({...row,validation_version:null}))
    archive.tables.pdf_generation_jobs = archive.tables.pdf_generation_jobs.map(row => ({...row,input_hash:null,combined_asset_id:null,combined_pages:null}))
  }
  if (archive.schema === 6) archive.tables.insight_posts = archive.tables.insight_posts.map(row=>({...row,footnotes:'[]'}))
  if (archive.schema < 13) {
    archive.tables.measurement_devices = (archive.tables.measurement_devices ?? []).map(row=>({...row,calibration_public:0}))
    archive.tables.measurement_projects = (archive.tables.measurement_projects ?? []).map(row=>({...row,public_visible:0}))
  }
  if (archive.schema < 14) archive.tables.equipment_revisions = archive.tables.equipment_revisions.map(row=>({...row,departments_public:0}))
  invariant(Array.isArray(archive.files),'파일 목록이 누락되었습니다.')
  const assets = new Map([...archive.tables.assets.filter(asset=>asset.access_state !== 'pending').map(asset=>[asset.object_key,asset]),
    ...(archive.tables.asset_removals ?? []).filter(row=>row.backup_key).map(row=>[row.backup_key,row])])
  const files = new Map()
  for (const file of archive.files) {
    const data = Buffer.from(file.data,'base64')
    const asset = assets.get(file.key)
    invariant(asset && !files.has(file.key) && /^[\w./-]+$/.test(file.key) && !file.key.split('/').includes('..')
      && file.data === data.toString('base64') && file.size === data.length && file.size === asset.size_bytes
      && file.sha256 === asset.sha256 && file.sha256 === hash(data), '파일 목록, 크기 또는 체크섬이 일치하지 않습니다.')
    files.set(file.key,data)
  }
  invariant(files.size === assets.size,'백업에 필요한 파일이 누락되었습니다.')
  const totals = Object.fromEntries(sourceTables.map(table => [table,archive.tables[table].length]))
  const summary = { target:'격리된 임시 D1·R2', createdAt:archive.createdAt,tables:totals,files:files.size }
  if (!apply) return summary
  const {env,close} = await startAdminHarness()
  try {
    const db = env.DB
    const triggers = (await db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' ORDER BY name").all()).results
    const statements = [db.prepare('PRAGMA defer_foreign_keys=ON'),
      ...triggers.map(trigger => db.prepare(`DROP TRIGGER "${trigger.name.replaceAll('"','""')}"`)),
      db.prepare('DELETE FROM categories'), ...(archive.schema === 5 ? [] : [db.prepare('DELETE FROM insight_categories')]),
      ...(archive.schema >= 10 ? [db.prepare('DELETE FROM measurement_lookup_values'),db.prepare('DELETE FROM measurement_org_units')] : [])]
    for (const table of sourceTables) {
      const keys = (await db.prepare(`PRAGMA table_xinfo(${table})`).all()).results.filter(column => column.hidden === 0).map(column => column.name)
      for (const row of archive.tables[table]) {
        invariant(row && Object.keys(row).filter(key => keys.includes(key)).length === keys.length
          && keys.every(key => row[key] === null || ['string','number'].includes(typeof row[key])), '테이블 열 또는 자료형이 맞지 않습니다.')
      }
      for (let index=0;index<archive.tables[table].length;index+=20) {
        const rows = archive.tables[table].slice(index,index+20)
        statements.push(db.prepare(`INSERT INTO ${table} (${keys.map(key => '"' + key + '"').join(',')})
          SELECT ${keys.map(key => "json_extract(value,'$." + key + "')").join(',')} FROM json_each(?)`).bind(JSON.stringify(rows)))
      }
    }
    if (archive.schema === 6) {
      statements.push(db.prepare(`INSERT INTO insight_revisions
        SELECT id,version,category_id,title,document,plain_text,pinned,footnotes,coalesce(published_at,updated_at)
        FROM insight_posts WHERE state='published'`),
      db.prepare('INSERT INTO insight_publications SELECT post_id,version FROM insight_revisions'))
    }
    statements.push(...triggers.map(trigger => db.prepare(trigger.sql)))
    // This database has only the migration seed and is destroyed on both success and failure.
    await db.batch(statements)
    for (const [key,data] of files) {
      await env.FILES.put(key,data,{sha256:hash(data)})
      const restored = await env.FILES.get(key)
      invariant(restored && hash(Buffer.from(await restored.arrayBuffer())) === hash(data),'복원된 파일의 체크섬이 다릅니다.')
    }
    for (const table of sourceTables) {
      const restored = (await db.prepare(`SELECT * FROM ${table}`).all()).results
      const ordered = rows => rows.map(row => JSON.stringify(Object.entries(row).sort())).sort()
      invariant(JSON.stringify(ordered(restored)) === JSON.stringify(ordered(archive.tables[table])), '복원된 데이터가 다릅니다.')
    }
    if (archive.schema === 6) {
      const published = archive.tables.insight_posts.filter(post=>post.state==='published')
      const revisions = await db.prepare(`SELECT v.post_id,v.version,v.document FROM insight_revisions v
        JOIN insight_publications p ON p.post_id=v.post_id AND p.version=v.version`).all()
      invariant(revisions.results.length===published.length && published.every(post=>revisions.results.some(row=>
        row.post_id===post.id && row.version===post.version && row.document===post.document)),'구형 인사이트 공개본이 복원되지 않았습니다.')
    }
    invariant(!(await db.prepare('PRAGMA foreign_key_check').all()).results.length,'참조 무결성을 확인하세요.')
    return {...summary,verified:true}
  } finally { await close() }
}

if (process.argv[1]?.endsWith('/restore-backup.mjs')) {
  const [file,flag] = process.argv.slice(2)
  if (!file || (flag && flag !== '--confirm-isolated')) throw new Error('사용법: npm run backup:restore -- 파일 [--confirm-isolated]')
  console.log(JSON.stringify(await restoreBackup(file,flag === '--confirm-isolated'),null,2))
}
