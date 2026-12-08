import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestHarness } from 'wrangler'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { seedPublicEquipment } from './fixtures/public-equipment.mjs'

test('운영 빌드의 관리자 경로는 Access 구성 없이 차단된다', async () => {
  const harness = createTestHarness({ workers: [{ configPath: './dist/rescue_wiki/wrangler.json' }] })
  try {
    await harness.listen()
    for (const path of ['/admin', '/admin/', '/admin/equipment/new', '/api/admin/session']) {
      const response = await harness.fetch(path, { headers: {
        'Cf-Access-Authenticated-User-Email': 'admin@example.test',
        Cookie: 'rescue-local-access=local-test',
      } })
      assert.equal(response.status, 503, path)
      assert.match(response.headers.get('cache-control'), /no-store/)
    }
    assert.equal((await harness.fetch('/')).status, 200)
  } finally {
    await harness.close()
  }
})

test('관리자 인증, D1 수정본, 복제, 미리보기 및 공개 제한', async () => {
  const { harness, env, token, url, close } = await startAdminHarness()
  const jwt = token()
  const auth = { 'Cf-Access-Jwt-Assertion': jwt }
  const prefix = '/api/admin'
  const equipment = prefix + '/equipment'
  async function api(path, status = 200, { method = 'GET', body, headers = auth } = {}) {
    const response = await harness.fetch(path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    })
    const result = await response.json()
    assert.equal(response.status, status, `${path}: ${JSON.stringify(result)}`)
    assert.match(response.headers.get('cache-control'), /no-store/)
    return result
  }
  const change = (path, method, status, body) => api(path, status, {
    method, body, headers: { ...auth, Origin: url.origin, 'X-Rescue-CSRF': '1', 'Content-Type': 'application/json' },
  })

  try {
    for (const page of ['/admin', '/admin/equipment/test/preview']) {
      assert.equal((await harness.fetch(page)).status, 401)
    }
    const page = await harness.fetch('/admin/equipment/new', { headers: auth })
    assert.equal(page.status, 200)
    assert.match(await page.text(), /id="root"/)
    await api(prefix + '/session', 401, { headers: { 'Cf-Access-Authenticated-User-Email': 'admin@example.test' } })
    assert.equal((await api(prefix + '/session')).email, 'admin@example.test')
    for (const [value, status] of [
      ['fake-token', 401], [jwt + 'AA', 401], [token({ exp: 1 }), 401],
      [token({ nbf: 2 ** 31 }), 401], [token({ aud: ['other'] }), 401],
      [token({ iss: 'https://other.cloudflareaccess.com' }), 401],
      [token({}, { alg: 'none' }), 401], [token({}, { kid: 'unknown' }), 401],
      [token({ email: 'viewer@example.test' }), 403],
    ]) {
      await api(prefix + '/session', status, { headers: { 'Cf-Access-Jwt-Assertion': value } })
    }
    await api(equipment, 401, { method: 'POST', headers: {} })
    await api(equipment, 403, { method: 'POST', headers: { ...auth, Origin: 'https://elsewhere.example', 'X-Rescue-CSRF': '1' } })
    await api(equipment, 403, { method: 'POST', headers: { ...auth, Origin: url.origin } })
    await api(equipment, 403, { method: 'POST', headers: { ...auth, 'X-Rescue-CSRF': '1' } })
    assert.deepEqual(await change(prefix + '/logout', 'POST', 200), { location: '/cdn-cgi/access/logout' })
    const publicApi = '/api/equipment/'
    const { items: empty } = await api(equipment)
    assert.deepEqual(empty, [])

    await seedPublicEquipment(env)
    const { counts } = await api(prefix + '/dashboard')
    assert.deepEqual(counts, { total: 3, published: 2, private: 1, drafting: 1 })
    assert.equal((await api(equipment + '?q=Draft+Alias&category=1&state=draft')).total, 1)
    assert.equal((await api(equipment + '?q=03-01-099&sort=name')).total, 1)
    assert.equal((await api(equipment + '?q=Fixture+Works&state=public')).total, 2)
    assert.equal((await api(equipment + '?q=QA-Model&state=private')).total, 1)
    assert.deepEqual((await api(equipment + '?page=2')).items, [])

    const basic = {
      name: '신규 검증 장비', manufacturer: '검증 제조사', model: 'QA-NEW',
      serviceLife: 7, note: '임시저장', aliases: ['신규 별칭', 'New alias', 'New alias'], categoryId: 1,
    }
    await change(equipment, 'POST', 400, { ...basic, categoryId: 55555 })
    const created = await change(equipment, 'POST', 201, basic)
    assert.notEqual(created.id, created.slug)
    assert.match(created.slug, /^[a-f0-9-]{36}$/)
    const detail = await api(equipment + '/' + created.id)
    assert.equal(detail.publicationId, null)
    assert.deepEqual(detail.aliases, ['New alias', '신규 별칭'])
    assert.equal((await harness.fetch(publicApi + created.slug)).status, 404)
    const incomplete = await change(equipment + '/' + created.id + '/publish', 'POST', 409, detail)
    assert.match(incomplete.error, /통합 PDF/)
    await assert.rejects(env.DB.prepare('INSERT INTO equipment_publications VALUES (?, ?, CURRENT_TIMESTAMP)')
      .bind(created.id, detail.revisionId).run(), /revision is not ready to publish/)

    const path = equipment + '/secondary'
    const sealed = await api(path)
    const initial = { ...basic, name: sealed.name, manufacturer: sealed.manufacturer, model: sealed.model,
      serviceLife: sealed.serviceLife, note: sealed.note, aliases: sealed.aliases, categoryId: sealed.categoryId,
      editVersion: sealed.editVersion, revisionId: sealed.revisionId }
    assert.equal((await change(path, 'PUT', 200, initial)).revisionId, sealed.revisionId)
    assert.equal((await api(path)).draftId, null)
    const next = await change(path, 'PUT', 200, { ...initial, ...basic })
    assert.notEqual(next.revisionId, sealed.revisionId)
    assert.equal((await api(publicApi + sealed.slug)).name, sealed.name)
    assert.equal((await api(path)).slug, sealed.slug)
    const authChange = { ...auth, Origin: url.origin, 'X-Rescue-CSRF': '1', 'Content-Type': 'application/json' }
    const competitors = await Promise.all(['동시 수정 A', '동시 수정 B'].map((name) => harness.fetch(path, {
      method: 'PUT', headers: authChange, body: JSON.stringify({ ...basic, ...next, name, aliases: [name] }),
    })))
    assert.deepEqual(competitors.map(({ status }) => status).sort(), [200, 409])
    const current = await api(path)
    assert.equal(current.editVersion, next.editVersion + 1)
    assert.deepEqual(current.aliases, [current.name])
    await api(path + '/preview', 401, { headers: {} })
    assert.equal((await api(path + '/preview')).name, current.name)
    assert.equal((await api(path + '/preview?version=published')).name, sealed.name)
    assert.equal((await harness.fetch(publicApi + sealed.slug)).status, 200)

    // Exercise a copy from a sealed publication without the fixture's preexisting draft.
    await env.DB.prepare("DELETE FROM equipment_revisions WHERE id = 'draft'").run()
    const source = await api(equipment + '/test')
    const duplicate = await change(equipment + '/test/duplicate', 'POST', 201, source)
    assert.notEqual(duplicate.slug, source.slug)
    const copied = await api(equipment + '/' + duplicate.id)
    assert.equal(copied.coverId, null)
    assert.equal(copied.publicationId, null)
    assert.deepEqual(copied.aliases, ['Demo Alias'])
    const copyPreview = await api(equipment + '/' + duplicate.id + '/preview')
    assert.equal(copyPreview.specs.length, 2)
    assert.equal(copyPreview.documents.length, 4)
    assert.ok(copyPreview.documents.every((document) => document.fileId === null))
    assert.equal((await harness.fetch(publicApi + duplicate.slug)).status, 404)
    const firstEdit = await change(equipment + '/test', 'PUT', 200, { ...source, name: '검증용 장비 A 수정' })
    const firstPreview = await api(equipment + '/test/preview')
    assert.equal(firstPreview.name, '검증용 장비 A 수정')
    assert.equal(firstPreview.specs.length, 2)
    assert.equal(firstPreview.documents.find(({ section }) => section === 'related').fileId, 'related')
    assert.ok(firstPreview.documents.filter(({ section }) => section !== 'related').every(({ fileId }) => fileId === null))
    assert.notEqual(firstEdit.revisionId, source.revisionId)
    assert.equal((await api(publicApi + source.slug)).name, source.name)
    assert.equal((await harness.fetch(equipment + '/test/files/cover', { headers: auth })).status, 200)
    assert.equal((await harness.fetch(equipment + '/test/files/cover')).status, 401)
    assert.equal((await harness.fetch(equipment + '/' + duplicate.id + '/files/cover', { headers: auth })).status, 404)

    await change(equipment + '/test/unpublish', 'POST', 200, firstEdit)
    for (const resource of [publicApi + source.slug, '/api/files/cover', '/api/files/related']) {
      assert.equal((await harness.fetch(resource)).status, 404)
    }
    await change(equipment + '/test/trash', 'POST', 200, firstEdit)
    await api(equipment + '/test', 404)
    const retained = await env.DB.prepare("SELECT public_slug, deleted_at FROM equipment WHERE id = 'test'").first()
    assert.equal(retained.public_slug, source.slug)
    assert.ok(retained.deleted_at)
    assert.equal((await env.DB.prepare("SELECT count(*) AS n FROM equipment_revisions WHERE equipment_id = 'test'").first()).n, 3)
  } finally {
    await close()
  }
})
