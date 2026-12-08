import { useEffect, useState } from 'react'

export async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/admin' + path, {
    cache: 'no-store',
    redirect: 'manual',
    ...init,
  })
  if (response.status === 401 || response.type === 'opaqueredirect') {
    window.dispatchEvent(new Event('admin-expired'))
    throw new Error('관리자 세션이 만료되었습니다.')
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new Error(problem?.error ?? '관리 데이터를 불러올 수 없습니다.')
  }
  return response.json() as Promise<T>
}

export function mutate<T>(path: string, method = 'POST', body?: unknown) {
  return adminFetch<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Rescue-CSRF': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

type Result<T> = { path: string; data?: T; error?: string }

export function useAdminData<T>(path: string | null) {
  const [result, setResult] = useState<Result<T>>()
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    adminFetch<T>(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ path, data }) },
      (error: Error) => { if (!controller.signal.aborted) setResult({ path, error: error.message }) },
    )
    return () => controller.abort()
  }, [path])
  return result?.path === path ? result : undefined
}

export const editUrl = (id: string) => '/admin/equipment/' + encodeURIComponent(id)
export const equipmentApi = (id: string) => '/equipment/' + encodeURIComponent(id)
export const assetUrl = (id: string, asset: string, published = false) =>
  '/api/admin' + equipmentApi(id) + '/files/' + encodeURIComponent(asset) + (published ? '?version=published' : '')
