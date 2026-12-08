import { useSiteSettings } from '../public/VisitorTools'
export function SiteFooter() {
  const settings = useSiteSettings()
  return (
    <footer className="site-footer">
      <div className="site-width footer-inner">
        <div><strong>{settings.organization || "구조위키"}</strong>{settings.footer && <p>{settings.footer}</p>}{settings.copyright && <p>{settings.copyright}</p>}</div>
        <nav aria-label="하단 메뉴">
          <a className="button button-quiet" href="/corrections">오류 및 수정 요청</a>
          <a className="button button-quiet" href="/admin">관리자</a>
        </nav>
      </div>
    </footer>
  )
}
