import { useSiteSettings } from '../public/VisitorTools'
import { Bookmark, Eye, Hammer, KeyRound } from 'lucide-react'
import { ThemeMenu } from './ThemeMenu'

export function SiteHeader() {
  const settings = useSiteSettings()
  return (
    <header className="site-header">
      <div className="site-width header-inner">
        <a href="/" aria-label="TOOL · 구조위키 홈" className="tool-logo">
          <span aria-hidden="true" className="tool-symbols">
            <Hammer size={10} /><Eye size={12} /><KeyRound size={10} />
          </span>
          <span aria-hidden="true">TOOL</span>
        </a>
        <span className="header-title">{settings.title}</span>
        <nav className="header-nav" aria-label="사용자 메뉴">
          <a className="button button-quiet" href="/favorites">
            <Bookmark size={18} aria-hidden="true" /> 즐겨찾기
          </a>
          <ThemeMenu />
        </nav>
      </div>
    </header>
  )
}
