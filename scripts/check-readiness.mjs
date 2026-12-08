import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { URL } from 'node:url'
import { getPlatformProxy } from 'wrangler'
import { capture, restoreIsolated, verifyArchive } from './backup-full.mjs'
import { buildCandidate, prepareRelease, withConfig, wrangler } from './release.mjs'
import { seedPublicEquipment } from './fixtures/public-equipment.mjs'

const base = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
const staging = {
  mode: 'staging', accountId: '1'.repeat(32), databaseId: '11111111-1111-4111-a111-111111111111',
  publicOrigin: 'https://rescue-wiki-staging.isolated-fixture.workers.dev',
  adminOrigin: 'https://rescue-wiki-staging.isolated-fixture.workers.dev',
  accessTeam: 'isolated-fixture.cloudflareaccess.com', accessAudience: '2'.repeat(64), turnstileSiteKey: 'isolated-fixture-site-key',
}
const production = {
  ...staging, mode: 'production', databaseId: '22222222-2222-4222-a222-222222222222',
  publicOrigin: 'https://rescue-wiki-production.isolated-fixture.workers.dev',
  adminOrigin: 'https://rescue-wiki-production.isolated-fixture.workers.dev',
  accessAudience: '3'.repeat(64), turnstileSiteKey: 'another-isolated-fixture-key',
}

test('배포 환경 혼용을 차단하고 검증·운영 번들을 원격 변경 없이 점검한다', { timeout: 120_000 }, async () => {
  assert.throws(() => prepareRelease(base, 'local', {}), /지정/)
  assert.throws(() => prepareRelease(base, 'staging', { staging: production }), /mode/)
  assert.throws(() => prepareRelease(base, 'staging', { staging: { ...staging, databaseId: base.d1_databases[0].database_id } }), /D1 ID/)
  assert.throws(() => prepareRelease(base, 'staging', { staging, production: { ...production, databaseId: staging.databaseId } }), /분리/)
  assert.throws(() => prepareRelease(base, 'staging', { staging, production: { ...production, turnstileSiteKey: staging.turnstileSiteKey } }), /분리/)
  assert.throws(() => prepareRelease(base, 'production', { production: { ...production, publicOrigin: staging.publicOrigin } }), /Worker 이름/)
  assert.throws(() => prepareRelease(base, 'staging', { staging: { ...staging, adminOrigin: 'https://different-host.com' } }), /동일/)
  for (const mode of ['staging', 'production']) {
    const config = prepareRelease(base, mode, { staging, production })
    await withConfig(config, (path, directory) => buildCandidate(config, path, directory, true))
  }
})

test('2,000행과 8 MiB를 넘는 D1·R2 백업의 중단·재개·격리 복원을 검증한다', { timeout: 120_000 }, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'rescue-full-test-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const configPath = join(temp, 'wrangler.json')
  const { env, assets, main, ...local } = base
  void env
  void assets
  void main
  await writeFile(configPath, JSON.stringify({
    ...local, d1_databases: [{ ...local.d1_databases[0], migrations_dir: resolve('migrations') }],
  }))
  await wrangler(configPath, ['d1', 'migrations', 'apply', 'DB', '--local'])
  const persist = { path: join(temp, '.wrangler/state/v3') }
  const source = await getPlatformProxy({ configPath, persist, remoteBindings: false })
  const bytes = Buffer.alloc(9 * 1024 ** 2, 42)
  const digest = createHash('sha256').update(bytes).digest('hex')
  try {
    await seedPublicEquipment(source.env)
    await source.env.DB.prepare(`WITH RECURSIVE numbers(n) AS (
      VALUES(0) UNION ALL SELECT n+1 FROM numbers WHERE n<2000)
      INSERT INTO equipment_daily_views(equipment_id,view_date,view_count)
      SELECT 'test',date('2020-01-01', '+'||n||' days'),n FROM numbers`).run()
    await source.env.FILES.put('fixture/large.pdf', bytes, { sha256: digest, httpMetadata: { contentType: 'application/pdf' } })
    await source.env.DB.prepare(`INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256,access_state)
      VALUES ('large','uploaded_pdf','fixture/large.pdf','검증용.pdf','application/pdf',?,?,'private')`).bind(bytes.length, digest).run()
  } finally { await source.dispose() }

  const backup = join(temp, 'backup')
  const descriptor = { mode: 'local', databaseId: local.d1_databases[0].database_id }
  let exports = 0
  const attempts = []
  const exportSql = path => {
    exports++
    return wrangler(configPath, ['d1', 'export', 'DB', '--local', '--output', path])
  }
  let interrupt = true
  const getObject = (file, path) => {
    attempts.push(file.key)
    if (interrupt && attempts.length === 2) throw new Error('interrupted')
    return wrangler(configPath, ['r2', 'object', 'get', 'rescue-wiki-local/' + file.key, '--local', '--file', path])
  }
  await assert.rejects(capture(backup, descriptor, exportSql, getObject), /interrupted/)
  await assert.rejects(verifyArchive(backup), /완료/)
  interrupt = false
  const manifest = await capture(backup, descriptor, exportSql, getObject)
  assert.equal(exports, 1)
  assert.equal(attempts.filter(key => key === 'fixture/large.pdf').length, 1)
  assert.equal(manifest.tables.equipment_daily_views.count, 2001)
  assert.equal(manifest.files.find(file => file.key === 'fixture/large.pdf').sha256, digest)
  const recovery = join(temp, 'recovery')
  assert.equal((await restoreIsolated(backup, recovery)).tables.equipment.count, 4)
  await assert.rejects(restoreIsolated(backup, recovery), { code: 'EEXIST' })
  await rename(join(backup, 'snapshot.sql'), join(backup, 'missing.sql'))
  await assert.rejects(verifyArchive(backup), /체크섬/)
})
