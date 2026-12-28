import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './styles/theme.css'
import { SiteFooter } from './components/SiteFooter'
import { SiteHeader } from './components/SiteHeader'
import { HomePage } from './public/HomePage'
import { PublicPage } from './public/PublicPage'

const AdminPage = lazy(() => import('./admin/AdminPage').then(({ AdminPage }) => ({ default: AdminPage })))
const StaffLogin = lazy(() => import('./admin/StaffLogin').then(({ StaffLogin }) => ({ default: StaffLogin })))

const url = new URL(window.location.href)
const path = url.pathname.replace(/\/$/, '')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="site-shell">
      <a href="#main" className="skip-link">본문으로 건너뛰기</a>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="site-width site-main">
        {path === '' ? <HomePage /> : path === '/staff-login'
          ? <Suspense fallback={<p role="status">불러오는 중…</p>}><StaffLogin /></Suspense>
          : path === '/admin' || path.startsWith('/admin/')
          ? <Suspense fallback={<p role="status">불러오는 중…</p>}><AdminPage url={url} /></Suspense>
          : <PublicPage path={path} query={url.searchParams.get('q')?.trim() ?? ''} />}
      </main>
      <SiteFooter />
    </div>
  </StrictMode>,
)
