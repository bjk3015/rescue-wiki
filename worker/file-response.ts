export interface StoredFile {
  object_key: string
  media_type: string
  size_bytes: number
  original_name: string
}

function byteRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || (!match[1] && !match[2]) || size === 0) return null
  const first = Number(match[1])
  const last = Number(match[2])
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null
  if (!match[1]) return last > 0 ? { start: Math.max(0, size - last), end: size - 1 } : null
  return first < size && (!match[2] || last >= first)
    ? { start: first, end: match[2] ? Math.min(last, size - 1) : size - 1 } : null
}

export async function serveFile(bucket: R2Bucket, asset: StoredFile, request: Request, url: URL) {
  const headers = new Headers({
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Type': asset.media_type,
  })
  const download = url.searchParams.has('download')
  const requestedName = download ? url.searchParams.get('filename') : null
  const name = (requestedName || asset.original_name).replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_').slice(0, 200).replace(/[\uD800-\uDFFF]/gu, '_')
  headers.set('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)
    .replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16))}`)
  const rangeValue = request.headers.get('Range')
  const range = rangeValue && !request.headers.has('If-Range') ? byteRange(rangeValue, asset.size_bytes) : undefined
  if (range === null) {
    headers.set('Content-Range', `bytes */${asset.size_bytes}`)
    return new Response(null, { status: 416, headers })
  }
  const length = range ? range.end - range.start + 1 : asset.size_bytes
  const object = request.method === 'HEAD' ? await bucket.head(asset.object_key) : await bucket.get(asset.object_key,
    range ? { range: { offset: range.start, length } } : undefined)
  if (!object || object.size !== asset.size_bytes) {
    if (object && 'body' in object) await (object as R2ObjectBody).body.cancel()
    return new Response(null, { status: 404, headers })
  }
  headers.set('Content-Length', String(length))
  if (range) headers.set('Content-Range', `bytes ${range.start}-${range.end}/${asset.size_bytes}`)
  return new Response('body' in object ? (object as R2ObjectBody).body : null, { status: range ? 206 : 200, headers })
}
