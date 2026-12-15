import { useEffect, useState } from 'react'

type Load<T> =
  | { status: 'loading' | 'error' | 'missing'; url?: string }
  | { status: 'ready'; data: T; url: string }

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
          setResult({ status: 'missing',url:target })
          return
        }
        if (!response.ok) throw new Error('조회 실패')
        const data: T = await response.json()
        if (!controller.signal.aborted) setResult({ status: 'ready', data,url:target })
      } catch {
        if (!controller.signal.aborted) setResult({ status: 'error',url:target })
      }
    }
    void load()
    return () => controller.abort()
  }, [url])
  return result.url===url ? result : {status:'loading'} as Load<T>
}
