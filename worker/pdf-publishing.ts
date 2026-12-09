import { equipmentAddress } from '../shared/equipment-qr'
import { contentLabels, type ContentNode } from '../shared/content-document'
import { pdfName, type PdfReview } from '../shared/pdf'
import { referencePath } from '../shared/reference'
import { youtubeUrl } from '../shared/public-equipment'
import { equipmentDetail, matchesEdit, problem, reviewFilesMatch } from './admin-data'
import type { Env } from './admin'
import { inspectDocument } from './content-document'
import { checkedPdf } from './pdf-validation'
import { json } from './public-equipment'
import { sha256 } from './references'
import { base64, escapeHtml, linkedSource, printContext, printDocument, printImage, sectionOrder } from './print-layout'
import { combinePdf, maxGeneratedBytes, numberPages, type PdfPart } from './merge-pdf'
import { browserPrint, type PrintPage, type WithPrinter } from './browser-print'

interface ExpectedEdit { revisionId: string; editVersion: number; publicationId?: string | null; reviewId?: string }
interface FileInput { id: string; key: string; size: number; hash: string; mime: string; state: string; kind: string }
interface Item {
  id: string; title: string; section: keyof typeof contentLabels; source: string | null; description: string | null;
  document: string | null; schemaVersion: number | null; uploadId: string | null; images: string
}
interface Reference { contentId: string; anchor: string; id: string; title: string | null }
interface Generated { contentId: string; title: string; bytes: Uint8Array<ArrayBuffer>; pages: number }
interface ReadyJob extends Omit<PdfReview, 'files'> { expiresAt: number }
const revisionMask = `SELECT r.id FROM equipment_revisions r JOIN equipment e ON e.id = r.equipment_id
  WHERE r.id = ?6 AND r.equipment_id = ?7 AND r.edit_version = ?8 AND r.sealed_at IS NULL AND e.deleted_at IS NULL
  AND (SELECT revision_id FROM equipment_publications WHERE equipment_id = e.id) IS ?9`
const activeRevision = revisionMask.replaceAll(/\?\d/g, '?')
const referenceSnapshot = `(SELECT json_group_array(json_array(reference_id, version_id)) FROM (
  SELECT reference_id, version_id FROM revision_pdf_references WHERE revision_id = r.id ORDER BY reference_id
))`
const jobColumns = `j.id, j.revision_id AS revisionId, j.edit_version AS editVersion, j.publication_id AS publicationId,
  j.state, j.error, j.expires_at AS expiresAt`
const linkedInputs = `SELECT cover_asset_id AS id FROM equipment_revisions WHERE id = ?1
  UNION SELECT uploaded_asset_id FROM content_items WHERE revision_id = ?1
  UNION SELECT i.asset_id FROM content_images i JOIN content_items c ON c.id = i.content_id WHERE c.revision_id = ?1
  UNION SELECT v.asset_id FROM public_reference_versions v JOIN revision_pdf_references n ON n.version_id=v.id WHERE n.revision_id=?1`
const assetColumns = 'a.id, a.object_key AS key, a.size_bytes AS size, a.sha256 AS hash, a.media_type AS mime, a.access_state AS state, a.kind'
const maxImageBytes = 12 * 1024 ** 2
const layoutVersion = 2
const maxMergeInput = 24 * 1024 ** 2
const conflict = () => problem(409, '수정본, 현재 공개본 또는 참고자료가 변경되었습니다. 최신 저장본을 다시 검토하세요.')

async function fileBytes(bucket: R2Bucket, asset: FileInput) {
  const object = await bucket.get(asset.key)
  if (!object || object.size !== asset.size) {
    await object?.body.cancel()
    throw new Error('수정본에 연결된 파일의 저장 상태를 확인하세요.')
  }
  const checksum = object.checksums.toJSON().sha256
  if (checksum && checksum !== asset.hash) {
    await object.body.cancel()
    throw new Error('수정본에 연결된 파일의 체크섬이 일치하지 않습니다.')
  }
  const bytes = new Uint8Array(await object.arrayBuffer())
  if (!checksum && await sha256(bytes) !== asset.hash) throw new Error('수정본에 연결된 파일의 체크섬이 일치하지 않습니다.')
  return bytes
}

async function checkObjects(bucket: R2Bucket, assets: FileInput[]) {
  for (const asset of assets) {
    if (asset.state !== 'approved') throw new Error('대표사진, 본문 사진, 업로드 PDF와 참고자료의 공개 승인을 확인하세요.')
    const object = await bucket.head(asset.key)
    if (!object || object.size !== asset.size || (object.checksums.toJSON().sha256 && object.checksums.toJSON().sha256 !== asset.hash))
      throw new Error('연결된 파일의 R2 저장 상태를 확인하세요.')
  }
}

function metadata(value: { source: string | null; description: string | null }) {
  return `${value.source ? `<p class="metadata">출처 ${escapeHtml(value.source)}</p>` : ''}${value.description ? `<p>${escapeHtml(value.description)}</p>` : ''}`
}

async function loadInputs(db: D1DatabaseSession, revision: string) {
  const [specs, docs, videos, assets, refs] = await db.batch([
    db.prepare('SELECT label,value FROM specification_rows WHERE revision_id=? ORDER BY position').bind(revision),
    db.prepare(`SELECT id,title,section,source,description,document_json AS document,document_schema_version AS schemaVersion,
      uploaded_asset_id AS uploadId,(SELECT json_group_array(asset_id) FROM content_images WHERE content_id=c.id) AS images
      FROM content_items c WHERE revision_id=? AND section<>'combined' ORDER BY position`).bind(revision),
    db.prepare('SELECT title,source,description,url FROM video_links WHERE revision_id=? ORDER BY position').bind(revision),
    db.prepare(`SELECT ${assetColumns} FROM assets a WHERE a.id IN (${linkedInputs})`).bind(revision),
    db.prepare(`SELECT f.content_id AS contentId,f.anchor_id AS anchor,f.reference_id AS id,v.title
      FROM footnotes f JOIN content_items c ON c.id=f.content_id LEFT JOIN public_reference_versions v ON v.reference_id=f.reference_id
      WHERE c.revision_id=? ORDER BY c.section,c.position,f.anchor_id`).bind(revision),
  ])
  const documents = (docs.results as Item[]).sort((a, b) => sectionOrder.indexOf(a.section) - sectionOrder.indexOf(b.section))
  const references = refs.results as Reference[]
  if (references.some(({ title }) => !title)) throw new Error('공개 승인되지 않은 각주 참고자료가 있습니다.')
  if (documents.filter(({ uploadId }) => !uploadId).length > 12) throw new Error('웹 작성 PDF는 한 수정본에서 12개까지 생성할 수 있습니다.')
  return { specs: specs.results as { label: string; value: string }[], documents,
    videos: videos.results as { title: string; source: string | null; description: string | null; url: string }[],
    assets: assets.results as FileInput[], references }
}

async function preparePrint(env: Env, item: NonNullable<Awaited<ReturnType<typeof equipmentDetail>>>,
  inputs: Awaited<ReturnType<typeof loadInputs>>) {
  const { assets, documents } = inputs
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]))
  const photos = assets.filter(({ kind }) => kind === 'cover' || kind === 'inline_image')
  if (photos.reduce((sum, photo) => sum + photo.size, 0) > maxImageBytes) throw new Error('대표사진과 본문 사진의 합계가 12 MiB를 초과했습니다.')
  const uploadBytes = documents.reduce((sum, entry) => sum + (assetMap.get(entry.uploadId ?? '')?.size ?? 0), 0)
  if (uploadBytes >= maxMergeInput) throw new Error('통합할 업로드 PDF의 합계가 처리 한도인 24 MiB에 도달했습니다.')
  const images = new Map<string, string>()
  for (const image of photos) images.set(image.id, `data:${image.mime};base64,${base64(await fileBytes(env.FILES, image))}`)
  const [response,logo] = await Promise.all([
    env.ASSETS.fetch(new Request('https://assets.invalid/pdf-assets/print.woff2')),
    env.ASSETS.fetch(new Request('https://assets.invalid/brand/rescue-wiki.png')),
  ])
  if (!response.ok || !response.headers.get('Content-Type')?.includes('woff2')) throw new Error('한글 인쇄 글꼴을 찾을 수 없습니다.')
  if (!logo.ok || !logo.headers.get('Content-Type')?.includes('image/png')) throw new Error('인쇄 로고를 찾을 수 없습니다.')
  const layout = printContext(item, env.PUBLIC_SITE_ORIGIN, base64(new Uint8Array(await response.arrayBuffer())),
    env.DEPLOYMENT_MODE === 'staging', base64(new Uint8Array(await logo.arrayBuffer())))
  const originals = new Map<string,Uint8Array<ArrayBuffer>>()
  for (const {uploadId} of documents) {
    if (!uploadId || originals.has(uploadId)) continue
    const asset = assetMap.get(uploadId)
    if (!asset) throw new Error('업로드 PDF 연결을 확인하세요.')
    originals.set(uploadId,await fileBytes(env.FILES,asset))
  }
  return {images,layout,originals,uploadBytes}
}

async function renderFiles(print: PrintPage, item: NonNullable<Awaited<ReturnType<typeof equipmentDetail>>>,
  inputs: Awaited<ReturnType<typeof loadInputs>>, prepared: Awaited<ReturnType<typeof preparePrint>>, combinedId: string) {
  const {documents,references,specs,videos} = inputs
  const {images,layout,originals,uploadBytes} = prepared
  async function render(title: string, body: string) {
    const bytes = await print({ html: layout.template(title, body), footer: layout.footer })
    return bytes
  }
  const cover = item.coverId && images.get(item.coverId)
  const basic = `<h2>장비 기본정보</h2>${cover ? printImage(cover, '대표사진', true) : ''}
    <p>분류 ${escapeHtml(item.categoryLabel)} · ${escapeHtml(item.categoryCode)}</p>
    ${item.serviceLife === null ? '' : `<p>내용연수 ${item.serviceLife}년</p>`}
    <h2>장비 제원</h2>${specs.length ? `<table><thead><tr><th>항목</th><th>제원</th></tr></thead><tbody>
    ${specs.map((row) => `<tr><th>${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`).join('')}</tbody></table>` : '<p>등록된 제원이 없습니다.</p>'}`
  const parts: PdfPart[] = []
  const continuous = [basic]
  const generated: Generated[] = []
  for (const section of [...sectionOrder.slice(0, 3), 'videos', 'related']) {
    if (section === 'videos' && videos.length) {
      const body = videos.flatMap((video) => {
        const url = youtubeUrl(video.url)
        return url ? [`<div class="source">${linkedSource({ title: video.title, url })}${metadata(video)}</div>`] : []
      }).join('')
      if (body) continuous.push(`<h2>시연영상 정보</h2>${body}`)
    }
    const rows = documents.filter((entry) => entry.section === section)
    if (rows.length) continuous.push(`<h2>${contentLabels[section as keyof typeof contentLabels]}</h2>`)
    for (const entry of rows) {
      if (entry.uploadId) {
        const original = originals.get(entry.uploadId)
        if (!original) throw new Error('업로드 PDF 연결을 확인하세요.')
        continuous.push(`<div class="source"><h3>${escapeHtml(entry.title)}</h3>${metadata(entry)}<p>원본 PDF는 통합본 끝의 첨부 자료에서 확인할 수 있습니다.</p></div>`)
        parts.push({ bytes: original })
        continue
      }
      const document: ContentNode = JSON.parse(entry.document ?? 'null')
      const inspection = entry.schemaVersion === 1 && inspectDocument(document)
      if (!inspection) throw new Error('지원하지 않는 문서 형식이 있습니다. 편집기에서 문서를 확인하세요.')
      const linked = new Map<string, string>()
      for (const id of JSON.parse(entry.images) as string[]) {
        const uri = images.get(id)
        if (uri) linked.set(id, uri)
      }
      const notes = new Map(references.filter((note) => note.contentId === entry.id).map((note) => [note.anchor,
        { title: note.title!, url: new URL(referencePath(note.id), layout.origin).href }]))
      if (notes.size !== inspection.anchors.size || [...inspection.anchors].some((anchor) => !notes.has(anchor)))
        throw new Error('본문 각주 앵커와 참고자료 연결을 확인하세요.')
      const body = `${metadata(entry)}${printDocument(document, linked, notes)}`
      continuous.push(`<h3>${escapeHtml(entry.title)}</h3>${body}`)
      const bytes = await render(contentLabels[entry.section], `<h2>${escapeHtml(entry.title)}</h2>${body}`)
      const individual = await checkedPdf(bytes)
      const numbered = await numberPages(individual)
      generated.push({ contentId: entry.id, title: entry.title, bytes: numbered, pages: individual.getPageCount() })
    }
  }
  const unique = [...new Map(references.map((note) => [note.id, note])).values()]
  const credits = documents.filter((entry) => entry.source).map((entry) => `<li>${escapeHtml(entry.title)} · ${escapeHtml(entry.source)}</li>`)
  const citations = unique.map((note) => `<li class="source">${linkedSource({ title: note.title!, url: new URL(referencePath(note.id), layout.origin).href })}</li>`)
  if (credits.length || citations.length) continuous.push(`<h2>출처 및 참고자료</h2><ul>${[...credits, ...citations].join('')}</ul>`)
  const combinedBody = await render('전체 장비정보', continuous.join(''))
  if (combinedBody.length + uploadBytes > maxMergeInput) throw new Error('통합할 PDF의 합계가 24 MiB를 초과했습니다.')
  parts.unshift({ bytes: combinedBody, printed: true })
  const {bytes,pages} = await combinePdf(parts)
  const total = generated.reduce((sum, file) => sum + file.bytes.length, bytes.length)
  if (total > maxGeneratedBytes) throw new Error('개별 및 통합 PDF의 저장 용량 합계가 24 MiB를 초과했습니다.')
  return [...generated, { contentId: combinedId, title: '전체 장비정보', bytes, pages }]
}

async function completeGeneration(db: D1DatabaseSession, env: Env, item: NonNullable<Awaited<ReturnType<typeof equipmentDetail>>>,
  jobId: string, combinedId: string, files: Generated[], browserMs: number) {
  const artifacts = []
  for (const file of files) {
    const id = crypto.randomUUID()
    const key = `equipment/${item.id}/pdf/generated/${id}.pdf`
    const hash = await sha256(file.bytes)
    await db.batch([
      db.prepare(`INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256)
        VALUES (?,'generated_pdf',?,?,'application/pdf',?,?)`).bind(id, key, pdfName(item.name, item.model, file.title), file.bytes.length, hash),
      db.prepare('INSERT INTO equipment_assets(asset_id,equipment_id,cleanup_candidate_at) VALUES (?,?,CURRENT_TIMESTAMP)').bind(id, item.id),
      db.prepare('INSERT INTO pdf_generated_files(asset_id,job_id,content_id,page_count) VALUES (?,?,?,?)').bind(id, jobId, file.contentId, file.pages),
    ])
    const stored = await env.FILES.put(key, file.bytes, { sha256: hash, httpMetadata: { contentType: 'application/pdf' } })
    if (stored.size !== file.bytes.length || stored.checksums.toJSON().sha256 !== hash) throw new Error('생성 파일의 저장 및 체크섬 검증에 실패했습니다.')
    artifacts.push({ id, contentId: file.contentId })
  }
  const guard = `EXISTS (SELECT 1 FROM pdf_generation_jobs WHERE id = ? AND state='ready')`
  const list = JSON.stringify(artifacts)
  const [ready] = await db.batch([
    db.prepare(`UPDATE pdf_generation_jobs AS j SET state='ready',finished_at=?,browser_ms=?
      WHERE j.id=? AND j.state='running' AND j.expires_at >= ? AND EXISTS (
        SELECT 1 FROM equipment_revisions r WHERE r.id IN (${activeRevision}) AND j.reference_snapshot=${referenceSnapshot}
      )`).bind(Date.now(), browserMs, jobId, Date.now(), item.revisionId, item.id, item.editVersion, item.publicationId),
    db.prepare(`UPDATE assets SET access_state='approved' WHERE id IN (SELECT value ->> '$.id' FROM json_each(?)) AND ${guard}`).bind(list, jobId),
    db.prepare(`UPDATE equipment_assets SET verified_at=CURRENT_TIMESTAMP,cleanup_candidate_at=NULL
      WHERE asset_id IN (SELECT value ->> '$.id' FROM json_each(?)) AND ${guard}`).bind(list, jobId),
    db.prepare(`INSERT INTO content_items(id,revision_id,section,position,title,production_mode,generated_asset_id)
      SELECT ?,?,'combined',0,'전체 장비정보','web',value ->> '$.id' FROM json_each(?)
      WHERE value ->> '$.contentId'=? AND ${guard}
      ON CONFLICT(revision_id,section,position) DO UPDATE SET generated_asset_id=excluded.generated_asset_id`).bind(combinedId, item.revisionId, list, combinedId, jobId),
    db.prepare(`UPDATE content_items SET generated_asset_id=(SELECT value ->> '$.id' FROM json_each(?1) WHERE value ->> '$.contentId'=content_items.id)
      WHERE revision_id=?2 AND id IN (SELECT value ->> '$.contentId' FROM json_each(?1)) AND ${guard}`).bind(list, item.revisionId, jobId),
  ])
  return Boolean(ready.meta.changes)
}

async function status(db: D1DatabaseSession, id: string, expected?: ExpectedEdit) {
  const item = await equipmentDetail(db, id)
  if (!item) return problem(404, '장비를 찾을 수 없습니다.')
  if (expected && !matchesEdit(item, expected)) return conflict()
  if (!item.draftId) return json(null)
  const job = await db.prepare(`SELECT ${jobColumns} FROM pdf_generation_jobs j JOIN equipment_revisions r ON r.id=j.revision_id
    WHERE j.revision_id=? AND j.edit_version=? AND j.publication_id IS ?
    AND j.layout_version=${layoutVersion} AND (j.state<>'ready' OR j.reference_snapshot=${referenceSnapshot}) ORDER BY j.started_at DESC LIMIT 1`).bind(item.revisionId, item.editVersion, item.publicationId).first<ReadyJob>()
  if (!job) return json(null)
  if (job.state === 'running' && job.expiresAt < Date.now()) return json({ ...job, state: 'failed', error: 'PDF 생성 시간이 초과되었습니다.', files: [] })
  const files = job.state === 'ready' ? (await db.prepare(`SELECT c.generated_asset_id AS id,c.title,g.page_count AS pages,c.section='combined' AS combined
    FROM pdf_generated_files g JOIN content_items c ON c.id=g.content_id AND c.generated_asset_id=g.asset_id
    WHERE g.job_id=? ORDER BY combined DESC,c.section,c.position`).bind(job.id).all()).results : []
  return json({ ...job, files })
}

export function pdfPublishing(withPrinter: WithPrinter = browserPrint) {
  return {
    status,
    async generate(db: D1DatabaseSession, env: Env, id: string, expected: ExpectedEdit) {
      const item = await equipmentDetail(db, id)
      const address = equipmentAddress(env.PUBLIC_SITE_ORIGIN, 'check')
      if (address.test && !(env.DEPLOYMENT_MODE === 'local' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.ADMIN_ORIGIN ?? ''))) return problem(409,'게시용 HTTPS 서비스 주소를 먼저 설정하세요.')
      if (!item || !item.draftId || !matchesEdit(item, expected) || expected.publicationId !== item.publicationId) return conflict()
      const reusable = await db.prepare(`SELECT j.id FROM pdf_generation_jobs j JOIN equipment_revisions r ON r.id=j.revision_id
        JOIN publishable_equipment_revisions p ON p.id=r.id
        WHERE r.id IN (${activeRevision}) AND j.edit_version=r.edit_version AND j.publication_id IS ?
        AND j.state='ready' AND j.layout_version=${layoutVersion} AND j.reference_snapshot=${referenceSnapshot} AND ${reviewFilesMatch} AND j.service_origin=?
        ORDER BY j.started_at DESC LIMIT 1`).bind(item.revisionId, item.id, item.editVersion, item.publicationId, item.publicationId, address.origin).first<string>('id')
      if (reusable) {
        const stored = await db.prepare(`SELECT ${assetColumns} FROM assets a WHERE a.id IN (${linkedInputs}
          UNION SELECT asset_id FROM pdf_generated_files WHERE job_id=?2)`).bind(item.revisionId, reusable).all<FileInput>()
        try {
          await checkObjects(env.FILES, stored.results)
          return status(db, id, expected)
        } catch { /* A missing output can be regenerated after the input files are checked. */ }
      }
      const existing = await db.prepare(`SELECT 1 FROM pdf_generation_jobs WHERE revision_id=? AND edit_version=?
        AND publication_id IS ? AND state='running' AND expires_at >= ?`).bind(item.revisionId, item.editVersion, item.publicationId, Date.now()).first()
      if (existing) return status(db, id, expected)
      try {
        const inputs = await loadInputs(db, item.revisionId)
        await checkObjects(env.FILES, inputs.assets)
      } catch (error) { return problem(422, error instanceof Error ? error.message : '필수 자료와 파일 승인 상태를 확인하세요.') }
      const now = Date.now()
      const jobId = crypto.randomUUID()
      const started = await db.prepare(`INSERT INTO pdf_generation_jobs(id,revision_id,edit_version,publication_id,reference_snapshot,state,started_at,expires_at,service_origin,layout_version)
        SELECT ?1,r.id,r.edit_version,?2,${referenceSnapshot},'running',?3,?4,?10,${layoutVersion} FROM equipment_revisions r
        WHERE r.id IN (${revisionMask})
          AND NOT EXISTS (SELECT 1 FROM pdf_generation_jobs WHERE state='running' AND expires_at >= ?3)
          AND NOT EXISTS (SELECT 1 FROM pdf_generation_jobs WHERE started_at > ?3 - 21000)
          AND (SELECT coalesce(sum(CASE WHEN finished_at IS NULL THEN 60000 ELSE browser_ms END),0)
            FROM pdf_generation_jobs WHERE started_at >= ?5) <= 420000`)
        .bind(jobId, item.publicationId, now, now + 90_000, now - now % 86_400_000,
          item.revisionId, item.id, item.editVersion, item.publicationId,address.origin).run()
      if (!started.meta.changes) return problem(429, '다른 PDF 생성이 진행 중이거나 생성 간격 또는 일일 사용 한도에 도달했습니다.')
      let browserMs = 0
      try {
        // Read again after reserving the version and its reference snapshot.
        const inputs = await loadInputs(db, item.revisionId)
        if (inputs.assets.some(asset=>asset.state!=='approved')) throw new Error('공개 승인된 파일을 확인하세요.')
        const prepared = await preparePrint(env,item,inputs)
        const combinedId = await db.prepare(`SELECT id FROM content_items WHERE revision_id=? AND section='combined'`).bind(item.revisionId).first<string>('id') ?? crypto.randomUUID()
        const generated = await withPrinter(env.BROWSER, (print) => renderFiles(print,item,inputs,prepared,combinedId), (ms) => { browserMs = ms })
        if (await completeGeneration(db, env, item, jobId, combinedId, generated, browserMs)) {
          console.info('pdf_generation_ready', {jobId, elapsedMs:Date.now()-now, browserMs, files:generated.length})
          return status(db, id, expected)
        }
        throw new Error('PDF 생성 중 수정본 또는 공개 참고자료가 변경되었습니다.')
      } catch (error) {
        console.error('PDF generation failed', jobId, error)
        const message = error instanceof Error && /[가-힣]/.test(error.message) ? error.message : 'PDF 생성에 실패했습니다. 생성 서비스와 저장 용량을 확인한 뒤 다시 시도하세요.'
        await db.prepare(`UPDATE pdf_generation_jobs SET state='failed',finished_at=?,browser_ms=?,error=? WHERE id=? AND state='running'`)
          .bind(Date.now(), browserMs, message, jobId).run()
        return problem(422, message)
      }
    },
    async publish(db: D1DatabaseSession, env: Env, id: string, expected: ExpectedEdit, expiresAt: number) {
      if (!expected.reviewId || !(expected.publicationId === null || typeof expected.publicationId === 'string'))
        return problem(409, '통합 PDF를 생성하고 현재 수정본을 검토한 뒤 게시하세요.')
      const address = equipmentAddress(env.PUBLIC_SITE_ORIGIN, 'check')
      if (address.test && !(env.DEPLOYMENT_MODE === 'local' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.ADMIN_ORIGIN ?? ''))) return problem(409,'게시용 HTTPS 서비스 주소를 먼저 설정하세요.')
      const args = [expected.revisionId, id, expected.editVersion, expected.publicationId]
      const guard = `r.id IN (${activeRevision}) AND j.id=? AND j.state='ready' AND j.layout_version=${layoutVersion} AND j.edit_version=r.edit_version
        AND j.publication_id IS ? AND j.service_origin=? AND j.reference_snapshot=${referenceSnapshot} AND ${reviewFilesMatch}
        AND EXISTS (SELECT 1 FROM publishable_equipment_revisions p WHERE p.id=r.id)`
      const bindings = [...args, expected.reviewId, expected.publicationId,address.origin]
      if (!await db.prepare(`SELECT 1 FROM pdf_generation_jobs j JOIN equipment_revisions r ON r.id=j.revision_id WHERE ${guard}`).bind(...bindings).first()) return conflict()
      const files = await db.prepare(`SELECT ${assetColumns} FROM assets a WHERE a.id IN (${linkedInputs}
        UNION SELECT asset_id FROM pdf_generated_files WHERE job_id=?2)`).bind(expected.revisionId, expected.reviewId).all<FileInput>()
      try { await checkObjects(env.FILES, files.results) }
      catch { return problem(422, '게시할 파일의 공개 승인 및 저장 상태를 확인하세요.') }
      if (expiresAt <= Math.floor(Date.now() / 1000)) return problem(401, '관리자 세션이 만료되었습니다.')
      const result = await db.prepare(`INSERT INTO equipment_publications(equipment_id,revision_id,published_at)
        SELECT r.equipment_id,r.id,CURRENT_TIMESTAMP FROM equipment_revisions r JOIN pdf_generation_jobs j ON j.revision_id=r.id
        WHERE ${guard} AND unixepoch() < ?
        ON CONFLICT(equipment_id) DO UPDATE SET revision_id=excluded.revision_id,published_at=excluded.published_at`)
        .bind(...bindings, expiresAt).run()
      return result.meta.changes ? json({ ok: true }) : conflict()
    },
  }
}
