export interface FootnoteLink {
  anchor: string
  referenceId: string
}

export interface ReferenceVersion {
  id: string
  title: string
  source: string | null
  description: string | null
  note: string | null
  assetId: string
  createdAt: string
  version: number
}

export interface ReferenceEntry extends ReferenceVersion {
  referenceId: string
  publishedId: string | null
}

export interface ReferenceDetail {
  versions: ReferenceEntry[]
  equipment: { slug: string; id: string; name: string; published: number }[]
}

export const referencePath = (id: string) => `/references/${encodeURIComponent(id)}`
