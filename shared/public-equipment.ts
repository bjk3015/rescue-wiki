import type { FootnoteLink } from './reference'

export interface Category {
  code: string
  name: string
  path: string
}

export interface EquipmentSummary {
  slug: string
  name: string
  manufacturer: string | null
  model: string | null
  categoryCode: string
  categoryLabel: string
  coverId: string | null
}

export interface EquipmentList {
  equipment: EquipmentSummary[]
}

export interface CategoryListing extends EquipmentList {
  trail: Category[]
  children: Category[]
}

export interface DocumentItem {
  id: string
  section: 'usage' | 'maintenance' | 'precautions' | 'related'
  title: string
  source: string | null
  description: string | null
  document: string | null
  fileId: string | null
  imageIds: string[]
  footnotes: (FootnoteLink & { title: string; version?: string })[]
}

export interface EquipmentDetail extends EquipmentSummary {
  revisionId?: string
  serviceLife: number | null
  updatedAt: string
  categoryPath: string
  combinedId: string | null
  hasPreviousPdf?: boolean
  specs: { label: string; value: string }[]
  documents: DocumentItem[]
  videos: { title: string; source: string | null; description: string | null; url: string }[]
  departments?: { id: string; name: string }[]
}

export const filePath = (id: string) => `/api/files/${encodeURIComponent(id)}`

export function youtubeUrl(value: string) {
  try {
    const url = new URL(value)
    const host = url.hostname
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
    if (host === 'youtu.be' && /^\/[\w-]+\/?$/.test(url.pathname)) return url.href
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) return null
    if (url.pathname === '/watch' && url.searchParams.get('v')) return url.href
    if (/^\/(shorts|live)\/[\w-]+\/?$/.test(url.pathname)) return url.href
  } catch {
    return null
  }
  return null
}
