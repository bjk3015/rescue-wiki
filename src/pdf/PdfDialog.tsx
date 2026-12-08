import { lazy, Suspense, useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { downloadPath } from '../../shared/pdf'
import './pdf.css'

export interface PdfResource { source: string; title: string; name: string; reference?: boolean }
const PdfViewer = lazy(() => import('./PdfViewer'))

export function PdfDialog({ resource, close }: { resource: PdfResource; close: () => void }) {
  const element = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = element.current!
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    document.body.classList.add('pdf-modal-open')
    return () => {
      dialog.close()
      document.body.classList.remove('pdf-modal-open')
      origin?.focus({ preventScroll: true })
    }
  }, [])
  return <dialog className={`pdf-dialog${resource.reference ? ' pdf-reference' : ''}`} aria-labelledby="pdf-dialog-title" ref={element}
    onCancel={(event) => { event.preventDefault(); close() }}>
    <header><h2 id="pdf-dialog-title">{resource.title}</h2>
      <button className="button button-quiet" type="button" aria-label="PDF 미리보기 닫기" onClick={close}><X size={19} /> 닫기</button>
    </header>
    <Suspense fallback={<p className="pdf-notice" role="status">PDF 뷰어를 불러오는 중…</p>}>
      <PdfViewer key={resource.source} resource={resource} />
    </Suspense>
  </dialog>
}

export function PdfActions({ resource, open, label = 'PDF 열람' }: { resource: PdfResource; open: () => void; label?: string }) {
  return <div className="document-actions">
    <button type="button" className="button button-quiet" onClick={open}>{label}</button>
    <a className="button button-quiet" href={downloadPath(resource.source, resource.name)} download>PDF 다운로드</a>
  </div>
}
