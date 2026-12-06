import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './styles/theme.css'
import { AdminPage } from './admin/AdminPage'
import { SiteHeader } from './components/SiteHeader'
import { HomePage } from './public/HomePage'

const path = window.location.pathname.replace(/\/$/, '')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="min-h-dvh bg-surface text-ink">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-8 sm:py-16">
        {path === '' && <HomePage />}
        {path === '/admin' && <AdminPage />}
        {path !== '' && path !== '/admin' && <h1 className="text-3xl font-bold">페이지를 찾을 수 없습니다</h1>}
      </main>
    </div>
  </StrictMode>,
)
