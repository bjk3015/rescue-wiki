import type { FootnoteLink } from './reference'
import { youtubeUrl } from './public-equipment'

export interface ContentNode {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: ContentNode[]
}

export const emptyDocument: ContentNode = { type: 'doc', content: [{ type: 'paragraph' }] }
export const safeColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
export const safeAlign = (value: unknown): value is 'left' | 'center' | 'right' | 'justify' =>
  value === 'left' || value === 'center' || value === 'right' || value === 'justify'
export const integerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

export function safeLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return null
  try {
    const url = new URL(value)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

export function youtubeSource(value: string) {
  const safe = youtubeUrl(value)
  if (!safe) return null
  const url = new URL(safe)
  const videoId = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.split('/').filter(Boolean).at(-1)
  return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? safe : null
}

export const contentLabels = { usage: '사용방법', maintenance: '점검 및 정비방법', precautions: '주의사항', related: '관련 자료' }
export type ContentSection = keyof typeof contentLabels
export type UploadKind = 'cover' | 'inline_image' | 'uploaded_pdf'

export interface AssetInfo {
  id: string
  equipmentId: string
  equipmentName: string
  kind: UploadKind | 'generated_pdf'
  name: string
  size: number
  state: 'private' | 'approved' | 'revoked'
  verified: boolean
  linked: boolean
}

export interface EditableDocument {
  key: string
  section: ContentSection
  title: string
  source: string | null
  description: string | null
  mode: 'web' | 'upload'
  document: ContentNode | null
  footnotes?: FootnoteLink[]
  schemaVersion: number | null
  fileId: string | null
}

export interface EditableContent {
  footnoteEdits?: boolean
  coverId: string | null
  specs: { label: string; value: string }[]
  documents: EditableDocument[]
  videos: { title: string; source: string | null; description: string | null; url: string }[]
}

export function orderedFootnotes(document: ContentNode | null): string[] {
  const anchors: string[] = []
  function visit(node: ContentNode | null, depth: number) {
    if (!node || depth > 32) return
    if (node.type === 'footnote') {
      const anchor = node.attrs?.anchorId ?? node.attrs?.anchor_id
      if (typeof anchor === 'string') anchors.push(anchor)
    }
    if (Array.isArray(node.content)) node.content.forEach((child) => visit(child, depth + 1))
  }
  visit(document, 0)
  return anchors
}
