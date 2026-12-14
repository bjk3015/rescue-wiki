import {SelectedFile} from './SelectedFile'
import { useState, type FormEvent } from 'react'
import { pdfName } from '../../shared/pdf'
import { referencePath, type ReferenceDetail, type ReferenceEntry } from '../../shared/reference'
import { PdfActions, PdfDialog, type PdfResource } from '../pdf/PdfDialog'
import { adminFetch, editUrl, mutate, useAdminData } from './admin-client'

interface Fields { title: string; source: string; description: string; note: string }
function fieldsFor(entry?: ReferenceEntry): Fields {
  return { title: entry?.title ?? '', source: entry?.source ?? '', description: entry?.description ?? '', note: '' }
}

export function ReferenceLibrary() {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [serial, setSerial] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [pdf, setPdf] = useState<PdfResource>()
  const list = useAdminData<{ items: ReferenceEntry[]; more: boolean }>(`/references?q=${encodeURIComponent(search)}&offset=${page * 50}&refresh=${serial}`)
  const detail = useAdminData<ReferenceDetail>(selected && selected !== 'new' ? `${referencePath(selected)}?refresh=${serial}` : null)
  const next = detail?.data?.versions?.[0]
  function changed(id: string) { setSelected(id); setSerial((value) => value + 1) }

  return <section className="card admin-panel admin-stack" aria-labelledby="references-title">
    <h2 id="references-title">공통 참고자료</h2>
    <form className="reference-search" onSubmit={(event) => { event.preventDefault(); setSearch(query); setPage(0) }}>
      <label>참고자료 검색<input value={query} maxLength={200} onChange={(event) => setQuery(event.target.value)} /></label>
      <button className="button button-quiet">검색</button>
      <button type="button" className="button button-primary" onClick={() => setSelected('new')}>신규 참고자료</button>
    </form>
    {list?.error && <p role="alert">{list.error}</p>}
    {!list && <p role="status">참고자료를 불러오는 중…</p>}
    {list?.data?.items.length === 0 && <p className="muted">검색 조건에 맞는 참고자료가 없습니다.</p>}
    <ul className="content-list">{list?.data?.items.map((entry) => <li className="content-row" key={entry.referenceId}>
      <h3>{entry.title}</h3>
      <p className="muted">{entry.source || '출처 미입력'} · {entry.publishedId === entry.id ? '공개' : entry.publishedId ? '공개 중 · 새 버전 검토 대기' : '비공개'}</p>
      <button type="button" className="button button-quiet" onClick={() => setSelected(entry.referenceId)}>수정 및 이력</button>
    </li>)}</ul>
    <div className="admin-actions">
      {page > 0 && <button type="button" className="button button-quiet" onClick={() => setPage(page - 1)}>이전 참고자료</button>}
      {list?.data?.more && <button type="button" className="button button-quiet" onClick={() => setPage(page + 1)}>다음 참고자료</button>}
    </div>
    {selected && <section className="content-row" aria-label="참고자료 상세">
      <header className="admin-actions"><h3>{selected === 'new' ? '신규 참고자료 등록' : '참고자료 수정 및 이력'}</h3>
        <button type="button" className="button button-quiet" onClick={() => setSelected(null)}>상세 닫기</button></header>
      {selected !== 'new' && detail?.error && <p role="alert">{detail.error}</p>}
      {selected !== 'new' && !detail && <p role="status">버전 이력을 불러오는 중…</p>}
      {(selected === 'new' || next) && <ReferenceForm key={next?.id ?? 'new'} current={next} changed={changed} />}
      {next && <>
        <p className="muted">등록 {detail?.data?.versions.at(-1)?.createdAt.slice(0, 10)} · 최근 수정 {next.createdAt.slice(0, 10)}</p>
        {next.publishedId && <a href={referencePath(next.referenceId)} target="_blank" rel="noreferrer">공개 고정 주소 열기</a>}
        <h4>연결된 장비</h4>
        <ul>{detail?.data?.equipment.map(({ id, name, published }) => <li key={id}><a href={editUrl(id)}>{name}</a> · {published ? '공개본에서 참조' : '수정본에서 참조'}</li>)}</ul>
        {detail?.data?.equipment.length === 0 && <p className="muted">현재 연결된 장비가 없습니다.</p>}
        <h4>수정이력</h4>
        <ol className="content-list">{detail?.data?.versions.map((entry) => {
          const resource = { source: `/api/admin${referencePath(entry.referenceId)}/files/${encodeURIComponent(entry.id)}`, title: entry.title, name: pdfName(entry.title), reference: true }
          return <li className="content-row" key={entry.id}><strong>버전 {entry.version} · {entry.title}</strong>
            <p>{entry.createdAt.slice(0, 10)} · {entry.id === entry.publishedId ? '현재 공개' : '비공개 이력'}</p>
            {entry.note && <p>{entry.note}</p>}
            <PdfActions label="PDF 미리보기" resource={resource} open={() => setPdf(resource)} />
          </li>
        })}</ol>
      </>}
    </section>}
    {pdf && <PdfDialog resource={pdf} close={() => setPdf(undefined)} />}
  </section>
}

function ReferenceForm({ current, changed }: { current?: ReferenceEntry; changed: (id: string) => void }) {
  const [fields, setFields] = useState(() => fieldsFor(current))
  const [file, setFile] = useState<File>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const path = current ? referencePath(current.referenceId) : '/references'
  const inputs = [['title', '자료 제목', 200], ['source', '자료 출처', 500], ['description', '자료 설명', 3000], ['note', '수정 메모', 2000]] as const

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const metadata = { ...fields, ...(file ? { name: file.name } : {}), ...(current ? { base: current.id } : {}) }
      const result = await adminFetch<{ id: string }>(path, {
        method: current ? 'PUT' : 'POST', body: file,
        headers: { 'X-Rescue-CSRF': '1', 'X-Rescue-Reference': encodeURIComponent(JSON.stringify(metadata)),
          ...(file ? { 'Content-Type': 'application/pdf' } : {}) },
      })
      changed(result.id)
    } catch (reason) { setError((reason as Error).message) }
    finally { setBusy(false) }
  }
  async function approve() {
    if (!current || !window.confirm('PDF 원본의 내용, 저작권과 외부 공개 가능 여부를 확인했습니까?')) return
    setBusy(true)
    setError('')
    try { await mutate(path + '/approve', 'POST', { versionId: current.id, publishedId: current.publishedId }); changed(current.referenceId) }
    catch (reason) { setError((reason as Error).message) }
    finally { setBusy(false) }
  }
  return <form className="reference-editor" onSubmit={(event) => void save(event)}>
    {inputs.map(([key, label, max]) => <label key={key}>{label}{max > 500
      ? <textarea rows={2} value={fields[key]} maxLength={max} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} />
      : <input required={key === 'title'} value={fields[key]} maxLength={max} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} />}</label>)}
    <SelectedFile label={current ? 'PDF 파일 교체' : 'PDF 파일'} kind="pdf" value={file} accept="application/pdf,.pdf" required={!current} onChange={selected=>setFile(selected??undefined)}/>
    <div className="admin-actions">
      <button type="submit" className="button button-primary" disabled={busy || !fields.title.trim()}>{current ? '새 버전 저장' : '참고자료 등록'}</button>
      {current && current.publishedId !== current.id && <button type="button" className="button button-quiet" disabled={busy}
        onClick={() => void approve()}>검토한 버전 게시</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </form>
}
