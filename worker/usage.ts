import { json } from './public-equipment'
import type { Env } from './admin'

export interface UsageEnv {
  CF_ANALYTICS_TOKEN?: string
  CF_ANALYTICS_ACCOUNT?: string
  CF_ANALYTICS_SCRIPT?: string
  CF_ANALYTICS_DATABASE?: string
  CF_ANALYTICS_BUCKET?: string
  UPLOAD_STORAGE_LIMIT_BYTES?: string
}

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

interface AnalyticsRow { sum?: Record<string,number>; dimensions?: Record<string,string>; max?: Record<string,number>; quantiles?: Record<string,number> }
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
const day = 86_400_000

export async function analytics(env: UsageEnv, now: string) {
  const token = env.CF_ANALYTICS_TOKEN
  const account = env.CF_ANALYTICS_ACCOUNT
  if (!token || !account || !/^[a-f0-9]{32}$/i.test(account)) return null
  const date = now.slice(0,10)
  const dates = {date, since:date + 'T00:00:00.000Z', month:date.slice(0,7) + '-01T00:00:00.000Z', now}
  async function query(declarations: string, fields: string) {
    try {
      const response = await fetch('https://api.cloudflare.com/client/v4/graphql',{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(5000),
        headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
        body:JSON.stringify({
          query:`query($account:string!${declarations}) { viewer { accounts(filter:{accountTag:$account}) { ${fields} } } }`,
          variables:Object.fromEntries(Object.entries({account,...dates,script:env.CF_ANALYTICS_SCRIPT,
            database:env.CF_ANALYTICS_DATABASE,bucket:env.CF_ANALYTICS_BUCKET})
            .filter(([key])=>key==='account' || declarations.includes('$'+key+':'))),
        }),
      })
      if (!response.ok) return null
      const payload = await response.json<{data?:{viewer?:{accounts?:Record<string,AnalyticsRow[]>[]}}}>()
      return payload.data?.viewer?.accounts?.[0] ?? null
    } catch { return null }
  }
  const daily = 'datetime_geq:$since,datetime_leq:$now'
  const month = 'datetime_geq:$month,datetime_leq:$now'
  const workers = (filter: string) => `workersInvocationsAdaptive(limit:1,filter:{${daily},eventType:"fetch"${filter}}) {sum{requests} quantiles{cpuTimeP95} max{cpuTime memoryUsageBytes}}`
  const d1 = (filter: string) => `d1AnalyticsAdaptiveGroups(limit:1,filter:{date:$date${filter}}) {sum{rowsRead rowsWritten}}`
  const r2 = (filter: string) => `r2OperationsAdaptiveGroups(limit:200,filter:{${month},storageClass:"Standard"${filter}}) {sum{requests} dimensions{actionType}}`
  const [w,d,b,r] = await Promise.all([
    query(', $since:Time!, $now:Time!' + (env.CF_ANALYTICS_SCRIPT ? ', $script:string!' : ''),
      `account:${workers('')} ${env.CF_ANALYTICS_SCRIPT ? 'site:' + workers(',scriptName:$script') : ''}`),
    query(', $date:Date!' + (env.CF_ANALYTICS_DATABASE ? ', $database:string!' : ''),
      `account:${d1('')} ${env.CF_ANALYTICS_DATABASE ? 'site:' + d1(',databaseId:$database') : ''}`),
    query(', $since:Time!, $now:Time!',
      `account:browserRenderingBrowserTimeUsageAdaptiveGroups(limit:1,filter:{${daily}}) {sum{totalSessionDurationMs}}`),
    query(', $month:Time!, $now:Time!' + (env.CF_ANALYTICS_BUCKET ? ', $bucket:string!' : ''),
      `account:${r2('')} ${env.CF_ANALYTICS_BUCKET ? 'site:' + r2(',bucketName:$bucket') : ''}`),
  ])
  const classA = new Set(['PutBucket','ListBuckets','ListObjects','ListObjectsV2','PutObject','CopyObject','CompleteMultipartUpload',
    'CreateMultipartUpload','ListMultipartUploads','ListParts','UploadPart','UploadPartCopy','PutBucketCors','PutBucketLifecycleConfiguration','PutBucketEncryption','LifecycleStorageTierTransition'])
  const classB = new Set(['HeadBucket','HeadObject','GetObject','GetBucketLocation','GetBucketCors','GetBucketLifecycleConfiguration','GetBucketEncryption','UsageSummary'])
  const free = new Set(['DeleteObject','DeleteObjects','AbortMultipartUpload','DeleteBucket','DeleteBucketCors','DeleteBucketLifecycle','DeleteBucketEncryption'])
  function operations(rows: AnalyticsRow[] | undefined) {
    if (!rows || rows.length >= 200) return [null,null]
    let a = 0
    let b = 0
    for (const row of rows) {
      const action = row.dimensions?.actionType ?? ''
      const requests = number(row.sum?.requests)
      if (requests === null) return [null,null]
      if (classA.has(action)) a += requests
      else if (classB.has(action)) b += requests
      else if (!free.has(action)) return [null,null]
    }
    return [a,b]
  }
  function scope(key: string) {
    const [classA,classB] = operations(r?.[key])
    const worker = w?.[key]?.[0]
    return {requests:number(worker?.sum?.requests), cpuP95:number(worker?.quantiles?.cpuTimeP95),
      cpuMax:number(worker?.max?.cpuTime), memoryMax:number(worker?.max?.memoryUsageBytes), rowsRead:number(d?.[key]?.[0]?.sum?.rowsRead),
      rowsWritten:number(d?.[key]?.[0]?.sum?.rowsWritten),classA,classB}
  }
  return {site:scope('site'),account:scope('account'),accountBrowserMs:number(b?.account?.[0]?.sum?.totalSessionDurationMs)}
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

const cache = new Map<string,{time:number;data:unknown}>()

export async function usage(db: D1DatabaseSession, env: Env) {
  const now = Date.now()
  const scope = [env.DEPLOYMENT_MODE,env.ADMIN_ORIGIN,env.CF_ANALYTICS_ACCOUNT,env.CF_ANALYTICS_SCRIPT,env.CF_ANALYTICS_DATABASE,env.CF_ANALYTICS_BUCKET].join('|')
  const stored = cache.get(scope)
  // Cache remote environments only. Each local test tenant has its own database.
  if (env.DEPLOYMENT_MODE !== 'local' && stored && now-stored.time < 300000) return json(stored.data)
  const [groups,equipment,browser,r2,cloudflare] = await Promise.all([
    db.prepare('SELECT kind,sum(size_bytes) AS bytes,count(*) AS count FROM assets GROUP BY kind').all(),
    db.prepare(`SELECT e.id, (SELECT name FROM equipment_revisions WHERE equipment_id=e.id ORDER BY revision_no DESC LIMIT 1) AS name,
      sum(a.size_bytes) AS bytes FROM assets a JOIN equipment e ON e.id=substr(a.object_key,11,instr(substr(a.object_key,11),'/')-1) WHERE a.object_key LIKE 'equipment/%'
      GROUP BY e.id ORDER BY bytes DESC,e.id LIMIT 50`).all(),
    db.prepare('SELECT coalesce(sum(browser_ms),0) AS ms FROM pdf_generation_jobs WHERE started_at>=? AND finished_at IS NOT NULL')
      .bind(now-now%day).first<number>('ms'),
    inventory(env.FILES).catch(() => ({bytes:null,count:null})),
    analytics(env,new Date(now).toISOString()),
  ])
  const data = {updatedAt:new Date(now).toISOString(),environment:env.DEPLOYMENT_MODE ?? 'unknown',r2,d1Bytes:number(groups.meta.size_after),
    groups:groups.results,equipment:equipment.results,browserMs:browser,analytics:cloudflare,
    uploadLimit:storageLimit(env) || null,
    accountId:env.CF_ANALYTICS_ACCOUNT && /^[a-f0-9]{32}$/i.test(env.CF_ANALYTICS_ACCOUNT) ? env.CF_ANALYTICS_ACCOUNT : null}
  if (env.DEPLOYMENT_MODE !== 'local') {
    if (cache.size >= 8) cache.clear()
    cache.set(scope,{time:now,data})
  }
  return json(data)
}
