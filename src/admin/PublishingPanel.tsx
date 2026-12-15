import { useEffect, useState } from 'react'
import type { PdfReview } from '../../shared/pdf'
import { pdfName } from '../../shared/pdf'
import { PdfActions, PdfDialog, type PdfResource } from '../pdf/PdfDialog'
import { adminFetch, assetUrl, editUrl, equipmentApi, mutate } from './admin-client'

export function PublishingPanel({ id, slug, revisionId, editVersion, publicationId, disabled, draft, name, model, onPublish, hidePublish = false }: {
  id: string; slug: string; revisionId?: string; editVersion?: number; publicationId: string | null;
  disabled: boolean; draft: boolean; name: string; model: string | null; onPublish: () => void; hidePublish?: boolean
}) {
  const [review, setReview] = useState<PdfReview | null>()
  const [busy, setBusy] = useState<'generate' | 'publish'>()
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [published, setPublished] = useState(false)
  const [pdf, setPdf] = useState<PdfResource>()
  const path = equipmentApi(id)
  const eligible = draft || publicationId === revisionId
  const matches = review?.revisionId === revisionId && review?.editVersion === editVersion
  const running = Boolean(matches && review?.state === 'running')
  const file = matches && review?.state === 'ready' ? review.files[0] : undefined
  const resource = file ? { source: assetUrl(id, file.id), title: file.title, name: pdfName(name, model, file.title) } : undefined

  useEffect(() => {
    if (!eligible || disabled) return
    const controller = new AbortController()
    function refresh() {
      void adminFetch<PdfReview | null>(path + '/pdf', { signal: controller.signal }).then((next) => {
        if (!controller.signal.aborted) setReview(next)
      }).catch(() => {})
    }
    refresh()
    const timer = running || busy === 'generate' ? window.setInterval(refresh, 2000) : undefined
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [path, revisionId, editVersion, eligible, disabled, running, busy])

  async function act(action: 'generate' | 'publish') {
    setBusy(action)
    setError('')
    try {
      const expected = { revisionId, editVersion, publicationId }
      if (action === 'generate') setReview(await mutate<PdfReview>(path + '/pdf', 'POST', expected))
      else {
        await mutate(path + '/publish', 'POST', expected)
        setPublished(true)
        setConfirmed(false)
        onPublish()
      }
    } catch (reason) { setError((reason as Error).message) }
    finally { setBusy(undefined) }
  }

  return <section className="card admin-panel publishing-panel" aria-label="게시 및 통합 PDF">
    <h2>게시 및 통합 PDF</h2>
    {error && <p role="alert">{error}</p>}
    {published && <p role="status">게시했습니다. <a href={`/equipment/${slug}`}>공개 장비 상세페이지 열기</a></p>}
    {draft && !hidePublish && <>
      <p className="muted">수정본을 저장한 뒤 연결 파일을 <a href="/admin/materials?scope=working" target="_blank" rel="noreferrer">자료 관리</a>에서 확인하세요. 검증된 파일은 장비정보 게시와 함께 공개됩니다.</p>
      <div className="publishing-review">
        <a href={editUrl(id) + '/preview'} target="_blank" rel="noreferrer">사용자 화면 검토</a>
        <label className="publishing-confirm"><input type="checkbox" checked={confirmed} disabled={disabled || Boolean(busy)}
          onChange={(event) => setConfirmed(event.target.checked)} /> 사용자 화면과 공개할 연결 자료를 확인했습니다.</label>
        <button type="button" className="button button-primary" disabled={disabled || !confirmed || Boolean(busy)}
          onClick={() => void act('publish')}>{busy === 'publish' ? '게시 중…' : '검토한 수정본 게시'}</button>
      </div>
    </>}
    {eligible && <>
      {!error && review?.state === 'failed' && matches && <p role="alert">{review.error} 통합 PDF는 다시 시도할 수 있으며 장비정보는 별도로 게시할 수 있습니다.</p>}
      {review?.state === 'stale' && <p role="status">기존 통합 PDF는 최신 저장본과 다릅니다.</p>}
      {(busy === 'generate' || running) && <p role="status">통합 PDF를 생성하고 검증하는 중…</p>}
      <div className="admin-actions">
        <button type="button" className="button button-quiet" disabled={disabled || Boolean(busy) || running}
          onClick={() => void act('generate')}>{matches && review?.state === 'failed' ? '통합 PDF 생성 다시 시도' : file ? '통합 PDF 확인·갱신' : '통합 PDF 생성'}</button>
        {resource && !disabled && <PdfActions resource={resource} open={() => setPdf(resource)} />}
      </div>
    </>}
    {pdf && <PdfDialog resource={pdf} close={() => setPdf(undefined)} />}
  </section>
}
