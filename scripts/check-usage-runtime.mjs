/* global Response */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire, stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { URL } from 'node:url'

// Run the real Analytics code with Wrangler's Workerd. Replace only the external service.
const wranglerRequire = createRequire(createRequire(import.meta.url).resolve('wrangler'))
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire('miniflare')
const config = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
const analytics = stripTypeScriptTypes(await readFile(new URL('../worker/usage-analytics.ts', import.meta.url), 'utf8'))
const endpoint = 'https://api.cloudflare.com/client/v4/graphql'
const token = 'analytics-runtime-fixture'
const responses = {
  workersInvocationsAdaptive: { sum: { requests: 12 }, quantiles: { cpuTimeP95: 3000 }, max: { cpuTime: 4000, memoryUsageBytes: 7000000 } },
  d1AnalyticsAdaptiveGroups: { sum: { rowsRead: 9, rowsWritten: 2 } },
  r2OperationsAdaptiveGroups: { sum: { requests: 5 }, dimensions: { actionType: 'GetObject' } },
  browserRenderingBrowserTimeUsageAdaptiveGroups: { sum: { totalSessionDurationMs: 2000 } },
}

test('Workers Analytics fetch blocks redirects and resets daily and monthly metrics at UTC boundaries', async t => {
  const calls = []
  let redirect
  const worker = new Miniflare(await convertV4MiniflareOptions({
    modules: true,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.env.staging.compatibility_flags ?? config.compatibility_flags,
    d1Databases: { DB: 'isolated-analytics-test' },
    bindings: { CF_ANALYTICS_TOKEN: token, CF_ANALYTICS_ACCOUNT: '1'.repeat(32),
      CF_ANALYTICS_SCRIPT: 'isolated-worker', CF_ANALYTICS_DATABASE: 'isolated-database', CF_ANALYTICS_BUCKET: 'isolated-bucket' },
    script: analytics + `
      export default { async fetch(request, env) {
        const input = new URL(request.url).searchParams
        return Response.json(await readAnalytics(env.DB.withSession('first-primary'), env,
          request.method === 'POST', Date.parse(input.get('time'))))
      } }
    `,
    outboundService: async request => {
      const call = { url: request.url, authenticated: request.headers.get('Authorization') === 'Bearer ' + token }
      calls.push(call)
      if (call.url !== endpoint || !call.authenticated || request.method !== 'POST') return new Response(null, { status: 400 })
      const { query, variables } = await request.json()
      const dataset = Object.keys(responses).find(name => query.includes(name))
      Object.assign(call, { dataset, variables })
      if (redirect) return new Response(null, { status: redirect.status, headers: { Location: redirect.location } })
      const row = responses[dataset]
      return Response.json({ data: { viewer: { accounts: [{ account: [row], site: [row] }] } } })
    },
  }))
  t.after(() => worker.dispose())
  const db = await worker.getD1Database('DB')
  await db.prepare(`CREATE TABLE site_settings (
    key TEXT PRIMARY KEY, value_json TEXT NOT NULL CHECK(json_valid(value_json)),
    updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) STRICT`).run()
  async function usage(time, manual = false) {
    const url = new URL('http://localhost/usage')
    url.searchParams.set('time', time)
    const response = await worker.dispatchFetch(url.href, { method: manual ? 'POST' : 'GET' })
    assert.equal(response.status, 200)
    return response.json()
  }
  const status = report => report.analyticsDiagnostics.map(row => row.status)

  const beforeDay = await usage('2026-12-30T23:59:59Z')
  assert.deepEqual(status(beforeDay), ['ok', 'ok', 'ok', 'ok'])
  assert.equal(calls.length, 4)
  assert.equal(beforeDay.analytics.site.requests, 12)
  assert.equal(beforeDay.analytics.site.classB, 5)
  const nextDay = await usage('2026-12-31T00:00:00Z', true)
  assert.equal(nextDay.refreshStatus, 'rate_limited')
  assert.deepEqual(status(nextDay), ['pending', 'pending', 'ok', 'pending'])
  assert.equal(nextDay.analytics.site.requests, null)
  assert.equal(nextDay.analytics.account.rowsRead, null)
  assert.equal(nextDay.analytics.accountBrowserMs, null)
  assert.equal(nextDay.analytics.site.classB, 5)
  assert.equal(nextDay.lastAnalyticsSuccessAt, null)
  assert.equal(calls.length, 4)
  const dailyRefresh = await usage('2026-12-31T00:00:29Z')
  assert.deepEqual(status(dailyRefresh), ['ok', 'ok', 'ok', 'ok'])
  assert.equal(calls.length, 7)
  const dailyWindows = Object.fromEntries(calls.slice(4).map(call => [call.dataset, call.variables.date ?? call.variables.since]))
  assert.deepEqual(dailyWindows, {
    workersInvocationsAdaptive: '2026-12-31T00:00:00.000Z',
    d1AnalyticsAdaptiveGroups: '2026-12-31',
    browserRenderingBrowserTimeUsageAdaptiveGroups: '2026-12-31T00:00:00.000Z',
  })

  assert.deepEqual(status(await usage('2026-12-31T23:59:59Z')), ['ok', 'ok', 'ok', 'ok'])
  assert.equal(calls.length, 11)
  const nextMonth = await usage('2027-01-01T00:00:00Z')
  assert.deepEqual(status(nextMonth), ['pending', 'pending', 'pending', 'pending'])
  assert.equal(nextMonth.analytics.account.classB, null)
  assert.equal(nextMonth.lastAnalyticsSuccessAt, null)
  assert.equal(calls.length, 11)
  const monthRefresh = await usage('2027-01-01T00:00:29Z')
  assert.deepEqual(status(monthRefresh), ['ok', 'ok', 'ok', 'ok'])
  assert.equal(calls.length, 15)
  assert.equal(calls.slice(11).find(call => call.dataset === 'r2OperationsAdaptiveGroups').variables.month, '2027-01-01T00:00:00.000Z')
  assert.equal(monthRefresh.lastAnalyticsSuccessAt, '2027-01-01T00:00:29.000Z')

  for (const [time, statusCode, location] of [
    ['2027-01-01T00:00:59Z', 307, 'https://redirect-fixture.example/unexpected'],
    ['2027-01-01T00:01:29Z', 302, 'https://api.cloudflare.com/redirect-fixture'],
  ]) {
    redirect = { status: statusCode, location }
    const offset = calls.length
    const blocked = await usage(time, true)
    assert.deepEqual(status(blocked), ['redirect', 'redirect', 'redirect', 'redirect'])
    assert.ok(blocked.analyticsDiagnostics.every(row => row.httpStatus === statusCode))
    assert.equal(blocked.analytics.site.requests, null)
    assert.ok(!JSON.stringify(blocked).includes(location))
    assert.ok(!JSON.stringify(blocked).includes(token))
    assert.equal(calls.length - offset, 4)
    assert.ok(calls.slice(offset).every(call => call.url === endpoint && call.authenticated))
  }
})
