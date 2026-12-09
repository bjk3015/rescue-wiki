import { createHash } from 'node:crypto'
import { createReadStream, openAsBlob } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, URL } from 'node:url'
import { getPlatformProxy } from 'wrangler'
import console from 'node:console'
import process from 'node:process'
import { readRelease, requireValue, withConfig, wrangler } from './release.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const format = 1
const sqlName = 'snapshot.sql'
const manifestName = 'manifest.json'
const hash = value => createHash('sha256').update(value).digest('hex')
const quote = name => '"' + name.replaceAll('"', '""') + '"'

async function sha256(path) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path)) digest.update(chunk)
  return digest.digest('hex')
}

async function matches(path, file) {
  try { return (await stat(path)).size === file.size && await sha256(path) === file.sha256 }
  catch (error) { if (error.code === 'ENOENT') return false; throw error }
}

async function jsonIfPresent(path) {
  try { return JSON.parse(await readFile(path, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}

async function inspectSql(file) {
  // Only use trusted Wrangler exports. Load into SQLite with extensions disabled and no network bindings.
  const directory = await mkdtemp(join(tmpdir(), 'rescue-d1-snapshot-'))
  const db = new DatabaseSync(join(directory, 'snapshot.sqlite'), { enableForeignKeyConstraints: false })
  try {
    db.exec(await readFile(file, 'utf8'))
    requireValue(db.prepare('PRAGMA quick_check').get().quick_check === 'ok'
      && !db.prepare('PRAGMA foreign_key_check').get(), 'D1 스냅샷 무결성 검증에 실패했습니다.')
    const tables = {}
    for (const { name } of db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").iterate()) {
      const columns = db.prepare(`PRAGMA table_xinfo(${quote(name)})`).all().filter(column => column.hidden !== 1)
      const order = columns.map(column => quote(column.name)).join(',')
      const digest = createHash('sha256')
      let count = 0
      for (const row of db.prepare(`SELECT * FROM ${quote(name)} ORDER BY ${order}`).iterate()) {
        digest.update(JSON.stringify(row) + '\n')
        count++
      }
      tables[name] = { count, sha256: digest.digest('hex') }
    }
    const migrations = db.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map(row => row.name)
    requireValue(migrations.length && migrations.every(name => /^\d+_[\w-]+\.sql$/.test(name)), 'D1 마이그레이션 기록이 없습니다.')
    const cleanupFiles = tables.asset_removals
      ? 'UNION ALL SELECT backup_key,size_bytes,sha256,media_type FROM asset_removals WHERE backup_key IS NOT NULL' : ''
    const files = db.prepare(`SELECT object_key AS key, size_bytes AS size, sha256, media_type AS contentType FROM assets
      WHERE access_state <> 'pending'
      UNION ALL SELECT object_key,size_bytes,sha256,'application/json' FROM backup_runs ${cleanupFiles} ORDER BY key`).all()
    const keys = new Set()
    for (const file of files) {
      requireValue(/^[\w.-]+(?:\/[\w.-]+)*$/.test(file.key) && !file.key.split('/').some(segment => segment === '.' || segment === '..')
        && /^[a-f0-9]{64}$/.test(file.sha256) && Number.isSafeInteger(file.size) && file.size > 0
        && !keys.has(file.key), '백업 대상 파일의 메타데이터가 잘못되었습니다.')
      keys.add(file.key)
    }
    return { migrations, tables, files }
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
}

async function downloadFiles(directory, files, getFile) {
  for (const file of files) {
    const destination = join(directory, hash(file.key))
    if (await matches(destination, file)) continue
    const partial = destination + '.partial'
    try {
      await getFile(file, partial)
      requireValue(await matches(partial, file), `R2 파일의 크기 또는 SHA-256 불일치: ${file.key}`)
      await rename(partial, destination)
    } finally { await rm(partial, { force: true }) }
  }
}

function compare(actual, expected) {
  requireValue(JSON.stringify(actual) === JSON.stringify(expected), '스냅샷과 백업 목록 또는 복원 데이터가 다릅니다.')
}

export async function capture(directory, source, exportSql, getFile) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const lock = join(directory, '.capture-lock')
  await mkdir(lock, { mode: 0o700 })
  try {
    const pending = join(directory, 'checkpoint.json')
    const sql = join(directory, sqlName)
    const checkpoint = await jsonIfPresent(pending)
    let snapshot
    if (checkpoint) {
      compare(source, checkpoint.source)
      requireValue(await matches(sql, checkpoint.sql), '이전에 받은 SQL 스냅샷의 체크섬이 다릅니다.')
      snapshot = checkpoint
    } else {
      const partial = sql + '.partial'
      const snapshotStartedAt = new Date().toISOString()
      await exportSql(partial)
      const checksum = { size: (await stat(partial)).size, sha256: await sha256(partial) }
      await rename(partial, sql)
      snapshot = { format, source, snapshotStartedAt, sql: checksum }
      await writeFile(pending + '.partial', JSON.stringify(snapshot), { mode: 0o600 })
      await rename(pending + '.partial', pending)
    }
    const inventory = await inspectSql(sql)
    const objects = join(directory, 'objects')
    await mkdir(objects, { recursive: true, mode: 0o700 })
    await rm(join(directory, manifestName), { force: true })
    await downloadFiles(objects, inventory.files, getFile)
    const result = { ...snapshot, ...inventory, completedAt: new Date().toISOString() }
    const temporary = join(directory, manifestName + '.partial')
    await writeFile(temporary, JSON.stringify(result, null, 2), { mode: 0o600 })
    await rename(temporary, join(directory, manifestName))
    return result
  } finally { await rm(lock, { recursive: true, force: true }) }
}

export async function verifyArchive(directory) {
  const manifest = await jsonIfPresent(join(directory, manifestName))
  requireValue(manifest?.format === format && manifest.completedAt, '완료된 전체 백업을 지정하세요.')
  const sql = join(directory, sqlName)
  requireValue(await matches(sql, manifest.sql), 'SQL 스냅샷의 체크섬이 다릅니다.')
  const inventory = await inspectSql(sql)
  const { files, tables, migrations } = manifest
  compare(inventory, { migrations, tables, files })
  for (const file of inventory.files) {
    requireValue(await matches(join(directory, 'objects', hash(file.key)), file), `백업 파일의 크기 또는 SHA-256 불일치: ${file.key}`)
  }
  return manifest
}

export async function restoreIsolated(directory, recovery) {
  const manifest = await verifyArchive(directory)
  await mkdir(recovery, { mode: 0o700 }) // Must be a new directory, including any previous restore target.
  const config = {
    name: 'rescue-wiki-recovery-local',
    compatibility_date: '2026-12-01',
    d1_databases: [{ binding: 'DB', database_name: 'rescue-recovery', database_id: '00000000-0000-0000-0000-000000000010' }],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'rescue-recovery' }],
  }
  const path = join(recovery, 'wrangler.json')
  await writeFile(path, JSON.stringify(config), { mode: 0o600 })
  await wrangler(path, ['d1', 'execute', 'DB', '--local', '--file', join(directory, sqlName), '--yes'], true)
  const restoredSql = join(recovery, 'verified.sql')
  await wrangler(path, ['d1', 'export', 'DB', '--local', '--output', restoredSql])
  const restored = await inspectSql(restoredSql)
  compare(restored, { migrations: manifest.migrations, tables: manifest.tables, files: manifest.files })
  await rm(restoredSql)

  const storage = await getPlatformProxy({ configPath: path, persist: { path: join(recovery, '.wrangler/state/v3') }, remoteBindings: false })
  try {
    for (const file of manifest.files) {
      const blob = await openAsBlob(join(directory, 'objects', hash(file.key)))
      const object = await storage.env.FILES.put(file.key, blob, { sha256: file.sha256, httpMetadata: { contentType: file.contentType } })
      requireValue(object?.size === file.size && object.checksums.toJSON().sha256 === file.sha256,
        `격리 R2에 복원한 파일의 체크섬이 다릅니다: ${file.key}`)
    }
  } finally { await storage.dispose() }
  await writeFile(join(recovery, 'verified.json'), JSON.stringify({ verifiedAt: new Date().toISOString(), sql: manifest.sql }), { mode: 0o600 })
  return manifest
}

async function externalDirectory(path, createParent = false) {
  requireValue(path && isAbsolute(path), '백업 또는 복구 디렉터리는 절대 경로로 지정하세요.')
  let canonical
  try { canonical = await realpath(path) }
  catch (error) {
    if (!createParent || error.code !== 'ENOENT') throw error
    const parent = resolve(path, '..')
    canonical = resolve(await realpath(parent), relative(parent, path))
  }
  const location = relative(root, canonical)
  requireValue(location.startsWith('../'), '백업과 복구 디렉터리는 Git 저장소 밖에 두세요.')
  return canonical
}

async function backup(action, path, option, extra, ...rest) {
  requireValue(!rest.length && ['capture', 'verify', 'restore'].includes(action),
    '사용법: backup:full -- capture /백업폴더 환경 대상확인값 | verify /백업폴더 | restore /백업폴더 /새격리폴더')
  const directory = await externalDirectory(path, action === 'capture')
  let result
  if (action === 'capture') {
    const config = await readRelease(option)
    const { database_name: name, database_id: databaseId } = config.d1_databases[0]
    const bucket = config.r2_buckets[0].bucket_name
    requireValue(extra === `${option}:${config.name}:${databaseId}`, 'release plan 출력의 대상 확인값이 필요합니다.')
    const source = { mode: option, account: config.account_id, databaseId, bucket }
    result = await withConfig(config, file => capture(directory, source,
      output => wrangler(file, ['d1', 'export', name, '--remote', '--output', output]),
      (object, output) => wrangler(file, ['r2', 'object', 'get', bucket + '/' + object.key, '--remote', '--file', output])))
  } else if (action === 'restore') {
    requireValue(option && !extra, '새 로컬 복구 폴더를 지정하세요.')
    result = await restoreIsolated(directory, await externalDirectory(option, true))
  } else {
    requireValue(!option && !extra, 'verify 명령에는 백업 디렉터리만 지정하세요.')
    result = await verifyArchive(directory)
  }
  console.log(JSON.stringify({ action, completedAt: result.completedAt, migrations: result.migrations,
    tables: Object.fromEntries(Object.entries(result.tables).map(([name, table]) => [name, table.count])),
    files: result.files.length }, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  backup(...process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
}
