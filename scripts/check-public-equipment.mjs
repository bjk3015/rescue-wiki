import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { createTestHarness } from 'wrangler'
import { test } from 'node:test'
import { URLSearchParams } from 'node:url'
import { pdf, photo, seedPublicEquipment } from './fixtures/public-equipment.mjs'

test('공개 API가 로컬 D1 현재 공개본과 승인된 R2 객체를 제공한다', async () => {
  const harness = createTestHarness({ workers: [{ configPath: './dist/rescue_wiki/wrangler.json' }] })
  try {
    await harness.listen()
    const worker = harness.getWorker()
    const env = await worker.getEnv()
    await worker.applyD1Migrations('DB')
    async function json(path, status = 200) {
      const response = await harness.fetch(path)
      const body = await response.json()
      assert.equal(response.status, status, `${path}: ${JSON.stringify(body)}`)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      return body
    }
    const search = async (q) => (await json(`/api/equipment?${new URLSearchParams({ q })}`)).equipment
    assert.deepEqual((await json('/api/equipment')).equipment, [])
    await seedPublicEquipment(env)

    for (const query of ['장비 a', '  dEmO ALIAS  ', '03-01-099-098']) {
      assert.deepEqual((await search(query)).map(({ slug }) => slug), ['fixture-equipment'])
    }
    for (const query of ['fixture works', 'qa-model']) assert.equal((await search(query)).length, 2)
    for (const query of ['', '  ', '%', '_', 'Archive Alias', 'Draft Alias', 'Private Fixture', 'Trash Fixture']) {
      assert.deepEqual(await search(query), [])
    }

    const parent = await json('/api/categories/01')
    assert.deepEqual(parent.children.map(({ code }) => code), ['099'])
    assert.equal(parent.equipment.length, 2)
    const child = await json('/api/categories/01-099')
    assert.deepEqual(child.trail.map(({ code }) => code), ['01', '099'])
    assert.deepEqual(child.children.map(({ code }) => code), ['098'])
    assert.equal(child.equipment[0].categoryCode, '03-01-099-098')
    assert.deepEqual((await json('/api/categories/08')).equipment, [])
    await json('/api/categories/01-999', 404)

    const equipment = await json('/api/equipment/fixture-equipment')
    assert.equal(equipment.name, '검증용 장비 A')
    assert.equal(equipment.serviceLife, 5)
    assert.deepEqual(equipment.specs.map(({ value }) => value), ['샘플 값 A', '샘플 값 B'])
    assert.equal(equipment.documents.length, 4)
    assert.deepEqual(equipment.documents.find(({ section }) => section === 'usage').imageIds, [])
    assert.equal(equipment.documents.find(({ section }) => section === 'related').fileId, 'related')
    assert.equal(equipment.videos.length, 1)
    assert.doesNotMatch(JSON.stringify(equipment), /fixture-admin|object_key|sealed_at/)
    for (const slug of ['fixture-private', 'fixture-trash', 'missing', 'draft']) {
      await json(`/api/equipment/${slug}`, 404)
    }

    const file = await harness.fetch('/api/files/cover')
    assert.equal(file.status, 200)
    assert.equal(file.headers.get('content-type'), 'image/png')
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(file.headers.get('cache-control'), 'no-store')
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), photo)
    const related = await harness.fetch('/api/files/related')
    assert.equal(related.status, 200)
    assert.equal(related.headers.get('content-type'), 'application/pdf')
    assert.match(related.headers.get('content-disposition'), /^inline; filename\*=UTF-8''.*\.pdf$/)
    assert.deepEqual(Buffer.from(await related.arrayBuffer()), pdf)
    for (const id of ['private-file', 'draft-cover', 'old-cover', 'absent', 'fixtures%2Fprivate%2Fcover']) {
      await json(`/api/files/${id}`, 404)
    }
    await env.DB.prepare("UPDATE assets SET access_state = 'revoked' WHERE id IN ('cover', 'related')").run()
    await json('/api/files/cover', 404)
    await json('/api/files/related', 404)
    const afterRevoke = await json('/api/equipment/fixture-equipment')
    assert.equal(afterRevoke.coverId, null)
    assert.equal(afterRevoke.documents.find(({ section }) => section === 'related').fileId, null)
    assert.equal((await harness.fetch('/api/equipment', { method: 'POST' })).status, 405)
  } finally {
    await harness.close()
  }
})
