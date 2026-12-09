import type { FootnoteLink } from './reference'

export const insightStates = { draft:'임시저장', published:'게시', private:'비공개', deleted:'삭제' } as const
export const suggestionStates = { received:'접수', review:'검토', applied:'반영', closed:'종결' } as const
export interface InsightCategory { id: string; name: string }
export interface InsightPost {
  id: string; title: string; category: string; categoryId: string; state: keyof typeof insightStates
  pinned: number; views: number; version: number; createdAt: string; publishedAt: string | null
  document: string; imageIds?: string[]; footnotes?: FootnoteLink[]; publishedVersion?: number|null
}
