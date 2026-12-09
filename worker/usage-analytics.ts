import type { AnalyticsDataset, AnalyticsStatus, UsageMetrics, UsageReport } from '../shared/usage'

export interface AnalyticsEnv {
  CF_ANALYTICS_TOKEN?: string
  CF_ANALYTICS_ACCOUNT?: string
  CF_ANALYTICS_SCRIPT?: string
  CF_ANALYTICS_DATABASE?: string
  CF_ANALYTICS_BUCKET?: string
}

const datasets = ['workers', 'd1', 'r2', 'browser'] as const
const successTtl = 300_000
const retryTtl = 30_000

export const usageNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
export const analyticsAccount = (env: AnalyticsEnv) => {
  const id = env.CF_ANALYTICS_ACCOUNT
  return id && /^[a-f0-9]{32}$/i.test(id) ? id : null
}

interface AnalyticsRow {
  sum?: Record<string, number>
  dimensions?: Record<string, string>
  max?: Record<string, number>
  quantiles?: Record<string, number>
}

interface QueryStatus { status: AnalyticsStatus; httpStatus?: number }
interface QueryResult extends QueryStatus { groups?: Record<string, AnalyticsRow[]> }
interface DatasetResult extends QueryStatus {
  checkedAt: number
  site: Partial<UsageMetrics>
  account: Partial<UsageMetrics>
  accountBrowserMs?: number | null
}

interface Snapshot {
  scope: string
  attemptedAt: number
  results: Partial<Record<AnalyticsDataset, DatasetResult>>
  lastSuccessAt: number | null
}

const failureStatus = (status: number): AnalyticsStatus => {
  if (status === 401) return 'authentication'
  if (status === 403) return 'permission'
  if (status === 408 || status === 504) return 'timeout'
  if (status === 429) return 'rate_limit'
  return 'upstream'
}

function graphqlStatus(errors: unknown[]): AnalyticsStatus {
  for (const error of errors) {
    if (!error || typeof error !== 'object') continue
    const info = error as { message?: unknown; code?: unknown; extensions?: { code?: unknown } }
    const code = info.extensions?.code ?? info.code
    const message = typeof info.message === 'string' ? info.message.slice(0, 512) : ''
    if (code === 'FORBIDDEN' || code === 'PERMISSION_DENIED'
      || /insufficient permissions?|forbidden|access denied|not authorized|unauthorized|missing .*permission|does not have access/i.test(message))
      return 'permission'
    if (code === 'UNAUTHENTICATED' || code === 'INVALID_TOKEN' || code === 'TOKEN_EXPIRED'
      || /could not authenticate|authentication (?:error|failed)|(?:invalid|expired|missing) (?:api |bearer |access )?(?:token|credentials)|token .*expired/i.test(message))
      return 'authentication'
    if (code === 'RATE_LIMITED' || /rate limit|too many requests/i.test(message)) return 'rate_limit'
    if (code === 'TIMEOUT' || /timed? ?out|deadline exceeded/i.test(message)) return 'timeout'
  }
  return 'graphql'
}

async function query(token: string, account: string, declarations: string, selection: string, variables: Record<string, string>): Promise<QueryResult> {
  const signal = AbortSignal.timeout(5000)
  let httpStatus: number | undefined
  try {
    const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST', redirect: 'manual', signal,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `query($account:string!${declarations}) { viewer { accounts(filter:{accountTag:$account}) { ${selection} } } }`,
        variables: { account, ...variables },
      }),
    })
    httpStatus = response.status
    // Keep the Analytics token on the original API request, including on older Workers compatibility dates.
    if (httpStatus >= 300 && httpStatus < 400) return { status: 'redirect', httpStatus }
    if (!response.ok && ![400, 401, 403].includes(httpStatus)) return { status: failureStatus(httpStatus), httpStatus }
    const payload = await response.json<{
      data?: { viewer?: { accounts?: Record<string, AnalyticsRow[]>[] } }
      errors?: unknown[]
    } | null>()
    const accounts = payload?.data?.viewer?.accounts
    const groups = Array.isArray(accounts) ? accounts[0] : undefined
    if (Array.isArray(payload?.errors) && payload.errors.length) {
      const status = graphqlStatus(payload.errors)
      return { status: status === 'graphql' && !response.ok && httpStatus !== 400 ? failureStatus(httpStatus) : status,
        httpStatus, groups: response.ok ? groups : undefined }
    }
    if (!response.ok) return { status: failureStatus(httpStatus), httpStatus }
    if (!Array.isArray(accounts)) return { status: 'invalid_response', httpStatus }
    return { status: groups ? 'ok' : 'no_data', httpStatus, groups }
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) return { status: 'timeout', httpStatus }
    if (httpStatus !== undefined && httpStatus >= 400) return { status: failureStatus(httpStatus), httpStatus }
    return { status: httpStatus === undefined ? 'network' : 'invalid_response', httpStatus }
  }
}

const workers = (filter: string) => `workersInvocationsAdaptive(limit:1,filter:{datetime_geq:$since,datetime_leq:$now,eventType:"fetch"${filter}}) {sum{requests} quantiles{cpuTimeP95} max{cpuTime memoryUsageBytes}}`
const d1 = (filter: string) => `d1AnalyticsAdaptiveGroups(limit:1,filter:{date:$date${filter}}) {sum{rowsRead rowsWritten}}`
const r2 = (filter: string) => `r2OperationsAdaptiveGroups(limit:200,filter:{datetime_geq:$month,datetime_leq:$now,storageClass:"Standard"${filter}}) {sum{requests} dimensions{actionType}}`
const browser = 'browserRenderingBrowserTimeUsageAdaptiveGroups(limit:1,filter:{datetime_geq:$since,datetime_leq:$now}) {sum{totalSessionDurationMs}}'

const classA = new Set(['PutBucket','ListBuckets','ListObjects','ListObjectsV2','PutObject','CopyObject','CompleteMultipartUpload',
  'CreateMultipartUpload','ListMultipartUploads','ListParts','UploadPart','UploadPartCopy','PutBucketCors','PutBucketLifecycleConfiguration','PutBucketEncryption','LifecycleStorageTierTransition'])
const classB = new Set(['HeadBucket','HeadObject','GetObject','GetBucketLocation','GetBucketCors','GetBucketLifecycleConfiguration','GetBucketEncryption','UsageSummary'])
const free = new Set(['DeleteObject','DeleteObjects','AbortMultipartUpload','DeleteBucket','DeleteBucketCors','DeleteBucketLifecycle','DeleteBucketEncryption'])

function readR2(rows: AnalyticsRow[]) {
  if (!rows.length || rows.length >= 200) return { classA: null, classB: null }
  let a = 0
  let b = 0
  for (const row of rows) {
    const action = row?.dimensions?.actionType ?? ''
    const requests = usageNumber(row?.sum?.requests)
    if (requests === null) return { classA: null, classB: null }
    if (classA.has(action)) a += requests
    else if (classB.has(action)) b += requests
    else if (!free.has(action)) return { classA: null, classB: null }
  }
  return { classA: a, classB: b }
}

function metrics(dataset: AnalyticsDataset, rows: AnalyticsRow[]): Partial<UsageMetrics> {
  const row = rows[0]
  if (dataset === 'workers') return {
    requests: usageNumber(row?.sum?.requests), cpuP95: usageNumber(row?.quantiles?.cpuTimeP95),
    cpuMax: usageNumber(row?.max?.cpuTime), memoryMax: usageNumber(row?.max?.memoryUsageBytes),
  }
  if (dataset === 'd1') return { rowsRead: usageNumber(row?.sum?.rowsRead), rowsWritten: usageNumber(row?.sum?.rowsWritten) }
  return dataset === 'r2' ? readR2(rows) : {}
}

async function readDataset(env: AnalyticsEnv, token: string, account: string, dataset: AnalyticsDataset, time: number): Promise<DatasetResult> {
  const now = new Date(time).toISOString()
  const date = now.slice(0, 10)
  const since = date + 'T00:00:00.000Z'
  const month = date.slice(0, 7) + '-01T00:00:00.000Z'
  const settings = {
    workers: [workers, 'scriptName', env.CF_ANALYTICS_SCRIPT, ', $since:Time!, $now:Time!', { since, now }],
    d1: [d1, 'databaseId', env.CF_ANALYTICS_DATABASE, ', $date:Date!', { date }],
    r2: [r2, 'bucketName', env.CF_ANALYTICS_BUCKET, ', $month:Time!, $now:Time!', { month, now }],
  } as const
  const scoped = dataset === 'browser' ? null : settings[dataset]
  const result = scoped ? await query(token, account, scoped[3] + (scoped[2] ? ', $scope:string!' : ''),
    'account:' + scoped[0]('') + (scoped[2] ? ' site:' + scoped[0](',' + scoped[1] + ':$scope') : ''),
    { ...scoped[4], ...(scoped[2] ? { scope: scoped[2] } : {}) })
    : await query(token, account, ', $since:Time!, $now:Time!', 'account:' + browser, { since, now })
  const { httpStatus } = result
  const accountRows = result.groups?.account
  const siteRows = result.groups?.site
  const expected = scoped?.[2] ? [accountRows, siteRows] : [accountRows]
  const accountMetrics = metrics(dataset, Array.isArray(accountRows) ? accountRows : [])
  const site = metrics(dataset, Array.isArray(siteRows) ? siteRows : [])
  const accountBrowserMs = dataset === 'browser' ? usageNumber(accountRows?.[0]?.sum?.totalSessionDurationMs) : undefined
  let status = result.status
  if (status === 'ok') {
    if (expected.some(rows => !Array.isArray(rows))) status = 'invalid_response'
    else if (expected.some(rows => rows?.length === 0)) status = 'no_data'
    else if (dataset === 'browser' ? accountBrowserMs === null
      : !Object.values(accountMetrics).some(value => value !== null) || (scoped?.[2] && !Object.values(site).some(value => value !== null))) status = 'invalid_response'
  }
  return { checkedAt: time, status, httpStatus, site, account: accountMetrics, accountBrowserMs }
}

const cacheKey = 'cloudflare-usage-cache'
const readCache = (db: D1DatabaseSession) =>
  db.prepare('SELECT value_json FROM site_settings WHERE key=?').bind(cacheKey).first<string>('value_json')
const asIso = (time: number | null) => time === null ? null : new Date(time).toISOString()
const emptyMetrics: UsageMetrics = { requests: null, cpuP95: null, cpuMax: null, memoryMax: null,
  rowsRead: null, rowsWritten: null, classA: null, classB: null }
type AnalyticsReport = Pick<UsageReport, 'analytics' | 'analyticsDiagnostics' | 'lastAnalyticsSuccessAt' | 'refreshAfter' | 'refreshStatus'>

function report(snapshot: Snapshot, refreshStatus: AnalyticsReport['refreshStatus']): AnalyticsReport {
  const results = Object.values(snapshot.results)
  return {
    analytics: {
      site: Object.assign({}, emptyMetrics, ...results.map(row => row.site)),
      account: Object.assign({}, emptyMetrics, ...results.map(row => row.account)),
      accountBrowserMs: snapshot.results.browser?.accountBrowserMs ?? null,
    },
    analyticsDiagnostics: datasets.map(dataset => {
      const entry = snapshot.results[dataset]
      return { dataset, status: entry?.status ?? 'pending', httpStatus: entry?.httpStatus }
    }),
    lastAnalyticsSuccessAt: asIso(snapshot.lastSuccessAt),
    refreshAfter: asIso(snapshot.attemptedAt + retryTtl),
    refreshStatus,
  }
}

export async function readAnalytics(db: D1DatabaseSession, env: AnalyticsEnv, manual: boolean, now = Date.now()): Promise<AnalyticsReport> {
  const account = analyticsAccount(env)
  const token = env.CF_ANALYTICS_TOKEN?.trim()
  if (!token || !account) return {
    analytics: null, analyticsDiagnostics: datasets.map(dataset => ({ dataset, status: 'not_configured' })),
    lastAnalyticsSuccessAt: null, refreshAfter: null, refreshStatus: null,
  }
  const scope = [account, env.CF_ANALYTICS_SCRIPT, env.CF_ANALYTICS_DATABASE, env.CF_ANALYTICS_BUCKET].join('|')
  const today = new Date(now).toISOString().slice(0, 10)
  const initial: Snapshot = { scope, attemptedAt: 0, results: {}, lastSuccessAt: null }
  function decode(raw: string | null) {
    const value = raw ? JSON.parse(raw) as Snapshot : initial
    if (value.scope !== scope) return initial
    const results: Snapshot['results'] = {}
    for (const dataset of datasets) {
      const entry = value.results[dataset]
      const length = dataset === 'r2' ? 7 : 10
      if (entry && new Date(entry.checkedAt).toISOString().slice(0, length) === today.slice(0, length)) results[dataset] = entry
    }
    // Period changes expire the metrics, while the shared attempt timestamp still enforces the cooldown.
    const lastSuccessAt = value.lastSuccessAt !== null && new Date(value.lastSuccessAt).toISOString().startsWith(today)
      ? value.lastSuccessAt : null
    return { ...value, results, lastSuccessAt }
  }
  const previous = await readCache(db)
  const snapshot = decode(previous)
  if (snapshot.attemptedAt && now < snapshot.attemptedAt + retryTtl)
    return report(snapshot, manual ? 'rate_limited' : null)
  const due = datasets.filter(dataset => {
    const entry = snapshot.results[dataset]
    return manual || !entry || now >= entry.checkedAt + (entry.status === 'ok' ? successTtl : retryTtl)
  })
  if (!due.length) return report(snapshot, null)

  // Claim the next attempt in D1 before making outbound requests. A fresh Worker isolate cannot bypass the cooldown.
  snapshot.attemptedAt = now
  const claim = JSON.stringify(snapshot)
  const won = await db.prepare(`INSERT INTO site_settings(key,value_json,updated_by) VALUES(?,?,'cloudflare-usage')
    ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP
    WHERE site_settings.value_json=? RETURNING value_json`).bind(cacheKey, claim, previous).first()
  if (!won) return report(decode(await readCache(db)), manual ? 'rate_limited' : null)

  const results = await Promise.all(due.map(dataset => readDataset(env, token, account, dataset, now)))
  due.forEach((dataset, index) => { snapshot.results[dataset] = results[index] })
  const primary = [snapshot.results.workers, snapshot.results.d1, snapshot.results.r2]
  if (primary.every(row => row?.status === 'ok'))
    snapshot.lastSuccessAt = Math.max(...primary.map(row => row!.checkedAt))
  await db.prepare('UPDATE site_settings SET value_json=?,updated_at=CURRENT_TIMESTAMP WHERE key=? AND value_json=?')
    .bind(JSON.stringify(snapshot), cacheKey, claim).run()
  return report(snapshot, manual ? 'refreshed' : null)
}
