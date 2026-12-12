import { Bookmark } from 'lucide-react'
import { ThemeMenu } from './ThemeMenu'

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-width header-inner">
        <a href="/" className="brand-home" aria-label="구조위키 홈">
          <img src="/brand/rescue-wiki.png" width="44" height="44" alt="" />
          <span className="header-title">RESCUE WIKI</span>
        </a>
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
