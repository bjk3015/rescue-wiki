import type { EditableContent } from './content-document'

export interface BasicEquipment {
  name: string
  manufacturer: string | null
  model: string | null
  categoryId: number
  serviceLife: number | null
  note: string | null
  aliases: string[]
  departmentIds?: string[]
  departmentsPublic?: boolean
}

export interface AdminEquipment extends Omit<BasicEquipment, 'aliases'> {
  id: string
  slug: string
  revisionId: string
  publicationId: string | null
  draftId: string | null
  editVersion: number
  categoryCode: string
  categoryLabel: string
  coverId: string | null
  createdAt: string
  updatedAt: string
}

export interface AdminDetail extends AdminEquipment {
  content: EditableContent
  aliases: string[]
  publishable: boolean
  publishedName: string | null
  departmentIds: string[]
  departmentsPublic: boolean
}

export interface AdminCategory {
  id: number
  parentId: number | null
  code: string
  name: string
  label: string
}
