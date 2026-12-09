import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Download, Maximize, Minus, Plus, Printer, ScanLine, Search } from 'lucide-react'
import { AnnotationMode, getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { downloadPath } from '../../shared/pdf'
import { safeLink } from '../../shared/content-document'
import type { PdfResource } from './PdfDialog'

GlobalWorkerOptions.workerSrc = workerUrl
const label = (text: string) => ({ 'aria-label': text, title: text })
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim()

async function printPdf(pdf: PDFDocumentProxy, title: string) {
  const frame = document.createElement('iframe')
  frame.className = 'pdf-print-frame'
  frame.title = 'PDF 인쇄'
  document.body.append(frame)
  const printDocument = frame.contentDocument!
  printDocument.title = title
  const style = printDocument.createElement('style')
  style.textContent = '@page { margin: 0; size: A4; } body { margin: 0; } img { display:block; width:100%; height: 297mm; object-fit:contain; break-after:page; } img:last-child { break-after:auto; }'
  printDocument.head.append(style)
  const urls: string[] = []
  const cleanup = () => { urls.forEach((url) => URL.revokeObjectURL(url)); frame.remove() }
  try {
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index)
      const base = page.getViewport({ scale: 1 })
      const view = page.getViewport({ scale: Math.min(1190 / base.width, 1684 / base.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(view.width)
      canvas.height = Math.ceil(view.height)
      await page.render({ canvas, viewport: view, annotationMode: AnnotationMode.DISABLE }).promise
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
      canvas.width = 0
      if (!blob) throw new Error('인쇄용 페이지를 만들 수 없습니다.')
      const image = printDocument.createElement('img')
      image.src = URL.createObjectURL(blob)
      urls.push(image.src)
      printDocument.body.append(image)
      await image.decode()
    }
    frame.contentWindow?.addEventListener('afterprint', cleanup, { once: true })
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    window.setTimeout(cleanup, 120_000)
  } catch (error) {
    cleanup()
    throw error
  }
}

interface Link { href: string; left: number; top: number; width: number; height: number }

export default function PdfViewer({ resource }: { resource: PdfResource }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [page, setPage] = useState(1)
  const [pageText, setPageText] = useState('1')
  const [scale, setScale] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [rendered, setRendered] = useState<{
    pdf: PDFDocumentProxy; page: number; fitWidth: number; scale: number | null; links: Link[]; error?: string
  }>()
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<{ term: string; pages: number[]; index: number }>()
  const [searching, setSearching] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [notice, setNotice] = useState('')
  const viewer = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const searchGeneration = useRef(0)
  const zoom = useRef(1)
  const pageCount = pdf?.numPages ?? 0
  const fitWidth = scale === null ? width : 0
  const current = pdf && rendered?.pdf === pdf && rendered.page === page &&
    rendered.fitWidth === fitWidth && rendered.scale === scale ? rendered : undefined
  const error = loadError || current?.error
  const loading = !error && !current

  useEffect(() => {
    let alive = true
    const source = getDocument({ url: resource.source, enableXfa: false, disableStream: true, disableAutoFetch: true,
      rangeChunkSize: 128 * 1024, cMapUrl: '/pdf-assets/cmaps/', cMapPacked: true,
      standardFontDataUrl: '/pdf-assets/standard_fonts/', wasmUrl: '/pdf-assets/wasm/', maxImageSize: 16_000_000 })
    source.promise.then((data) => { if (alive) setPdf(data) }, () => {
      if (alive) {
        setLoadError(resource.reference ? '참고자료를 열 수 없습니다. 닫은 뒤 페이지를 새로고침하여 최신 공개 자료를 여세요.' : 'PDF를 열 수 없습니다. 파일의 공개 상태 또는 관리자 인증을 확인하세요.')
        if (resource.source.startsWith('/api/admin/')) void fetch('/api/admin/session', { redirect: 'manual' }).then((result) => {
          if (result.status === 401 || result.type === 'opaqueredirect') window.dispatchEvent(new Event('admin-expired'))
        }).catch(() => {})
      }
    })
    const controller = new AbortController()
    async function checkReference() {
      if (!alive || document.visibilityState !== 'visible') return
      try {
        const response = await fetch(resource.source, { method: 'HEAD', cache: 'no-store', signal: controller.signal })
        if (!alive || response.status !== 404) return
        alive = false
        searchGeneration.current++
        setSearching(false)
        setPdf(undefined)
        setLoadError('공개 참고자료 버전이 변경되었습니다. 미리보기를 닫고 페이지를 새로고침하세요.')
        void source.destroy().catch(() => {})
      } catch { /* 다음 조회에서 공개 상태를 다시 확인한다. */ }
    }
    const pinned = resource.source.startsWith('/api/references/') && resource.source.includes('?version=')
    const timer = pinned ? window.setInterval(() => void checkReference(), 15000) : undefined
    const onVisibility = () => void checkReference()
    if (pinned) document.addEventListener('visibilitychange', onVisibility)
    return () => {
      const wasAlive = alive
      alive = false
      searchGeneration.current++
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',onVisibility)
      if (wasAlive) void source.destroy().catch(() => {})
    }
  }, [resource.source, resource.reference])

  useEffect(() => {
    const node = viewport.current!
    const observer = new ResizeObserver(() => setWidth(Math.max(160, node.clientWidth - 20)))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!pdf || (scale === null && !fitWidth)) return
    const node = canvas.current!
    const area = viewport.current!
    area.scrollTop = 0
    let cancelled = false
    let render: ReturnType<Awaited<ReturnType<typeof pdf.getPage>>['render']> | undefined
    const draw = async () => {
      try {
        const selected = await pdf.getPage(page)
        if (cancelled) return
        const native = selected.getViewport({ scale: 1 })
        const actual = scale ?? fitWidth / native.width
        zoom.current = actual
        const view = selected.getViewport({ scale: actual })
        const density = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6_000_000 / (view.width * view.height)))
        node.width = Math.ceil(view.width * density)
        node.height = Math.ceil(view.height * density)
        node.style.width = `${view.width}px`
        node.style.height = `${view.height}px`
        render = selected.render({ canvas: node, viewport: view, transform: [density, 0, 0, density, 0, 0], annotationMode: AnnotationMode.DISABLE })
        await render.promise
        const annotations = await selected.getAnnotations({ intent: 'display' })
        if (cancelled) return
        const links = annotations.flatMap((annotation) => {
          const href = annotation.subtype === 'Link' && safeLink(annotation.url)
          if (!href || !Array.isArray(annotation.rect) || annotation.rect.length !== 4) return []
          const [x1, y1] = view.convertToViewportPoint(annotation.rect[0], annotation.rect[1])
          const [x2, y2] = view.convertToViewportPoint(annotation.rect[2], annotation.rect[3])
          return [{ href, left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }]
        })
        setRendered({ pdf, page, fitWidth, scale, links })
      } catch {
        if (!cancelled) setRendered({ pdf, page, fitWidth, scale, links: [],
          error: resource.reference ? '참고자료의 최신 버전을 확인하려면 페이지를 새로고침하세요.' : '이 페이지를 표시할 수 없습니다. 닫은 뒤 다시 열어 보세요.',
        })
      }
    }
    void draw()
    return () => { cancelled = true; render?.cancel() }
  }, [pdf, page, fitWidth, scale, resource.reference])

  function go(number: number) {
    const next = Math.min(pageCount || 1, Math.max(1, Math.trunc(number) || 1))
    setPage(next)
    setPageText(String(next))
  }

  async function find(event: FormEvent) {
    event.preventDefault()
    const term = normalize(query)
    if (!term || !pdf || searching) return
    if (search?.term === term && search.pages.length) {
      const index = (search.index + 1) % search.pages.length
      setSearch({ ...search, index })
      go(search.pages[index])
      return
    }
    const generation = ++searchGeneration.current
    setSearching(true)
    setNotice('')
    const pages = []
    let textFound = false
    try {
      for (let number = 1; number <= pdf.numPages; number++) {
        const text = await (await pdf.getPage(number)).getTextContent()
        if (searchGeneration.current !== generation) return
        const joined = normalize(text.items.map((item) => 'str' in item ? item.str : '').join(' '))
        textFound ||= Boolean(joined)
        if (joined.includes(term) || joined.replaceAll(' ', '').includes(term.replaceAll(' ', ''))) pages.push(number)
      }
      if (pages.length) { setSearch({ term, pages, index: 0 }); go(pages[0]) }
      else setNotice(textFound ? '검색 결과가 없습니다.' : '검색 가능한 텍스트가 없습니다. 이미지형 PDF에서는 검색이 제한됩니다.')
    } catch { if (searchGeneration.current === generation) setNotice('텍스트 검색 중 오류가 발생했습니다.') }
    finally { if (searchGeneration.current === generation) setSearching(false) }
  }

  async function fullscreen() {
    const target = viewer.current
    const dialog = target?.closest('dialog')
    if (!target || !dialog) return
    if (dialog.classList.contains('pdf-expanded')) {
      dialog.classList.remove('pdf-expanded')
      if (document.fullscreenElement === target) await document.exitFullscreen().catch(() => {})
      return
    }
    dialog.classList.add('pdf-expanded')
    if (target.requestFullscreen) {
      await target.requestFullscreen().then(() => {
        document.addEventListener('fullscreenchange', () => {
          if (!document.fullscreenElement) dialog.classList.remove('pdf-expanded')
        }, { once: true })
      }).catch(() => {})
    }
  }

  async function print() {
    if (!pdf || printing) return
    setPrinting(true)
    setNotice('')
    try { await printPdf(pdf, resource.title) }
    catch { setNotice('인쇄용 페이지를 만들 수 없습니다.') }
    finally { setPrinting(false) }
  }

  return <div className="pdf-viewer" ref={viewer}>
    <div className="pdf-toolbar">
      <form className="pdf-controls" onSubmit={(event) => { event.preventDefault(); go(Number(pageText)) }}>
        <button type="button" {...label('이전 페이지')} disabled={!pdf || page === 1} onClick={() => go(page - 1)}><ChevronLeft /></button>
        <input aria-label="페이지 번호" inputMode="numeric" value={pageText} disabled={!pdf} onChange={(event) => setPageText(event.target.value)} onBlur={() => go(Number(pageText))} />
        <span aria-label={`전체 ${pageCount}쪽`}> / {pageCount || '–'}</span>
        <button type="button" {...label('다음 페이지')} disabled={!pdf || page >= pageCount} onClick={() => go(page + 1)}><ChevronRight /></button>
      </form>
      <div className="pdf-controls">
        <button {...label('축소')} disabled={!pdf} type="button" onClick={() => setScale(Math.max(0.25, zoom.current / 1.2))}><Minus /></button>
        <button {...label('확대')} disabled={!pdf} type="button" onClick={() => setScale(Math.min(4, zoom.current * 1.2))}><Plus /></button>
        <button {...label('화면 너비 맞춤')} disabled={!pdf} type="button" onClick={() => setScale(null)}><ScanLine /></button>
        <button {...label('전체화면')} type="button" onClick={() => void fullscreen()}><Maximize /></button>
        <a {...label('PDF 다운로드')} href={downloadPath(resource.source, resource.name)} download><Download /></a>
        <button {...label('인쇄')} disabled={!pdf || printing} type="button" onClick={() => void print()}><Printer /></button>
      </div>
      <form className="pdf-controls pdf-search" onSubmit={(event) => void find(event)}>
        <input aria-label="PDF 텍스트 검색" placeholder="문서 내 검색" value={query} maxLength={120} onChange={(event) => { setQuery(event.target.value); setSearch(undefined); setNotice('') }} />
        <button {...label('텍스트 찾기')} disabled={!pdf || !query.trim() || searching} type="submit"><Search /></button>
      </form>
    </div>
    <div className="pdf-feedback" role="status">{printing ? '인쇄용 페이지 준비 중…' : searching ? '문서 검색 중…' : notice ||
      (search ? `일치 페이지 ${search.index + 1}/${search.pages.length} · 다시 검색하면 다음 결과로 이동합니다.` : '이미지형 PDF는 텍스트 검색이 제한될 수 있습니다.')}</div>
    <div className="pdf-stage">
      {error ? <p className="pdf-notice pdf-overlay" role="alert">{error}</p> :
        loading && <p className="pdf-notice pdf-overlay" role="status">PDF 페이지를 불러오는 중…</p>}
      <div className="pdf-scroll" ref={viewport} tabIndex={0} aria-label="PDF 페이지 영역" aria-busy={loading}>
        <div className="pdf-sheet" hidden={!current || Boolean(error)}>
          <canvas ref={canvas} aria-label={`${page}쪽 PDF`} />
          {current?.links.map((link, index) => <a key={index} href={link.href} target="_blank" rel="noreferrer noopener"
            aria-label={link.href} title={link.href} style={{ left: link.left, top: link.top, width: link.width, height: link.height }} />)}
        </div>
      </div>
    </div>
  </div>
}
