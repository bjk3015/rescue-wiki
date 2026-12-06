import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { URL } from 'node:url'

export const photo = await readFile(new URL('./equipment-cover.png', import.meta.url))
export const pdf = await readFile(new URL('./equipment-reference.pdf', import.meta.url))

export async function seedPublicEquipment({ DB, FILES }) {
  const run = (sql, ...args) => DB.prepare(sql).bind(...args).run()
  await run(`INSERT INTO categories (id, parent_id, level, code, name) VALUES
    (901, 1, 2, '099', '검증용 하위 분류'), (902, 901, 3, '098', '검증용 세부 분류')`)
  await run(`INSERT INTO equipment (id, public_slug) VALUES
    ('test', 'fixture-equipment'), ('secondary', 'fixture-secondary'),
    ('private', 'fixture-private'), ('trash', 'fixture-trash')`)

  const assets = [
    ['cover', 'cover', 'image/png', photo, 'approved'],
    ['combined', 'generated_pdf', 'application/pdf', pdf, 'approved'],
    ['related', 'uploaded_pdf', 'application/pdf', pdf, 'approved'],
    ['private-file', 'cover', 'image/png', photo, 'private'],
    ['draft-cover', 'cover', 'image/png', photo, 'approved'],
    ['old-cover', 'cover', 'image/png', photo, 'approved'],
  ]
  for (const [id, kind, mime, bytes, state] of assets) {
    const key = `fixtures/private/${id}`
    await FILES.put(key, bytes)
    await run(`INSERT INTO assets (id, kind, object_key, original_name, media_type, size_bytes, sha256, access_state)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, kind, key, kind.endsWith('_pdf') ? '검증용 자료.pdf' : '검증용 사진.png', mime, Buffer.byteLength(bytes),
    createHash('sha256').update(bytes).digest('hex'), state)
  }

  const revision = async (id, equipment, version, category, name, cover) => {
    await run(`INSERT INTO equipment_revisions
      (id, equipment_id, revision_no, category_id, name, manufacturer, model, service_life_years, cover_asset_id, editor_id)
      VALUES (?, ?, ?, ?, ?, 'Fixture Works', 'QA-Model', 5, ?, 'fixture-admin')`,
    id, equipment, version, category, name, cover)
    await run(`INSERT INTO content_items
      (id, revision_id, section, title, production_mode, generated_asset_id)
      VALUES (?, ?, 'combined', '검증용 통합 자료', 'web', 'combined')`, `${id}-pdf`, id)
  }
  const publish = (id, rev) => run(`INSERT INTO equipment_publications (equipment_id, revision_id) VALUES (?, ?)
    ON CONFLICT (equipment_id) DO UPDATE SET revision_id = excluded.revision_id`, id, rev)

  await revision('old', 'test', 1, 902, 'Archived Fixture', 'old-cover')
  await run("INSERT INTO equipment_aliases VALUES ('old', 'Archive Alias')")
  await publish('test', 'old')
  await revision('current', 'test', 2, 902, '검증용 장비 A', 'cover')
  await run("INSERT INTO equipment_aliases VALUES ('current', 'Demo Alias')")
  await run("INSERT INTO specification_rows VALUES ('current', 2, '테스트 항목 B', '샘플 값 B'), ('current', 1, '테스트 항목 A', '샘플 값 A')")
  const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const usage = {
    type: 'doc',
    content: [
      paragraph('로컬 검증용 문서입니다. 실제 장비 사용법은 포함되어 있지 않습니다.'),
      { type: 'paragraph', content: [{ type: 'text', text: '서식과 링크 안전성 검증', marks: [
        { type: 'bold' }, { type: 'link', attrs: { href: 'javascript:void(0)' } },
      ] }] },
      { type: 'image', attrs: { assetId: 'cover', alt: '연결되지 않은 사진' } },
      { type: 'script', content: [paragraph('허용되지 않은 노드')] },
    ],
  }
  for (const [section, title, content] of [
    ['usage', '검증용 사용 문서', usage],
    ['maintenance', '검증용 점검 문서', { type: 'doc', content: [paragraph('점검 구역의 표시를 확인하는 문장입니다.')] }],
    ['precautions', '검증용 주의 문서', { type: 'doc', content: [paragraph('테스트 데이터는 현장 운용에 사용하지 않습니다.')] }],
  ]) {
    await run(`INSERT INTO content_items
      (id, revision_id, section, title, production_mode, document_json, document_schema_version, generated_asset_id)
      VALUES (?, 'current', ?, ?, 'web', ?, 1, 'combined')`, section, section, title, JSON.stringify(content))
  }
  await run(`INSERT INTO content_items
    (id, revision_id, section, title, source, description, production_mode, uploaded_asset_id)
    VALUES ('related', 'current', 'related', '검증용 참고 PDF', '로컬 테스트 자료', '자료 연결 확인용', 'upload', 'related')`)
  await run(`INSERT INTO video_links VALUES
    ('current', 0, '검증용 외부 영상 링크', 'YouTube', '원본 링크 표시 확인용', 'https://www.youtube.com/watch?v=fixture'),
    ('current', 1, '차단 대상', NULL, NULL, 'https://www.youtube.com.example.test/watch?v=fixture')`)
  await publish('test', 'current')
  await revision('draft', 'test', 3, 902, 'Draft Fixture', 'draft-cover')
  await run("INSERT INTO equipment_aliases VALUES ('draft', 'Draft Alias')")
  await revision('secondary', 'secondary', 1, 1, '검증용 장비 B', null)
  await publish('secondary', 'secondary')
  await revision('private', 'private', 1, 1, 'Private Fixture', null)
  await publish('private', 'private')
  await run("DELETE FROM equipment_publications WHERE equipment_id = 'private'")
  await revision('trash', 'trash', 1, 1, 'Trash Fixture', null)
  await publish('trash', 'trash')
  await run("UPDATE equipment SET deleted_at = CURRENT_TIMESTAMP WHERE id = 'trash'")
}
