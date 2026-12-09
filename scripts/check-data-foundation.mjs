import { Buffer } from 'node:buffer'
import { log } from 'node:console'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { URL } from 'node:url'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'

async function checkDataFoundation({ DB, FILES }) {
  const migrations = new URL('../migrations/', import.meta.url)
  const files = (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()
  async function migrate(name) {
    const sql = await readFile(new URL(name, migrations), 'utf8')
    await DB.batch(unstable_splitSqlQuery(sql).map((statement) => DB.prepare(statement)))
  }
  for (const name of files.filter((name) => name !== '0009_verified_assets.sql')) await migrate(name)

  const query = (sql, ...values) => DB.prepare(sql).bind(...values)
  const run = (sql, ...values) => query(sql, ...values).run()
  const scalar = (sql, ...values) => query(sql, ...values).first('value')

  const { results: categories } = await query('SELECT code, level FROM categories ORDER BY code').all()
  assert.deepEqual(categories, Array.from({ length: 8 }, (_, index) => ({
    code: String(index + 1).padStart(2, '0'),
    level: 1,
  })))
  assert.equal(await scalar('SELECT count(*) AS value FROM public_equipment'), 0)
  await assert.rejects(
    run("INSERT INTO categories (parent_id, level, code, name) VALUES (1, 3, '01', 'fixture')"),
    /FOREIGN KEY/,
  )

  const equipmentId = randomUUID()
  const referenceId = randomUUID()
  const assetCases = [
    ['cover', `equipment/${equipmentId}/cover`, 'png', 'image/png'],
    ['inline_image', `equipment/${equipmentId}/inline`, 'png', 'image/png'],
    ['uploaded_pdf', `equipment/${equipmentId}/pdf/uploaded`, 'pdf', 'application/pdf'],
    ['generated_pdf', `equipment/${equipmentId}/pdf/generated`, 'pdf', 'application/pdf'],
    ['reference_pdf', `references/${referenceId}`, 'pdf', 'application/pdf'],
  ]
  const assetIds = new Map()
  for (const [kind, prefix, extension, mediaType] of assetCases) {
    const id = randomUUID()
    const name = `${id}.${extension}`
    const key = `${prefix}/${name}`
    // R2 바이트 왕복을 검증하는 데이터다. 이미지·PDF 파싱은 별도 기능에서 검증한다.
    const payload = Buffer.from(`storage test: ${kind}`)
    const checksum = createHash('sha256').update(payload).digest('hex')

    assert.ok(await FILES.put(key, payload, { httpMetadata: { contentType: mediaType } }))
    await run(
      'INSERT INTO assets (id, kind, object_key, original_name, media_type, size_bytes, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, kind, key, name, mediaType, payload.length, checksum,
    )
    const asset = await query('SELECT * FROM assets WHERE id = ?', id).first()
    const object = await FILES.get(asset.object_key)
    assert.ok(object)
    assert.equal(object.size, asset.size_bytes)
    assert.equal(object.httpMetadata.contentType, asset.media_type)
    const storedBytes = Buffer.from(await object.arrayBuffer())
    assert.deepEqual(storedBytes, payload)
    assert.equal(createHash('sha256').update(storedBytes).digest('hex'), asset.sha256)
    assert.equal(await scalar('SELECT id AS value FROM public_asset_ids WHERE id = ?', id), null)
    await FILES.delete(key)
    assert.equal(await FILES.get(key), null)
    await run('DELETE FROM assets WHERE id = ?', id)
    assert.equal(await scalar('SELECT id AS value FROM assets WHERE id = ?', id), null)

    assert.ok(await FILES.put(key, payload, { httpMetadata: { contentType: mediaType } }))
    await run(
      "INSERT INTO assets (id, kind, object_key, original_name, media_type, size_bytes, sha256, access_state) VALUES (?, ?, ?, ?, ?, ?, ?, 'approved')",
      id, kind, key, name, mediaType, payload.length, checksum,
    )
    assetIds.set(kind, id)
  }

  await run("INSERT INTO equipment (id, public_slug) VALUES (?, 'fixture'), ('other', 'other')", equipmentId)
  const priorAssets = [
    ['cover', 'private', '2026-12-01', null, 'approved'],
    ['inline_image', 'private', '2026-12-01', '2026-12-01', 'private'],
    ['uploaded_pdf', 'private', null, null, 'private'],
    ['generated_pdf', 'revoked', '2026-12-01', null, 'revoked'],
  ]
  for (const [kind, state, verifiedAt, cleanupAt] of priorAssets) {
    const id = assetIds.get(kind)
    await run('UPDATE assets SET access_state=? WHERE id=?', state, id)
    await run('INSERT INTO equipment_assets VALUES (?,?,?,?)', id, equipmentId, verifiedAt, cleanupAt)
  }
  const referenceAsset = assetIds.get('reference_pdf')
  await run("UPDATE assets SET access_state='private' WHERE id=?", referenceAsset)
  await run("INSERT INTO reference_asset_checks VALUES (?,?,'2026-12-01',NULL)", referenceAsset, referenceId)
  await migrate('0009_verified_assets.sql')
  for (const [kind, , , , expected] of priorAssets) {
    const id = assetIds.get(kind)
    assert.equal(await scalar('SELECT access_state AS value FROM assets WHERE id=?', id), expected)
    await run("UPDATE assets SET access_state='approved' WHERE id=?", id)
    await run('DELETE FROM equipment_assets WHERE asset_id=?', id)
  }
  assert.equal(await scalar('SELECT access_state AS value FROM assets WHERE id=?', referenceAsset), 'approved')
  assert.equal(await scalar('SELECT count(*) AS value FROM public_asset_ids'), 0)

  await assert.rejects(run("UPDATE equipment SET public_slug = 'changed' WHERE id = ?", equipmentId), /immutable/)
  await assert.rejects(
    run(
      "INSERT INTO equipment_revisions (id, equipment_id, revision_no, category_id, name, editor_id, cover_asset_id) VALUES ('bad', ?, 1, 1, 'Test', 'admin', ?)",
      equipmentId, assetIds.get('inline_image'),
    ),
    /FOREIGN KEY/,
  )
  await run(
    "INSERT INTO equipment_revisions (id, equipment_id, revision_no, category_id, name, editor_id, cover_asset_id) VALUES ('r1', ?, 1, 1, 'Original', 'admin', ?)",
    equipmentId, assetIds.get('cover'),
  )
  const pointer = 'INSERT INTO equipment_publications (equipment_id, revision_id) VALUES (?, ?)'
  await run(
    "INSERT INTO content_items (id, revision_id, section, title, production_mode, generated_asset_id) VALUES ('pdf', 'r1', 'combined', 'Test', 'web', ?)",
    assetIds.get('generated_pdf'),
  )
  await assert.rejects(run(pointer, 'other', 'r1'), /FOREIGN KEY/)
  assert.equal(await scalar('SELECT count(*) AS value FROM public_asset_ids'), 0)
  await run(pointer, equipmentId, 'r1')
  assert.equal(await scalar("SELECT name AS value FROM public_equipment WHERE public_slug = 'fixture'"), 'Original')
  const key = await scalar('SELECT object_key AS value FROM public_asset_ids WHERE id = ?', assetIds.get('generated_pdf'))
  assert.ok(await FILES.head(key))
  await assert.rejects(run('DELETE FROM assets WHERE id = ?', assetIds.get('generated_pdf')), /FOREIGN KEY/)

  await run(
    "INSERT INTO equipment_revisions (id, equipment_id, revision_no, category_id, name, editor_id) VALUES ('r2', ?, 2, 1, 'Updated', 'admin')",
    equipmentId,
  )
  await run("UPDATE assets SET access_state='private' WHERE id=?",assetIds.get('uploaded_pdf'))
  await run(`INSERT INTO content_items(id,revision_id,section,title,production_mode,uploaded_asset_id)
    VALUES ('private-pdf','r2','related','원본 PDF','upload',?)`,assetIds.get('uploaded_pdf'))
  await assert.rejects(
    run("UPDATE equipment_publications SET revision_id = 'r2' WHERE equipment_id = ?", equipmentId),
    /not ready to publish/,
  )
  assert.equal(await scalar('SELECT id AS value FROM public_equipment'), 'r1')
  assert.equal(await scalar("SELECT sealed_at AS value FROM equipment_revisions WHERE id = 'r2'"), null)
  await run("UPDATE assets SET access_state = 'revoked' WHERE id = ?", assetIds.get('generated_pdf'))
  assert.equal(await scalar('SELECT object_key AS value FROM public_asset_ids WHERE id = ?', assetIds.get('generated_pdf')), null)

  await run("UPDATE assets SET access_state='approved' WHERE id=?",assetIds.get('uploaded_pdf'))
  await run("UPDATE equipment_publications SET revision_id='r2' WHERE equipment_id=?",equipmentId)
  assert.equal(await scalar('SELECT id AS value FROM public_equipment'), 'r2')
  assert.equal(await scalar("SELECT count(*) AS value FROM content_items WHERE revision_id='r2' AND section='combined'"),0)
  assert.deepEqual((await query('PRAGMA foreign_key_check').all()).results, [])
}

const directory = await mkdtemp(join(tmpdir(), 'rescue-wiki-data-'))
let proxy
try {
  const configPath = join(directory, 'wrangler.json')
  await writeFile(configPath, JSON.stringify({
    name: 'rescue-wiki-data-check',
    compatibility_date: '2026-12-01',
    d1_databases: [{ binding: 'DB', database_name: 'data-check', database_id: randomUUID() }],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'data-check' }],
  }))
  proxy = await getPlatformProxy({ configPath, persist: false })
  await checkDataFoundation(proxy.env)
  log('로컬 R2 객체 등록·조회·삭제 5종 및 D1 게시·파일 접근·무결성 검사 통과')
} finally {
  try {
    await proxy?.dispose()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
