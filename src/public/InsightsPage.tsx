import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { InsightCategory, InsightPost } from '../../shared/insights'
import { referenceFile } from '../../shared/operations'
import { pdfName } from '../../shared/pdf'
import type { DocumentItem } from '../../shared/public-equipment'
import { PdfDialog, type PdfResource } from '../pdf/PdfDialog'
import { SafeDocument } from './SafeDocument'
import { BackButton } from './BackButton'
import { usePublicData } from './use-public-data'
import { useTurnstile } from './VisitorTools'

function Suggestion({categories,siteKey}: {categories:InsightCategory[];siteKey:string|null}) {
  const [token,setToken] = useState('')
  const [status,setStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const {widget,reset} = useTurnstile(siteKey,setToken,setStatus)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    setBusy(true)
    try {
      const response = await fetch('/api/insights/suggestions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,token})})
      const result = await response.json()
      setStatus(response.ok ? '건의를 접수했습니다.' : result.error)
      if (response.ok) form.reset()
    } catch { setStatus('건의를 접수하지 못했습니다. 다시 시도하세요.') }
    finally { setBusy(false); setToken(''); reset() }
  }
  return <form className="card operations-form" id="suggestion" onSubmit={submit}>
    <h2>구조지식 건의하기</h2>
    <label>건의 제목<input name="title" required minLength={2} maxLength={150} /></label>
    <label>분류<select name="categoryId" required>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    <label>건의 내용<textarea name="message" required minLength={10} maxLength={2000} rows={5} /></label>
    <p className="muted">건의는 관리자에게 전달됩니다. 이름과 연락처 등 개인정보는 입력하지 마세요.</p>
    <div ref={widget} />
    {!siteKey && <p>현재 스팸 방지 확인을 이용할 수 없습니다.</p>}
    <button className="button button-primary" disabled={busy || !token}>건의 제출</button>
    {status && <p role="status">{status}</p>}
  </form>
}

function Detail({id}: {id:string}) {
  const result = usePublicData<Omit<InsightPost,'footnotes'> & {footnotes:DocumentItem['footnotes']}>('/api/insights/' + id)
  const [pdf,setPdf] = useState<PdfResource>()
  const counted = useRef(false)
  const item = result.status === 'ready' ? result.data : undefined
  useEffect(() => {
    if (item && !counted.current) {
      counted.current = true
      void fetch('/api/insights/' + id + '/view',{method:'POST'}).catch(() => {})
    }
  },[id,item])
  return <article className="card operations-form">
    <BackButton fallback="/insights" />
    {result.status === 'error' || result.status === 'missing' ? <p role="alert">게시글을 불러올 수 없습니다.</p> : !item ? <p role="status">불러오는 중…</p> : <>
      <h1>{item.title}</h1>
      <p className="muted">{item.category} · 작성 {item.createdAt.slice(0,10)} · 조회 {item.views.toLocaleString('ko-KR')}</p>
      <SafeDocument document={item.document} imageIds={item.imageIds ?? []} assetPath={asset => '/api/insights/' + id + '/files/' + asset}
        footnotes={item.footnotes} openReference={(referenceId,title)=>{
          const note=item.footnotes.find(row=>row.referenceId===referenceId)
          if (note?.version) setPdf({source:referenceFile(referenceId,note.version),title,name:pdfName(title),reference:true})
        }} />
      {pdf && <PdfDialog resource={pdf} close={()=>setPdf(undefined)} />}
    </>}
  </article>
}

export function InsightsPage({id}: {id?:string}) {
  return id ? <Detail id={id} /> : <Listing />
}

function Listing() {
  const params = new URLSearchParams(window.location.search)
  const result = usePublicData<{items:InsightPost[];categories:InsightCategory[];more:boolean;siteKey:string|null}>('/api/insights?' + params)
  const [suggesting,setSuggesting] = useState(false)
  useEffect(() => {
    if (!suggesting) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setSuggesting(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [suggesting])
  const page = Math.min(1000,Math.max(1,Math.trunc(Number(params.get('page')) || 1)))
  const data = result.status === 'ready' ? result.data : undefined
  function pageLink(next:number) {
    const query = new URLSearchParams(params)
    query.set('page',String(next))
    return '/insights?' + query
  }
  return <div className="public-stack">
    <BackButton fallback="/" />
    <section className="card operations-form">
      <div className="insight-heading"><h1>구조 인사이트</h1><button type="button" className="button button-primary" onClick={() => setSuggesting(true)}>구조지식 건의하기</button></div>
      <form action="/insights" className="insight-controls">
        <label>제목 및 내용 검색<input name="q" type="search" defaultValue={params.get('q') ?? ''} maxLength={100} /></label>
        {data && <label>분류<select name="category" defaultValue={params.get('category') ?? ''}>
          <option value="">전체</option>{data.categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>}
        <button className="button button-primary">검색</button>
      </form>
      {result.status === 'error' && <p role="alert">게시판을 불러올 수 없습니다.</p>}
      {result.status === 'loading' && <p role="status">불러오는 중…</p>}
      {data && <>{!data.items.length && <p>게시글이 없습니다.</p>}
        <ul className="insight-list">{data.items.map(item => <li key={item.id} className="content-row">
          <a href={'/insights/' + item.id}><strong>{item.pinned === 1 && '중요 · '}{item.title}</strong></a>
          <span className="muted">{item.category} · 작성 {item.createdAt.slice(0,10)} · 조회 {item.views.toLocaleString('ko-KR')}</span>
        </li>)}</ul>
        <nav className="insight-controls" aria-label="게시글 페이지">
          {page > 1 && <a className="button button-quiet" href={pageLink(page-1)}>이전</a>}
          {data.more && page < 1000 && <a className="button button-quiet" href={pageLink(page+1)}>다음</a>}
        </nav>
      </>}
    </section>
    {suggesting && data && <div className="suggestion-overlay" onClick={() => setSuggesting(false)}><div className="suggestion-panel" role="dialog" aria-modal="true" aria-label="구조지식 건의하기" onClick={event => event.stopPropagation()}><button type="button" className="button button-quiet" onClick={() => setSuggesting(false)}>닫기</button><Suggestion categories={data.categories} siteKey={data.siteKey} /></div></div>}
  </div>
}
