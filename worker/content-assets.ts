import { quotaParams, uploadQuota, uploadQuotaGuard, type UsageEnv } from './usage'
import { decode as decodeJpeg } from 'jpeg-js'
import { validateBaselineJpeg } from './jpeg-validation'
import { sha256 } from './sha256'
import { decode as decodePng } from 'fast-png'
import { checkedPdf, maxUploadPdfBytes } from './pdf-validation'
import { problem, equipmentDetail } from './admin-data'
import { json } from './public-equipment'
import type { UploadKind } from '../shared/content-document'

const paths: Record<UploadKind, string> = { cover: 'cover', inline_image: 'inline', uploaded_pdf: 'pdf/uploaded' }
const maxPixels = 8_000_000
export const uploadValidationVersion = 1
const formats = {
  'image/jpeg': { suffix: /\.jpe?g$/i, ext: 'jpg', limit: 10 * 1024 ** 2 },
  'image/png': { suffix: /\.png$/i, ext: 'png', limit: 10 * 1024 ** 2 },
  'application/pdf': { suffix: /\.pdf$/i, ext: 'pdf', limit: maxUploadPdfBytes },
}

export async function readBytes(request: Request, limit: number) {
  // Let requests just over the limit finish sending so the client can read the 413.
  // Discard overflow bytes and stop reading if the sender continues past the grace range.
  const stopAt = limit + 64 * 1024
  const declared = Number(request.headers.get('content-length'))
  if (!request.body || declared > stopAt) return null
  const buffer = Number.isSafeInteger(declared) && declared > 0 && declared <= limit
    ? new Uint8Array(declared) : undefined
  const reader = request.body.getReader()
  const chunks = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    const offset = length
    length += value.length
    if (length > stopAt) {
      await reader.cancel()
      return null
    }
    if (buffer && length <= buffer.length) buffer.set(value, offset)
    else if (length <= limit) {
      if (buffer && offset <= buffer.length && !chunks.length) chunks.push(buffer.subarray(0, offset))
      chunks.push(value)
    }
  }
  if (length > limit) return null
  if (buffer && length === buffer.length) return buffer
  if (buffer && length < buffer.length) return buffer.slice(0, length)
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}

const pngCrcTable = Uint32Array.from({length:256}, (_,index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

function pngChunkCrc(bytes: Uint8Array, start: number, end: number) {
  let crc = 0xffffffff
  for (let i = start; i < end; i++) crc = (crc >>> 8) ^ pngCrcTable[(crc ^ bytes[i]) & 255]
  return (crc ^ 0xffffffff) >>> 0
}

// Only simple, non-indexed canvas PNGs use streaming validation without a second raster pass.
const canvasChunks = new Map([[0x73524742,1],[0x67414d41,4],[0x6348524d,32],[0x70485973,9]])

async function validPng(bytes: Uint8Array<ArrayBuffer>) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10]
  if (bytes.length < 45 || !signature.every((byte, i) => bytes[i] === byte)) return false
  const view = new DataView(bytes.buffer)
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return false
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (!width || !height || width * height > maxPixels || bytes[24] > 8 || bytes[28] !== 0) return false
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[bytes[25]]
  if (!channels) return false
  if (bytes[26] !== 0 || bytes[27] !== 0) return false
  const stride = 1 + Math.ceil(width * channels * bytes[24] / 8)
  const expected = height * stride
  let canvasProfile = bytes[24] === 8 && (bytes[25] === 2 || bytes[25] === 6)
  let dataEnded = false
  const data = []
  let ended = false
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset)
    const end = offset + length + 12
    const type = view.getUint32(offset + 4)
    if (end > bytes.length || pngChunkCrc(bytes,offset+4,end-4) !== view.getUint32(end-4)) return false
    if (type === 0x49484452 && offset !== 8) return false
    if (type === 0x49444154) {
      if (dataEnded) return false
      data.push(bytes.subarray(offset + 8, end - 4))
    } else {
      dataEnded ||= data.length > 0
      if (type !== 0x49484452 && type !== 0x49454e44 && canvasChunks.get(type) !== length) canvasProfile = false
    }
    if (type === 0x49454e44) {
      if (length || end !== bytes.length) return false
      ended = true
    }
    // Reject compressed metadata and animation to keep decoding bounded.
    if ([0x69434350, 0x7a545874, 0x69545874, 0x6163544c].includes(type)) return false
    offset = end
  }
  if (!ended || !data.length) return false
  const reader = new Blob(data).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (canvasProfile) {
      const first = (stride - size % stride) % stride
      for (let filter = first; filter < value.length; filter += stride) {
        if (value[filter] > 4) { await reader.cancel(); return false }
      }
    }
    size += value.length
    if (size > expected) {
      await reader.cancel()
      return false
    }
  }
  if (size !== expected) return false
  if (canvasProfile) return true
  const raster = decodePng(bytes, { checkCrc: true })
  return raster.width === width && raster.height === height
}

export async function verifyUpload(bytes: Uint8Array<ArrayBuffer>, mime: keyof typeof formats) {
  try {
    if (mime === 'image/png') return await validPng(bytes)
    if (mime === 'image/jpeg') {
      if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return false
      const baseline = validateBaselineJpeg(bytes,maxPixels)
      if (baseline !== undefined) return baseline
      const image = decodeJpeg(bytes, { useTArray: true, formatAsRGBA:false, tolerantDecoding: false, maxResolutionInMP: maxPixels / 1_000_000, maxMemoryUsageInMB: 60 })
      return image.width > 0 && image.height > 0 && image.width * image.height <= maxPixels
    }
    await checkedPdf(bytes)
    return true
  } catch {
    return false
  }
}

async function expectedRevision(db: D1DatabaseSession, id: string, params: URLSearchParams) {
  const item = await equipmentDetail(db, id)
  return item && item.revisionId === params.get('revisionId')
    && String(item.editVersion) === params.get('editVersion') ? item : null
}

const revisionGuard = `EXISTS (SELECT 1 FROM equipment_revisions r JOIN equipment e ON e.id = r.equipment_id
  WHERE r.id = ? AND r.edit_version = ? AND e.id = ? AND e.deleted_at IS NULL AND r.id = coalesce(
    (SELECT id FROM equipment_revisions WHERE equipment_id = e.id AND sealed_at IS NULL),
    (SELECT revision_id FROM equipment_publications WHERE equipment_id = e.id),
    (SELECT id FROM equipment_revisions WHERE equipment_id = e.id ORDER BY revision_no DESC LIMIT 1)))`

export async function uploadAsset(db: D1DatabaseSession, bucket: R2Bucket, request: Request, id: string, params: URLSearchParams, usageEnv: UsageEnv = {}) {
  const item = await expectedRevision(db, id, params)
  if (!item) return problem(409, '최신 수정본과 편집 버전을 확인하세요.')
  const kind = params.get('kind') as UploadKind
  const name = params.get('name') ?? ''
  const mime = request.headers.get('content-type') as keyof typeof formats
  if (!Object.hasOwn(paths, kind) || !Object.hasOwn(formats, mime) || !name || name.length > 255
    || (/[/\\]/.test(name) || [...name].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) || (kind === 'uploaded_pdf') !== (mime === 'application/pdf')
    || !formats[mime].suffix.test(name)) return problem(415, '파일 확장자와 유형을 확인하세요. JPG, PNG 또는 PDF를 사용할 수 있습니다.')
  const format = formats[mime]
  const bytes = await readBytes(request, format.limit)
  if (!bytes) return problem(413, '파일 크기 제한을 초과했습니다. 사진은 10 MiB, PDF는 25 MiB까지 등록할 수 있습니다.')
  const hash = await sha256(bytes)
  const guard = [item.revisionId, item.editVersion, id]
  const matchingUpload = `SELECT a.id,a.object_key AS key,a.access_state AS state FROM assets a
    JOIN equipment_assets ea ON ea.asset_id=a.id WHERE ea.equipment_id=? AND a.kind=? AND a.sha256=?
    AND a.media_type=? AND a.validation_version=? AND a.access_state IN ('pending','private','approved')
    ORDER BY a.access_state='pending', a.created_at LIMIT 1`
  const identity = [id,kind,hash,mime,uploadValidationVersion]
  const existing = () => db.prepare(matchingUpload).bind(...identity).first<{id:string;key:string;state:string}>()
  let asset = await existing()
  if (!asset) {
    const validated = mime === 'application/pdf' && await db.prepare(`SELECT 1 FROM assets
      WHERE media_type=? AND sha256=? AND validation_version=? AND access_state IN ('private','approved') LIMIT 1`)
      .bind(mime,hash,uploadValidationVersion).first()
    if (!validated && !await verifyUpload(bytes, mime))
      return problem(422, '파일 내용을 읽을 수 없거나 페이지·해상도 한도를 초과했습니다. 능동 동작과 첨부 파일이 있는 PDF는 등록할 수 없습니다.')
    const assetId = crypto.randomUUID()
    const key = `equipment/${id}/${paths[kind]}/${assetId}.${format.ext}`
    const [insert] = await db.batch([
      db.prepare(`INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256,validation_version)
        SELECT ?,?,?,?,?,?,?,? WHERE ${revisionGuard} AND ${uploadQuotaGuard}
        AND NOT EXISTS (${matchingUpload})`)
        .bind(assetId,kind,key,name,mime,bytes.length,hash,uploadValidationVersion,...guard,...quotaParams(usageEnv,bytes.length),...identity),
      db.prepare(`INSERT INTO equipment_assets(asset_id,equipment_id,cleanup_candidate_at)
        SELECT id, ?, CURRENT_TIMESTAMP FROM assets WHERE id = ?`).bind(id,assetId),
    ])
    asset = insert.meta.changes ? { id:assetId,key,state:'pending' } : await existing()
    if (!asset) return await uploadQuota(db,usageEnv,bytes.length)
      ? problem(409, '업로드 중 수정본이 변경되었습니다.') : problem(413,'관리자가 설정한 신규 업로드 한도에 도달했습니다.')
  }

  if (asset.state !== 'pending') {
    const object = await bucket.head(asset.key)
    const valid = object?.size === bytes.length && object.checksums.toJSON().sha256 === hash
    const live = await db.prepare(`SELECT 1 FROM assets WHERE id=? AND access_state IN ('private','approved') AND ${revisionGuard}`)
      .bind(asset.id,...guard).first()
    if (!live) return problem(409,'업로드 중 파일 또는 수정본이 변경되었습니다.')
    if (valid) return json({id:asset.id,reused:true})
    return problem(503,'기존 파일의 저장 상태를 확인할 수 없습니다.')
  }

  const reserved = await db.prepare(`UPDATE assets SET created_at=CURRENT_TIMESTAMP
    WHERE id=? AND access_state='pending' AND ${revisionGuard}`).bind(asset.id,...guard).run()
  if (!reserved.meta.changes) return problem(409,'같은 파일이 처리 중이거나 수정본이 변경되었습니다. 다시 시도하세요.')
  try {
    const stored = await bucket.put(asset.key, bytes, { sha256: hash, httpMetadata: { contentType: mime } })
    if (stored.size !== bytes.length || stored.checksums.toJSON().sha256 !== hash) throw new Error('R2 checksum')
  } catch {
    return problem(503, '파일 저장소에 기록하지 못했습니다. 잠시 뒤 다시 시도하세요.')
  }
  const [ready] = await db.batch([
    db.prepare(`UPDATE assets SET access_state = CASE WHEN access_state='pending' THEN 'private' ELSE access_state END
      WHERE id=? AND access_state IN ('pending','private','approved') AND ${revisionGuard}`).bind(asset.id,...guard),
    db.prepare(`UPDATE equipment_assets SET verified_at=coalesce(verified_at,CURRENT_TIMESTAMP), cleanup_candidate_at=NULL
      WHERE asset_id=? AND EXISTS (SELECT 1 FROM assets WHERE id=? AND access_state IN ('private','approved'))`).bind(asset.id,asset.id),
  ])
  return ready.meta.changes ? json({ id:asset.id }, 201) : problem(409, '업로드 중 수정본이 변경되었습니다.')
}

export async function approveAsset(db: D1DatabaseSession, bucket: R2Bucket, id: string, assetId: string, params: URLSearchParams) {
  const item = await expectedRevision(db, id, params)
  if (!item) return problem(409, '최신 수정본과 편집 버전을 확인하세요.')
  const asset = await db.prepare(`SELECT a.object_key AS key, a.size_bytes AS size, a.sha256 AS hash
    FROM assets a JOIN equipment_assets ea ON ea.asset_id = a.id WHERE a.id = ?
    AND ea.equipment_id = ? AND ea.verified_at IS NOT NULL AND ea.cleanup_candidate_at IS NULL
    AND a.access_state IN ('private','approved')`).bind(assetId, id).first<{ key: string; size: number; hash: string }>()
  const object = asset && await bucket.head(asset.key)
  if (!asset || !object || object.size !== asset.size || object.checksums.toJSON().sha256 !== asset.hash)
    return problem(422, '내용 검증을 완료한 파일만 공개 승인할 수 있습니다.')
  const result = await db.prepare(`UPDATE assets SET access_state = 'approved' WHERE id = ? AND ${revisionGuard}`)
    .bind(assetId, item.revisionId, item.editVersion, id).run()
  return result.meta.changes ? json({ ok: true }) : problem(409, '승인 중 수정본이 변경되었습니다.')
}

export async function listAssets(db: D1DatabaseSession, params: URLSearchParams) {
  const id = params.get('equipment') ?? ''
  const scope = params.get('scope') ?? ''
  const offset = Math.max(0, Math.min(1_000_000, Number(params.get('offset')) || 0))
  const items = await db.prepare(`WITH originals AS (
    SELECT asset_id, equipment_id, verified_at FROM equipment_assets
    UNION
    SELECT cover_asset_id, equipment_id, NULL FROM equipment_revisions WHERE cover_asset_id IS NOT NULL
      AND cover_asset_id NOT IN (SELECT asset_id FROM equipment_assets)
    UNION
    SELECT c.uploaded_asset_id, r.equipment_id, NULL FROM content_items c JOIN equipment_revisions r ON r.id = c.revision_id
      WHERE c.uploaded_asset_id IS NOT NULL AND c.uploaded_asset_id NOT IN (SELECT asset_id FROM equipment_assets)
    UNION
    SELECT i.asset_id, r.equipment_id, NULL FROM content_images i JOIN content_items c ON c.id = i.content_id
      JOIN equipment_revisions r ON r.id = c.revision_id WHERE i.asset_id NOT IN (SELECT asset_id FROM equipment_assets)
  ), owners AS (
    SELECT * FROM originals
    UNION
    SELECT c.generated_asset_id, r.equipment_id, NULL FROM content_items c JOIN equipment_revisions r ON r.id = c.revision_id
      WHERE c.generated_asset_id IS NOT NULL
    UNION
    SELECT f.asset_id, r.equipment_id, NULL FROM pdf_generated_files f JOIN pdf_generation_jobs j ON j.id=f.job_id
      JOIN equipment_revisions r ON r.id=j.revision_id
  ), unique_owners AS (
    SELECT asset_id,equipment_id,max(verified_at) AS verified_at FROM owners GROUP BY asset_id,equipment_id
  ), links AS (
    SELECT id AS revision_id, cover_asset_id AS asset_id FROM equipment_revisions WHERE cover_asset_id IS NOT NULL
    UNION SELECT revision_id, uploaded_asset_id FROM content_items WHERE uploaded_asset_id IS NOT NULL
    UNION SELECT revision_id, generated_asset_id FROM content_items WHERE generated_asset_id IS NOT NULL
    UNION SELECT c.revision_id,i.asset_id FROM content_images i JOIN content_items c ON c.id=i.content_id
    UNION SELECT revision_id,asset_id FROM current_equipment_pdfs
  ), entries AS (
    SELECT a.id, a.kind, a.original_name AS name, a.size_bytes AS size, a.access_state AS state,
    e.id AS equipmentId, r.name AS equipmentName, r.id AS revisionId, r.edit_version AS editVersion,
    o.verified_at IS NOT NULL AS verified, EXISTS (
      SELECT 1 FROM links l WHERE l.asset_id=a.id AND l.revision_id=r.id
    ) AS linked,
    CASE WHEN a.access_state='pending' THEN 'cleanup'
      WHEN EXISTS (SELECT 1 FROM links l JOIN equipment_publications p ON p.revision_id=l.revision_id
        WHERE l.asset_id=a.id AND p.equipment_id=e.id) THEN 'published'
      WHEN EXISTS (SELECT 1 FROM links l WHERE l.asset_id=a.id AND l.revision_id=r.id) THEN 'working'
      WHEN EXISTS (SELECT 1 FROM links l JOIN equipment_revisions rr ON rr.id=l.revision_id
        WHERE l.asset_id=a.id AND rr.equipment_id=e.id) THEN 'history'
      WHEN EXISTS (SELECT 1 FROM pdf_generated_files f JOIN pdf_generation_jobs j ON j.id=f.job_id
        WHERE f.asset_id=a.id AND j.state='ready') THEN 'history'
      WHEN a.kind='generated_pdf' THEN 'cleanup'
      ELSE 'unused' END AS lifecycle, a.created_at
    FROM unique_owners o JOIN assets a ON a.id = o.asset_id JOIN equipment e ON e.id = o.equipment_id
    JOIN equipment_revisions r ON r.id = coalesce(
      (SELECT id FROM equipment_revisions WHERE equipment_id = e.id AND sealed_at IS NULL),
      (SELECT revision_id FROM equipment_publications WHERE equipment_id = e.id),
      (SELECT id FROM equipment_revisions WHERE equipment_id = e.id ORDER BY revision_no DESC LIMIT 1))
    WHERE e.deleted_at IS NULL AND (?1 = '' OR e.id = ?1)
    ), ranked AS (
      SELECT *, row_number() OVER(PARTITION BY id ORDER BY
        CASE lifecycle WHEN 'published' THEN 0 WHEN 'working' THEN 1 WHEN 'history' THEN 2 ELSE 3 END,
        linked DESC,verified DESC,equipmentId) AS owner_rank FROM entries
      WHERE (?3='' AND lifecycle<>'cleanup') OR (?3='current' AND lifecycle IN ('published','working'))
        OR (?3='originals' AND kind='uploaded_pdf' AND lifecycle<>'cleanup')
        OR (?3='generated' AND kind='generated_pdf' AND lifecycle IN ('published','working','history'))
        OR lifecycle=?3
    ) SELECT *, count(*) OVER() AS total, sum(size) OVER() AS totalBytes FROM ranked WHERE owner_rank=1
    ORDER BY created_at DESC, id LIMIT 51 OFFSET ?2`).bind(id, Math.trunc(offset), scope).all<{total:number;totalBytes:number}>()
  return json({ items: items.results.slice(0, 50), more: items.results.length > 50, total:items.results[0]?.total ?? 0, totalBytes:items.results[0]?.totalBytes ?? 0 })
}