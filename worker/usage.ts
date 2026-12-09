import { json } from './public-equipment'
import type { Env } from './admin'
import { analyticsAccount, readAnalytics, usageNumber, type AnalyticsEnv } from './usage-analytics'

export interface UsageEnv extends AnalyticsEnv {
  UPLOAD_STORAGE_LIMIT_BYTES?: string
}

const day = 86_400_000

const storageLimit = (env:UsageEnv) => {
  const limit = Number(env.UPLOAD_STORAGE_LIMIT_BYTES)
  return Number.isSafeInteger(limit) && limit > 0 ? limit : 0
}

export const uploadQuotaGuard = `(? = 0 OR (SELECT coalesce(sum(size_bytes),0) FROM assets) <= ?)`
export function quotaParams(env: UsageEnv, bytes: number): [number,number] {
  const limit = storageLimit(env)
  return [limit,limit-bytes]
}

export async function uploadQuota(db: D1DatabaseSession, env: UsageEnv, bytes: number) {
  return Boolean(await db.prepare(`SELECT 1 WHERE ${uploadQuotaGuard}`).bind(...quotaParams(env,bytes)).first())
}

async function inventory(bucket: R2Bucket) {
  let cursor: string | undefined
  let bytes = 0
  let count = 0
  for (let index = 0; index < 8; index++) {
    const results = await bucket.list({cursor,limit:1000})
    count += results.objects.length
    for (const object of results.objects) bytes += object.size
    if (!results.truncated) return {bytes,count}
    cursor = results.cursor
  }
  return {bytes:null,count:null}
}

async function readStorage(db: D1DatabaseSession, env: Env, now: number) {
  const [groups,equipment,browser,r2] = await Promise.all([
    db.prepare("SELECT kind,sum(size_bytes) AS bytes,count(*) AS count FROM assets WHERE access_state<>'pending' GROUP BY kind").all(),
    db.prepare(`SELECT e.id, (SELECT name FROM equipment_revisions WHERE equipment_id=e.id ORDER BY revision_no DESC LIMIT 1) AS name,
      sum(a.size_bytes) AS bytes FROM assets a JOIN equipment e ON e.id=substr(a.object_key,11,instr(substr(a.object_key,11),'/')-1) WHERE a.object_key LIKE 'equipment/%' AND a.access_state<>'pending'
      GROUP BY e.id ORDER BY bytes DESC,e.id LIMIT 50`).all(),
    db.prepare('SELECT coalesce(sum(browser_ms),0) AS ms FROM pdf_generation_jobs WHERE started_at>=? AND finished_at IS NOT NULL')
      .bind(now-now%day).first<number>('ms'),
    inventory(env.FILES).catch(() => ({bytes:null,count:null})),
  ])
  return { r2,
    d1Bytes: usageNumber(groups.meta.size_after), groups: groups.results, equipment: equipment.results, browserMs: browser,
  }
}

const storageCache = new Map<string, { time: number; data: ReturnType<typeof readStorage> }>()

function storageSnapshot(db: D1DatabaseSession, env: Env, refresh: boolean, now: number) {
  if (env.DEPLOYMENT_MODE === 'local') return readStorage(db, env, now)
  const scope = [env.DEPLOYMENT_MODE, env.ADMIN_ORIGIN, env.CF_ANALYTICS_DATABASE, env.CF_ANALYTICS_BUCKET].join('|')
  const cached = storageCache.get(scope)
  if (!refresh && cached && now - cached.time < 300_000 && Math.floor(now/day) === Math.floor(cached.time/day)) return cached.data
  const entry = { time: now, data: readStorage(db, env, now) }
  if (storageCache.size >= 8) storageCache.clear()
  storageCache.set(scope, entry)
  void entry.data.catch(() => { if (storageCache.get(scope) === entry) storageCache.delete(scope) })
  return entry.data
}

export async function usage(db: D1DatabaseSession, env: Env, manual = false) {
  const now = Date.now()
  const analytics = readAnalytics(db, env, manual, now)
  const storage = manual ? analytics.then(result => storageSnapshot(db, env, result.refreshStatus === 'refreshed', now))
    : storageSnapshot(db, env, false, now)
  const [cloudflare, snapshot] = await Promise.all([analytics, storage])
  return json({
    updatedAt: new Date(now).toISOString(), environment: env.DEPLOYMENT_MODE ?? 'unknown', ...snapshot,
    ...cloudflare, uploadLimit: storageLimit(env) || null, accountId: analyticsAccount(env),
  })
}
