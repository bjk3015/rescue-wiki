import { Buffer } from 'node:buffer'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createTestHarness } from 'wrangler'

const issuer = 'https://test-only.cloudflareaccess.com'
const audience = 'rescue-wiki-local-tests'

export async function startAdminHarness({ printUrl, operations, production, uploadLimit } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'ephemeral' }
  const temp = await mkdtemp(join(tmpdir(), 'rescue-admin-'))
  const configPath = join(temp, 'wrangler.json')
  await writeFile(configPath, JSON.stringify({
    name: 'rescue-wiki-isolated-test',
    main: resolve('scripts/fixtures/admin-worker.ts'),
    compatibility_date: '2026-12-01',
    compatibility_flags: ['nodejs_compat'],
    assets: {
      binding: 'ASSETS', directory: resolve('dist/client'), not_found_handling: 'single-page-application',
      run_worker_first: ['/api', '/api/*', '/admin', '/admin/*', '/cdn-cgi/access/logout'],
    },
    d1_databases: [{
      binding: 'DB', database_name: 'admin-test', database_id: '00000000-0000-0000-0000-000000000001',
      migrations_dir: resolve('migrations'),
    }],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'admin-test' }],
    vars: { TEST_ACCESS_KEY: JSON.stringify(key), ...(uploadLimit ? {UPLOAD_STORAGE_LIMIT_BYTES:String(uploadLimit)} : {}), ...(printUrl ? { TEST_PRINT_URL: printUrl } : {}), ...(operations ? { TEST_OPERATIONS: randomUUID() } : {}), ...(production ? {TEST_PRODUCTION_MODE:'true'} : {}) },
  }))
  const harness = createTestHarness({ workers: [{ configPath }] })
  const close = async () => {
    try { await harness.close() } finally { await rm(temp, { recursive: true, force: true }) }
  }
  try {
    const { url } = await harness.listen()
    const worker = harness.getWorker()
    await worker.applyD1Migrations('DB')
    const env = await worker.getEnv()
    function token(overrides = {}, header = {}) {
      const base64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
      const data = base64({ alg: 'RS256', kid: key.kid, ...header }) + '.' + base64({
        sub: 'test-admin', email: 'admin@example.test', iss: issuer, aud: [audience],
        exp: Math.floor(Date.now() / 1000) + 900, ...overrides,
      })
      return data + '.' + sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url')
    }
    return { harness, env, token, url, close }
  } catch (error) {
    await close()
    throw error
  }
}
