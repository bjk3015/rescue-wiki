export interface PdfReview {
  id: string
  revisionId: string
  editVersion: number
  publicationId: string | null
  state: 'running' | 'ready' | 'failed' | 'stale'
  error: string | null
  files: { id: string; title: string; pages: number; combined: number }[]
}

export function pdfName(...parts: (string | null)[]) {
  return (parts.filter(Boolean).join(' · ').replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '_').trim().slice(0, 175) || '자료') + '.pdf'
}

export function downloadPath(source: string, filename: string) {
  return `${source}${source.includes('?') ? '&' : '?'}download&filename=${encodeURIComponent(filename)}`
}
