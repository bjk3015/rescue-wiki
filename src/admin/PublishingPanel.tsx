import { useEffect, useState } from 'react'
import type { PdfReview } from '../../shared/pdf'
import { pdfName } from '../../shared/pdf'
import { PdfActions, PdfDialog, type PdfResource } from '../pdf/PdfDialog'
import { adminFetch, assetUrl, editUrl, equipmentApi, mutate } from './admin-client'

export function PublishingPanel({ id, slug, revisionId, editVersion, publicationId, disabled, draft, name, model }: {
  id: string; slug: string; revisionId?: string; editVersion?: number; publicationId: string | null;
  disabled: boolean; draft: boolean; name: string; model: string | null;
}) {
  const [review, setReview] = useState<PdfReview | null>()
  const [busy, setBusy] = useState<'generate' | 'publish'>()
  const [confirmed, setConfirmed] = useState('')
  const [error, setError] = useState('')
  const [pdf, setPdf] = useState<PdfResource>()
  const [published, setPublished] = useState(false)
  const path = equipmentApi(id)
  const matches = review?.revisionId === revisionId && review?.editVersion === editVersion && review?.publicationId === publicationId
  const running = Boolean(matches && review?.state === 'running')
  const ready = matches && review?.state === 'ready' && review.files.some((file) => file.combined) ? review : null

  useEffect(() => {
    if (!draft || disabled || published) return
    const controller = new AbortController()
    function refresh() {
      void adminFetch<PdfReview | null>(path + '/pdf', { signal: controller.signal }).then((next) => {
        if (!controller.signal.aborted) setReview(next)
      }).catch(() => {})
    }
    refresh()
    const timer = running || busy === 'generate' || ready ? window.setInterval(refresh, ready ? 5000 : 2000) : undefined
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [path, revisionId, editVersion, draft, disabled, published, running, busy, Boolean(ready)])

  async function generate() {
    setBusy('generate')
    setError('')
    setConfirmed('')
    try { setReview(await mutate<PdfReview>(path + '/pdf', 'POST', { revisionId, editVersion, publicationId })) }
    catch (reason) { setError((reason as Error).message) }
    finally { setBusy(undefined) }
  }

  async function publish() {
    if (!ready || confirmed !== ready.id) return
    setBusy('publish')
    setError('')
    try {
      await mutate(path + '/publish', 'POST', { revisionId, editVersion, publicationId, reviewId: ready.id })
      setPublished(true)
    } catch (reason) {
      setError((reason as Error).message)
      setConfirmed('')
    } finally { setBusy(undefined) }
  }

  return <section className="card admin-panel publishing-panel" aria-label="게시 검토">
    <h2>PDF 생성 및 게시 검토</h2>
    {published ? <div role="status" className="admin-actions"><strong>게시했습니다.</strong>
      <a href={`/equipment/${slug}`}>공개 장비 상세페이지 열기</a><a href={editUrl(id)}>수정 화면 새로고침</a></div>
      : !draft ? <p className="muted">변경을 저장하면 새 수정본을 검토할 수 있습니다.</p> : <>
        <p className="muted">수정본을 저장하고 연결 파일을 <a href="/admin/materials" target="_blank" rel="noreferrer">자료 관리</a>에서 공개 승인하세요.</p>
        {error && <p role="alert">{error}</p>}
        {!error && matches && review?.state === 'failed' && <p role="alert">{review.error}</p>}
        {(busy === 'generate' || running) && <p role="status">개별 PDF와 통합 PDF를 생성하고 검증하는 중…</p>}
        <div className="admin-actions">
          <button type="button" className="button button-quiet" disabled={disabled || Boolean(busy) || running}
            onClick={() => void generate()}>{error || review?.state === 'failed' ? 'PDF 생성 다시 시도' : ready ? '생성본 및 승인 상태 다시 확인' : 'PDF 생성'}</button>
          {ready && !disabled && <a href={`${editUrl(id)}/preview?review=${encodeURIComponent(ready.id)}`} target="_blank" rel="noreferrer">사용자 화면 검토</a>}
        </div>
        {ready && !disabled && <div className="publishing-review">
          <p><strong>검토할 편집 버전 {ready.editVersion}</strong> · {ready.files.length}개 PDF</p>
          <ul className="content-list">{ready.files.map((file) => {
            const resource = { source: assetUrl(id, file.id), title: file.title, name: pdfName(name, model, file.title) }
            return <li key={file.id} className="content-row"><strong>{file.title}</strong> <span className="muted">{file.pages}쪽</span>
              <PdfActions resource={resource} open={() => setPdf(resource)} /></li>
          })}</ul>
          <label className="publishing-confirm"><input type="checkbox" checked={confirmed === ready.id} onChange={(event) => setConfirmed(event.target.checked ? ready.id : '')} />
            사용자 화면과 승인된 개별·통합 PDF를 확인했습니다.</label>
          <button type="button" className="button button-primary" disabled={confirmed !== ready.id || Boolean(busy)} onClick={() => void publish()}>
            {busy === 'publish' ? '게시 중…' : '검토한 수정본 게시'}</button>
        </div>}
      </>}
    {pdf && <PdfDialog resource={pdf} close={() => setPdf(undefined)} />}
  </section>
}
