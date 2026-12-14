import { useEffect, useState } from 'react'

type Load<T> =
  | { status: 'loading' | 'error' | 'missing' }
  | { status: 'ready'; data: T }

export function usePublicData<T>(url: string | null) {
  const [result, setResult] = useState<Load<T>>({ status: 'loading' })
  useEffect(() => {
    if (!url) return
    const target=url
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(target, { signal: controller.signal })
        if (response.status === 404) {
          setResult({ status: 'missing' })
          return
        }
        if (!response.ok) throw new Error('조회 실패')
        const data: T = await response.json()
        if (!controller.signal.aborted) setResult({ status: 'ready', data })
      } catch {
        if (!controller.signal.aborted) setResult({ status: 'error' })
      }
    }
    void load()
    return () => controller.abort()
  }, [url])
  return result
}
