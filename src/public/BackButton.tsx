import { ArrowLeft } from 'lucide-react'

export function BackButton({ fallback = '/', label = '뒤로가기' }: { fallback?: string; label?: string }) {
  return <button type="button" className="button button-quiet page-back" onClick={() => {
    try {
      if (window.history.length > 1 && new URL(document.referrer).origin === window.location.origin) {
        window.history.back()
        return
      }
    } catch { /* 직접 접속 또는 유효하지 않은 referrer */ }
    window.location.assign(fallback)
  }}><ArrowLeft size={18} aria-hidden="true" /> {label}</button>
}
