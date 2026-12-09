import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import process from 'node:process'
import console from 'node:console'

const root = fileURLToPath(new URL('../', import.meta.url))
const metadata = resolve(root, '.wrangler')
const modes = ['staging', 'production']
const optionalSecrets = ['CF_ANALYTICS_TOKEN']
const secrets = ['ADMIN_EMAILS', 'TURNSTILE_SECRET', 'CORRECTION_RATE_SECRET', 'VIEW_RATE_SECRET']
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const hexId = /^[a-f0-9]{32}$/
const sampleHost = /(^|\.)(localhost|invalid|test|example|example\.(com|net|org))$/

export function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}

function siteOrigin(value, mode, worker) {
  const url = new URL(value)
  requireValue(url.protocol === 'https:' && value === url.origin && !url.port
    && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(url.hostname) && !/^\d+(?:\.\d+){3}$/.test(url.hostname)
    && !sampleHost.test(url.hostname), '공개 서비스 주소는 정확한 HTTPS 출처로 입력하세요.')
  if (url.hostname.endsWith('.workers.dev')) {
    requireValue(url.hostname.startsWith(worker + '.') && url.hostname.split('.').length === 4,
      `workers.dev 주소의 Worker 이름이 ${mode} 대상과 다릅니다.`)
  }
  return url
}

export function prepareRelease(base, mode, entries) {
  requireValue(modes.includes(mode) && Object.hasOwn(base.env, mode), '검증(staging) 또는 운영(production)을 지정하세요.')
  const { env, ...defaults } = base
  const profile = env[mode]
  const entry = entries[mode]
  requireValue(entry?.mode === mode, '대상 설정 파일의 mode가 명령의 환경과 다릅니다.')
  requireValue(hexId.test(entry.accountId ?? '') && !/^0+$/.test(entry.accountId), 'Cloudflare 계정 ID를 확인하세요.')
  requireValue(uuid.test(entry.databaseId ?? '') && !entry.databaseId.startsWith('00000000-')
    && !Object.values(env).some(item => item.d1_databases[0].database_id === entry.databaseId),
  '로컬 또는 자리표시자가 아닌 D1 ID를 지정하세요.')
  const publicOrigin = siteOrigin(entry.publicOrigin, mode, profile.name)
  requireValue(entry.adminOrigin === entry.publicOrigin, '관리자 화면과 공개 화면의 출처를 동일하게 지정하세요.')
  requireValue(/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(entry.accessTeam ?? '') && /^[a-f0-9]{64}$/.test(entry.accessAudience ?? ''),
    'Cloudflare Access 팀 도메인과 AUD를 확인하세요.')
  requireValue(/^[\w-]{16,100}$/.test(entry.turnstileSiteKey ?? '') && !/^[123]x0{8}/.test(entry.turnstileSiteKey),
    '실제 환경의 Turnstile 사이트 키를 지정하세요.')

  const peer = entries[modes.find(name => name !== mode)]
  if (peer) {
    requireValue(peer.databaseId !== entry.databaseId && peer.publicOrigin !== entry.publicOrigin
      && peer.accessAudience !== entry.accessAudience && peer.turnstileSiteKey !== entry.turnstileSiteKey,
    '검증과 운영의 D1, 주소, Access 앱 및 Turnstile을 분리하세요.')
  }

  requireValue(entry.uploadStorageLimitBytes === undefined ||
    (Number.isSafeInteger(entry.uploadStorageLimitBytes) && entry.uploadStorageLimitBytes > 0),
    '업로드 한도는 양의 정수 바이트 단위로 입력하세요.')
  const onWorkersDev = publicOrigin.hostname.endsWith('.workers.dev')
  return {
    ...defaults,
    ...profile,
    account_id: entry.accountId,
    workers_dev: onWorkersDev,
    preview_urls: false,
    ...(onWorkersDev ? {} : { routes: [{ pattern: publicOrigin.hostname, custom_domain: true }] }),
    main: resolve(root, defaults.main),
    d1_databases: [{ ...profile.d1_databases[0], database_id: entry.databaseId, migrations_dir: resolve(root, 'migrations') }],
    secrets: { required: secrets },
    vars: {
      DEPLOYMENT_MODE: mode,
      ADMIN_ORIGIN: entry.adminOrigin,
      PUBLIC_SITE_ORIGIN: entry.publicOrigin,
      ACCESS_TEAM_DOMAIN: entry.accessTeam,
      ACCESS_AUD: entry.accessAudience,
      TURNSTILE_SITE_KEY: entry.turnstileSiteKey,
      CF_ANALYTICS_ACCOUNT: entry.accountId,
      CF_ANALYTICS_SCRIPT: profile.name,
      CF_ANALYTICS_DATABASE: entry.databaseId,
      CF_ANALYTICS_BUCKET: profile.r2_buckets[0].bucket_name,
      ...(entry.uploadStorageLimitBytes === undefined ? {} : {UPLOAD_STORAGE_LIMIT_BYTES:String(entry.uploadStorageLimitBytes)}),
    },
  }
}

export async function readRelease(mode) {
  const entries = Object.fromEntries(await Promise.all(modes.map(async name => {
    try { return [name, JSON.parse(await readFile(resolve(root, `cloudflare.${name}.local`), 'utf8'))] }
    catch (error) { if (error.code === 'ENOENT') return [name, undefined]; throw error }
  })))
  const base = JSON.parse(await readFile(resolve(root, 'wrangler.jsonc'), 'utf8'))
  requireValue(mode !== 'production' || entries.staging?.mode === 'staging',
    '운영 대상은 검증환경 설정과 비교할 수 있어야 합니다.')
  const config = prepareRelease(base, mode, entries)
  for (const key of ['CLOUDFLARE_ACCOUNT_ID', 'CF_ACCOUNT_ID']) {
    requireValue(!process.env[key] || process.env[key] === config.account_id, 'Cloudflare 인증 환경의 계정 ID가 대상과 다릅니다.')
  }
  return config
}

function runNode(args, env = process.env, quiet = false) {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: quiet ? ['inherit', 'ignore', 'inherit'] : 'inherit' })
    child.on('error', reject)
    child.on('close', (code, signal) => code === 0 ? done() : reject(new Error(`명령 실패 (${code ?? signal})`)))
  })
}

export function wrangler(configPath, args, quiet) {
  return runNode(['node_modules/wrangler/bin/wrangler.js', '--config', configPath, ...args], process.env, quiet)
}

export async function withConfig(config, operation) {
  await mkdir(metadata, { recursive: true })
  const directory = await mkdtemp(resolve(metadata, 'rescue-release-'))
  const file = resolve(directory, 'wrangler.json')
  try {
    await writeFile(file, JSON.stringify(config), { mode: 0o600 })
    return await operation(file, directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

export function verifyBundle(config, built) {
  requireValue(built.name === config.name && built.account_id === config.account_id
    && built.vars?.DEPLOYMENT_MODE === config.vars.DEPLOYMENT_MODE
    && Object.keys(built.vars).length === Object.keys(config.vars).length
    && Object.entries(config.vars).every(([key, value]) => built.vars[key] === value)
    && built.d1_databases?.[0]?.database_id === config.d1_databases[0].database_id
    && built.d1_databases[0].database_name === config.d1_databases[0].database_name
    && built.d1_databases.length === 1 && built.r2_buckets?.length === 1
    && built.r2_buckets[0].bucket_name === config.r2_buckets[0].bucket_name
    && built.browser?.binding === config.browser.binding && built.preview_urls === false
    && built.workers_dev === config.workers_dev
    && JSON.stringify(built.secrets?.required) === JSON.stringify(config.secrets.required)
    && JSON.stringify(built.ratelimits) === JSON.stringify(config.ratelimits)
    && JSON.stringify(built.routes ?? []) === JSON.stringify(config.routes ?? []),
  '빌드 결과의 환경, 계정 또는 연결 리소스가 대상과 다릅니다.')
}

export async function buildCandidate(config, path, directory, dryRun) {
  const outDir = resolve(directory, 'build')
  const builtPath = resolve(outDir, config.name.replaceAll('-', '_'), 'wrangler.json')
  const descriptor = resolve(metadata, 'deploy/config.json')
  const preceding = await readFile(descriptor).catch(error => { if (error.code === 'ENOENT') return null; throw error })
  try {
    await runNode(['node_modules/vite/bin/vite.js', 'build', '--outDir', outDir],
      { ...process.env, RESCUE_WRANGLER_CONFIG: path, CLOUDFLARE_ENV: '' })
  } finally {
    const current = await readFile(descriptor, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error })
    if (current && resolve(metadata, 'deploy', JSON.parse(current).configPath) === builtPath) {
      if (preceding) await writeFile(descriptor, preceding)
      else await rm(descriptor)
    }
  }
  const built = JSON.parse(await readFile(builtPath, 'utf8'))
  verifyBundle(config, built)
  const worker = await readFile(resolve(builtPath, '..', built.main), 'utf8')
  requireValue(!/TEST_ACCESS_KEY|TEST_OPERATIONS|TEST_PRINT_URL|rescue-local-access/.test(worker),
    '배포 후보 번들에서 테스트 인증 또는 테스트 서비스가 발견되었습니다.')
  await wrangler(builtPath, ['deploy', ...(dryRun ? ['--dry-run', '--outdir', resolve(directory, 'dry-run')] : [])])
}

async function release(action, mode, first, second, ...rest) {
  requireValue(['plan', 'dry-run', 'migrate', 'deploy', 'secret'].includes(action)
    && modes.includes(mode) && !rest.length,
  '사용법: npm run release -- {plan|dry-run|migrate|deploy|secret} {staging|production} [확인값] [비밀값 이름]')
  const config = await readRelease(mode)
  const db = config.d1_databases[0]
  const confirmation = `${mode}:${config.name}:${db.database_id}`
  if (action === 'plan') {
    requireValue(!first && !second, 'plan 명령에는 대상 환경만 지정하세요.')
    console.log(JSON.stringify({ mode, worker: config.name, database: db.database_name, databaseId: db.database_id,
      bucket: config.r2_buckets[0].bucket_name, publicOrigin: config.vars.PUBLIC_SITE_ORIGIN, confirmation }, null, 2))
    return
  }
  requireValue(action === 'dry-run' ? !first && !second : first === confirmation,
    'plan 출력의 환경·Worker·D1 확인값이 필요합니다.')
  requireValue(action === 'secret' ? [...secrets,...optionalSecrets].includes(second) : !second, '허용된 비밀값 이름 또는 명령을 확인하세요.')
  await withConfig(config, async (path, directory) => {
    if (action === 'migrate') return wrangler(path, ['d1', 'migrations', 'apply', db.database_name, '--remote'])
    if (action === 'secret') return wrangler(path, ['secret', 'put', second])
    return buildCandidate(config, path, directory, action === 'dry-run')
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  release(...process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
}
