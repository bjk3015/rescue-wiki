import { ReferenceLibrary } from './ReferenceLibrary'
import { PdfDialog, type PdfResource } from '../pdf/PdfDialog'
import { pdfName } from '../../shared/pdf'
import { useState } from 'react'
import type { AssetInfo } from '../../shared/content-document'
import { assetUrl, editUrl, equipmentApi, mutate, useAdminData } from './admin-client'

type FileEntry = AssetInfo & { revisionId: string; editVersion: number; lifecycle: string }
const lifecycle:Record<string,string> = {published:'현재 게시본',working:'작업 중인 최신 자료',history:'이전 게시본 및 수정이력',unused:'미사용',cleanup:'정리 대상'}
const labels = { cover: '대표사진', inline_image: '본문 사진', uploaded_pdf: '업로드 PDF', generated_pdf: '생성 PDF' }

export function MaterialsPage() {
  const [pdf, setPdf] = useState<PdfResource>()
  const [scope,setScope] = useState('current')
  const [page, setPage] = useState(0)
  const [serial, setSerial] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const result = useAdminData<{ items: FileEntry[]; more: boolean; total: number; totalBytes: number }>(`/files?scope=${scope}&offset=${page * 50}&refresh=${serial}`)
  async function approve(item: FileEntry) {
    if (!window.confirm('저작권과 외부 공개 가능 여부를 확인했습니까? 확인한 파일의 공개를 승인합니다.')) return
    setBusy(true)
    setMessage('')
    try {
      const params = new URLSearchParams({ revisionId: item.revisionId, editVersion: String(item.editVersion) })
      await mutate(equipmentApi(item.equipmentId) + '/files/' + encodeURIComponent(item.id) + '?' + params)
      setMessage('파일 공개를 승인했습니다.')
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setSerial((previous) => previous + 1)
      setBusy(false)
    }
  }
  return <div className="admin-stack">
    <header className="admin-title"><h1>자료 관리</h1></header>
    <ReferenceLibrary />
    {message && <p role="status">{message}</p>}
    <section className="card admin-panel"><h2>장비 파일</h2>
      <label>표시 범위 <select value={scope} onChange={event => { setScope(event.target.value); setPage(0) }}>
        <option value="current">현재 사용 중</option><option value="originals">직접 업로드한 원본 PDF</option>
        {Object.entries(lifecycle).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {result?.data && <p>{result.data.total}개 · {(result.data.totalBytes/1024**2).toLocaleString('ko-KR',{maximumFractionDigits:2})} MiB</p>}
      {scope === 'cleanup' && <p><a href="/admin/backup">실패한 생성 작업 및 백업 기록 확인</a></p>}
      {result?.error && <p role="alert">{result.error}</p>}
      {!result && <p role="status">불러오는 중…</p>}
      {result?.data?.items.length === 0 && <p className="muted">등록된 파일이 없습니다.</p>}
      <ul className="content-list">{result?.data?.items.map((item) => <li className="content-row" key={item.equipmentId + ':' + item.id}>
        <h2>{item.name}</h2>
        <p className="muted">{labels[item.kind]} · {lifecycle[item.lifecycle]} · {(item.size / 1024).toLocaleString('ko-KR', { maximumFractionDigits: 1 })} KiB
          {' · '}{{ approved: '공개 승인', private: '비공개', revoked: '승인 취소' }[item.state]}{!item.verified && ' · 이전에 등록된 파일'}{!item.linked && ' · 현재 수정본 연결 없음'}</p>
        <div className="content-controls">
          <a href={editUrl(item.equipmentId)}>{item.equipmentName}</a>
          {item.state !== 'revoked' && Boolean(item.verified || item.linked) && <>
            {item.kind.endsWith('_pdf') ? <button type="button" className="button button-quiet" onClick={() => setPdf({
              source: assetUrl(item.equipmentId, item.id), title: item.name, name: item.name.endsWith('.pdf') ? item.name : pdfName(item.name),
            })}>PDF 미리보기</button> : <a href={assetUrl(item.equipmentId, item.id)} target="_blank" rel="noreferrer">미리보기</a>}
            <a href={assetUrl(item.equipmentId, item.id) + '?download'} download>다운로드</a>
            {item.state === 'private' && Boolean(item.verified) && <button type="button" className="button button-quiet"
              disabled={busy} onClick={() => void approve(item)}>공개 승인</button>}
          </>}
        </div>
      </li>)}</ul>
      <nav className="content-controls" aria-label="자료 목록 페이지">
        {page > 0 && <button type="button" className="button button-quiet" onClick={() => setPage(page - 1)}>이전</button>}
        {result?.data?.more && <button type="button" className="button button-quiet" onClick={() => setPage(page + 1)}>다음</button>}
      </nav>
    </section>
    {pdf && <PdfDialog resource={pdf} close={() => setPdf(undefined)} />}
  </div>
}
