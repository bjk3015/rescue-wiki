import { URL, URLSearchParams } from 'node:url'
import { TextEncoder } from 'node:util'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { encode } from 'fast-png'
import jpeg from 'jpeg-js'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { seedPublicEquipment } from './fixtures/public-equipment.mjs'

const documentFixture = (assetId) => ({ type: 'doc', content: [
  { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: '검증용 문서' }] },
  { type: 'paragraph', content: [{ type: 'text', text: '서식', marks: [
    { type: 'bold' }, { type: 'textStyle', attrs: { color: '#008275' } }, { type: 'link', attrs: { href: 'https://example.test/' } },
  ] }] },
  { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { colspan: 2 },
    content: [{ type: 'paragraph', content: [{ type: 'text', text: '표 제목' }] }] }] }] },
  { type: 'image', attrs: { assetId, alt: '검증 사진' } },
] })
const base = '/api/admin/equipment/'
const pic = new Uint8Array(encode({ width: 2, height: 2, data: new Uint8Array(16).fill(255) }))
const pdf = await PDFDocument.create()
pdf.addPage()
const pdfBytes = await pdf.save()
const expected = ({ revisionId, editVersion }) => ({ revisionId, editVersion })

test('수정본 자료 저장, 파일 소유권과 승인, 공개본 격리 및 복제', async () => {
  const { harness, env, token, url, close } = await startAdminHarness()
  const auth = { 'Cf-Access-Jwt-Assertion': token() }
  const headers = { ...auth, Origin: url.origin, 'X-Rescue-CSRF': '1', 'Content-Type': 'application/json' }
  async function call(path, status, options = {}) {
    const response = await harness.fetch(path, { headers: auth, ...options })
    assert.equal(response.status, status, response.status === status ? path : path + ' ' + await response.clone().text() + JSON.stringify(harness.getLogs().slice(-4)))
    return response
  }
  async function get(path) { return (await call(path, 200)).json() }
  async function change(path, status, body, method = 'PUT') {
    return (await call(path, status, { method, headers, body: JSON.stringify(body) })).json()
  }
  function uploadParams(item, kind = 'cover', name = '검증.png') {
    return new URLSearchParams({ ...expected(item), kind, name })
  }
  async function upload(path, item, { kind, name, status = 201, bytes = pic, mime = 'image/png', override = {} } = {}) {
    return (await call(path + '/files?' + uploadParams(item, kind, name), status, {
      method: 'POST', headers: { ...headers, 'Content-Type': mime, ...override }, body: bytes,
    })).json()
  }
  try {
    await seedPublicEquipment(env)
    // Start with a sealed public revision and let the first content save create a draft.
    await env.DB.prepare("DELETE FROM equipment_revisions WHERE id = 'draft'").run()
    const path = base + 'test'
    const original = await get(path)
    const publicPath = '/api/equipment/' + original.slug
    const published = await get(publicPath)
    const originalCover = await (await call('/api/files/cover', 200)).arrayBuffer()
    await call(path + '/files?' + uploadParams(original), 401, { method: 'POST', headers: {}, body: pic })
    await upload(path, original, { status: 403, override: { Origin: 'https://other.example' } })
    await upload(path, original, { status: 415, name: 'wrong.jpg' })
    const oversized = await globalThis.fetch(new URL(path + '/files?' + uploadParams(original), url), {
      method: 'POST', headers: { ...headers, 'Content-Type': 'image/png' }, body: new Uint8Array(10 * 1024 ** 2 + 1),
    })
    assert.equal(oversized.status, 413)
    await upload(path, original, { status: 422, bytes: pic.slice(0, 32) })
    await upload(path, original, {
      kind: 'uploaded_pdf', name: 'broken.pdf', mime: 'application/pdf', bytes: new TextEncoder().encode('%PDF-1.7\n%%EOF'), status: 422,
    })
    const oversizedImage = pic.slice()
    new DataView(oversizedImage.buffer).setUint32(16, 8_000_001)
    await upload(path, original, { status: 422, bytes: oversizedImage })
    const jpg = jpeg.encode({ width: 2, height: 2, data: new Uint8Array(16).fill(255) }).data
    await upload(path, original, { name: '검증.jpg', mime: 'image/jpeg', bytes: jpg })
    const truncatedJpeg = new Uint8Array([...jpg.subarray(0,jpg.length - 5),255,217])
    await upload(path, original, { name:'손상.jpg',mime:'image/jpeg',bytes:truncatedJpeg,status:422 })
    const wrongPngCrc = pic.slice()
    wrongPngCrc[wrongPngCrc.length - 1] ^= 1
    await upload(path, original, {name:'손상.png',bytes:wrongPngCrc,status:422})
    const cover = (await upload(path, original)).id
    const inline = (await upload(path, original, { kind: 'inline_image' })).id
    const uploaded = (await upload(path, original, { kind: 'uploaded_pdf', name: '원본.pdf', mime: 'application/pdf', bytes: pdfBytes })).id
    assert.equal((await call(path + '/files/' + cover, 401, { headers: {} })).status, 401)
    await call('/api/files/' + cover, 404)
    await call(base + 'secondary/files/' + cover, 404)
    const assets = await get('/api/admin/files?equipment=test')
    assert.equal(assets.items.find(({ id }) => id === cover).state, 'approved')
    assert.equal(assets.total,new Set(assets.items.map(item=>item.id)).size)
    assert.equal(assets.totalBytes,assets.items.reduce((sum,item)=>sum+item.size,0))
    const entry = await env.DB.prepare('SELECT object_key, sha256 FROM assets WHERE id = ?').bind(cover).first()
    assert.match(entry.object_key, /^equipment\/test\/cover\//)
    assert.match(entry.sha256, /^[a-f0-9]{64}$/)

    await env.DB.prepare("INSERT INTO specification_rows VALUES ('secondary', 0, '복사용 항목', '복사용 값')").run()
    const sourceSpecs = (await get(base + 'secondary')).content.specs
    const document = { key: 'web-fixture', section: 'usage', title: '검증용 웹 문서', source: null, description: null,
      mode: 'web', document: documentFixture(inline), schemaVersion: 1, fileId: null }
    const related = { ...document, key: 'pdf-fixture', section: 'related', title: '검증용 PDF', mode: 'upload',
      document: null, schemaVersion: null, fileId: uploaded }
    const content = {
      coverId: cover, specs: [...sourceSpecs, { label: '검증 항목', value: '검증 단위' }],
      documents: [document, related], videos: [
        { title: '링크 1', source: '검증', description: null, url: 'https://youtu.be/abcdefghijk' },
        { title: '링크 2', source: null, description: '검증', url: 'https://www.youtube.com/watch?v=abcdefghijk' },
      ],
    }
    const invalidDocument = (node) => ({ ...content, documents: [{ ...document, document: { type: 'doc', content: [node] } }] })
    for (const invalid of [
      invalidDocument({ type: 'script' }),
      invalidDocument({ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(100_001) }] }),
      invalidDocument(Array.from({ length: 26 }).reduce((node) => ({ type: 'blockquote', content: [node] }), { type: 'paragraph' })),
      invalidDocument({ type: 'image', attrs: { assetId: inline, alt: '이름', src: 'https://example.test/pixel' } }),
      invalidDocument({ type: 'image', attrs: { assetId: 'cover', alt: '다른 파일 종류' } }),
      invalidDocument({ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:void(0)' } }] }] }),
      { ...content, videos: [{ ...content.videos[0], url: 'https://youtube.com.example.test/watch?v=x' }] },
    ]) await change(path, 400, { ...original, content: invalid })
    const badPhoto = await change(path, 400, { ...original, content: invalidDocument({ type: 'image',
      attrs: { assetId: 'cover', alt: '다른 파일 종류' } }) })
    assert.match(badPhoto.error, /사용방법 문서 1번: 이 장비에 연결된 검증 완료 본문 사진/)
    const badSpec = await change(path, 400, { ...original, content: { ...content,
      specs: [{ label: '', value: '값' }] } })
    assert.match(badSpec.error, /장비 제원 1행/)
    const badVideo = await change(path, 400, { ...original, content: { ...content,
      videos: [{ ...content.videos[0], url: 'https://youtube.com.example.test/watch?v=x' }] } })
    assert.match(badVideo.error, /시연영상 1번: 유튜브 원본 영상 주소/)
    const badPdf = await change(path, 400, { ...original, content: { ...content,
      documents: [document, { ...related, fileId: cover }] } })
    assert.match(badPdf.error, /관련 자료 문서 1번: 직접 첨부 PDF/)
    const missingReferenceDocument = globalThis.structuredClone(document.document)
    missingReferenceDocument.content[1].content.push({ type: 'footnote', attrs: { anchorId: 'missing-anchor' } })
    const badReference = await change(path, 400, { ...original, content: { ...content,
      documents: [{ ...document, document: missingReferenceDocument,
        footnotes: [{ anchor: 'missing-anchor', referenceId: 'missing-reference' }] }, related] } })
    assert.match(badReference.error, /사용방법 문서 1번: 삭제되었거나 사용할 수 없는 각주 참고자료/)

    const saved = await change(path, 200, { ...original, content })
    assert.notEqual(saved.revisionId, original.revisionId)
    let working = await get(path)
    assert.deepEqual(working.content.specs, content.specs)
    assert.deepEqual(working.content.documents.find(({ key }) => key === document.key).document, document.document)
    assert.deepEqual((await get(path + '/preview')).documents.find(({ title }) => title === document.title).imageIds, [inline])
    assert.deepEqual(await get(path + '/preview?version=published').then(({ specs }) => specs), published.specs)
    assert.deepEqual(await get(publicPath), published)
    assert.deepEqual(await (await call('/api/files/cover', 200)).arrayBuffer(), originalCover)
    assert.match((await call(path + '/files/' + uploaded + '?download', 200)).headers.get('content-disposition'), /^attachment/)
    const other = await get(base + 'secondary')
    await change(base + 'secondary', 400, { ...other, content: { ...other.content, coverId: cover } })
    await change(base + 'secondary', 400, { ...other, content: { ...other.content, documents: [document] } })
    assert.deepEqual((await get(base + 'secondary')).content.specs, sourceSpecs)

    const web = working.content.documents.find(({ key }) => key === document.key)
    const anchored = globalThis.structuredClone(web.document)
    anchored.content[1].content.push({ type: 'footnote', attrs: { anchorId: 'fixture-anchor' } })
    await env.DB.batch([
      env.DB.prepare("INSERT INTO reference_documents (id) VALUES ('fixture-reference')"),
      env.DB.prepare("UPDATE content_items SET document_json = ?, generated_asset_id = 'combined' WHERE revision_id = ? AND editor_key = ?")
        .bind(JSON.stringify(anchored), working.revisionId, document.key),
      env.DB.prepare(`INSERT INTO footnotes
        SELECT id, 'fixture-anchor', 'fixture-reference' FROM content_items WHERE revision_id = ? AND editor_key = ?`)
        .bind(working.revisionId, document.key),
    ])
    working = await get(path)
    await change(path, 400, { ...working, content: { ...working.content, documents: [related] } })
    await change(path, 400, { ...working, content: { ...working.content, documents: [document, related] } })
    const replacement = (await upload(path, working, { kind: 'uploaded_pdf', name: '교체.pdf', mime: 'application/pdf', bytes: pdfBytes, status: 200 })).id
    assert.equal(replacement, uploaded)
    const changed = {
      ...working.content, coverId: null, specs: [{ label: '수정 행', value: '수정값' }, ...sourceSpecs].reverse(),
      videos: [...working.content.videos].reverse(),
      documents: working.content.documents.map((row) => row.key === related.key
        ? { ...row, fileId: replacement } : { ...row, title: '수정한 웹 문서' }),
    }
    const competing = await Promise.all([changed, { ...changed, specs: [] }].map((next) =>
      harness.fetch(path, { method: 'PUT', headers, body: JSON.stringify({ ...working, content: next }) })))
    assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409])
    let current = await get(path)
    assert.equal(current.editVersion, working.editVersion + 1)
    assert.equal((await env.DB.prepare('SELECT generated_asset_id FROM content_items WHERE revision_id = ? AND editor_key = ?')
      .bind(current.revisionId, document.key).first()).generated_asset_id, null)
    assert.equal(current.content.coverId, null)
    assert.deepEqual(await env.DB.prepare(`SELECT anchor_id, reference_id FROM footnotes
      JOIN content_items ON content_items.id = content_id WHERE revision_id = ?`).bind(current.revisionId).first(),
    { anchor_id: 'fixture-anchor', reference_id: 'fixture-reference' })
    assert.equal(current.content.videos[0].title, '링크 2')
    assert.equal(current.content.documents.find(({ key }) => key === related.key).fileId, replacement)
    assert.deepEqual(await (await call('/api/files/cover', 200)).arrayBuffer(), originalCover)
    await upload(path, working, { status: 409 })
    await change(path + '/duplicate', 409, expected(working), 'POST')
    await change(path, 200, { ...current, content: { ...current.content, specs: changed.specs } })
    current = await get(path)
    assert.deepEqual(current.content.specs, changed.specs)
    const copy = await change(path + '/duplicate', 201, expected(current), 'POST')
    assert.equal(copy.omitted, 2)
    const copied = await get(base + copy.id)
    assert.equal(copied.publicationId, null)
    assert.equal(copied.coverId, null)
    assert.deepEqual(copied.content.specs, current.content.specs)
    assert.deepEqual(copied.content.videos, current.content.videos)
    assert.equal(copied.content.documents.length, 1)
    assert.equal(copied.content.documents[0].document.content.some((node) => node.type === 'image'), false)
    assert.equal(copied.content.documents[0].document.content[1].content.at(-1).attrs.anchorId, 'fixture-anchor')
    assert.equal((await get(path)).content.documents.length, 2)
    await env.DB.prepare("INSERT INTO reference_documents (id) VALUES ('fixture-reference-2')").run()
    let edited = await change(path, 200, { ...current, content: { ...current.content, footnoteEdits: true,
      documents: current.content.documents.map((row) => row.key === document.key
        ? { ...row, footnotes: [{ anchor: 'fixture-anchor', referenceId: 'fixture-reference-2' }] } : row),
    } })
    current = await get(path)
    assert.equal(edited.editVersion, current.editVersion)
    assert.deepEqual(current.content.documents.find(({ key }) => key === document.key).footnotes,
      [{ anchor: 'fixture-anchor', referenceId: 'fixture-reference-2' }])
    const withoutFootnote = globalThis.structuredClone(current.content.documents.find(({ key }) => key === document.key).document)
    withoutFootnote.content[1].content = withoutFootnote.content[1].content.filter((node) => node.type !== 'footnote')
    edited = await change(path, 200, { ...current, content: { ...current.content, footnoteEdits: true,
      documents: current.content.documents.map((row) => row.key === document.key
        ? { ...row, document: withoutFootnote, footnotes: [] } : row),
    } })
    current = await get(path)
    assert.equal(edited.editVersion, current.editVersion)
    assert.deepEqual(current.content.documents.find(({ key }) => key === document.key).footnotes, [])
    assert.equal((await env.DB.prepare(`SELECT count(*) AS count FROM footnotes f JOIN content_items c ON c.id=f.content_id
      WHERE c.revision_id=?`).bind(current.revisionId).first()).count, 0)
    const restoredDocument = globalThis.structuredClone(withoutFootnote)
    restoredDocument.content[1].content.push({ type: 'footnote', attrs: { anchorId: 'fixture-anchor' } })
    await change(path, 200, { ...current, content: { ...current.content, footnoteEdits: true,
      documents: current.content.documents.map((row) => row.key === document.key
        ? { ...row, document: restoredDocument, footnotes: [{ anchor: 'fixture-anchor', referenceId: 'fixture-reference-2' }] } : row),
    } })
    current = await get(path)
    const removedWithoutList = current.content.documents.map((row) => {
      if (row.key !== document.key) return row
      const { footnotes, ...other } = row
      assert.equal(footnotes.length, 1)
      return { ...other, document: withoutFootnote }
    })
    const rejected = await change(path, 400, { ...current, content: { ...current.content,
      documents: removedWithoutList } })
    assert.match(rejected.error, /사용방법 문서 1번: 본문 각주 표시와 참고자료 연결/)
    assert.equal((await get(path)).editVersion, current.editVersion)
    const stillRejected = await change(path, 400, { ...current, content: { ...current.content, footnoteEdits: true,
      documents: removedWithoutList } })
    assert.match(stillRejected.error, /사용방법 문서 1번: 본문 각주 표시와 참고자료 연결/)
    assert.equal((await get(path)).editVersion, current.editVersion)
    await change(path, 200, { ...current, content: { ...current.content, footnoteEdits: true,
      documents: current.content.documents.map((row) => row.key === document.key
        ? { ...row, document: withoutFootnote, footnotes: [] } : row) } })
    current = await get(path)
    assert.deepEqual(current.content.documents.find(({ key }) => key === document.key).footnotes, [])
    assert.deepEqual(await get(publicPath), published)
    await call('/api/equipment/' + copy.slug, 404)
    await call(path, 401, { headers: { 'Cf-Access-Jwt-Assertion': token({ exp: 1 }) } })
  } finally {
    await close()
  }
})
