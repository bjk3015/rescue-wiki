export type AnalyticsDataset = 'workers' | 'd1' | 'r2' | 'browser'

export type AnalyticsStatus = 'ok' | 'pending' | 'not_configured' | 'authentication' | 'permission'
  | 'graphql' | 'timeout' | 'no_data' | 'rate_limit' | 'network' | 'redirect' | 'invalid_response' | 'upstream'

export interface UsageMetrics {
  requests: number | null
  cpuP95: number | null
  cpuMax: number | null
  memoryMax: number | null
  rowsRead: number | null
  rowsWritten: number | null
  classA: number | null
  classB: number | null
}

export interface UsageReport {
  updatedAt: string
  environment: string
  accountId: string | null
  r2: { bytes: number | null; count: number | null }
  d1Bytes: number | null
  browserMs: number | null
  analytics: { site: UsageMetrics; account: UsageMetrics; accountBrowserMs: number | null } | null
  analyticsDiagnostics: { dataset: AnalyticsDataset; status: AnalyticsStatus; httpStatus?: number }[]
  lastAnalyticsSuccessAt: string | null
  refreshAfter: string | null
  refreshStatus: 'refreshed' | 'rate_limited' | null
  uploadLimit: number | null
  groups: { kind: string; bytes: number; count: number }[]
  equipment: { id: string; name: string | null; bytes: number }[]
}
