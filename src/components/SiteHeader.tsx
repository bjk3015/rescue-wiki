export function SiteHeader() {
  return (
    <header className="bg-brand text-white">
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 sm:px-8">
        <a
          href="/"
          aria-label="구조위키 홈"
          className="grid size-10 shrink-0 place-items-center rounded border border-white text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-4"
        >
          TOOL
        </a>
        <span className="text-sm font-semibold sm:text-base">
          소방 구조장비 정보 통합관리 시스템
        </span>
      </div>
    </header>
  )
}
