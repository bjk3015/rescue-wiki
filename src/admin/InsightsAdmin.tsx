import { lazy, Suspense, useState, type FormEvent } from 'react'
import { emptyDocument, type ContentNode } from '../../shared/content-document'
import { insightStates, suggestionStates, type InsightCategory, type InsightPost } from '../../shared/insights'
import { SafeDocument } from '../public/SafeDocument'
import { useUnsavedWarning } from './useUnsavedWarning'
import type { FootnoteLink } from '../../shared/reference'
import { adminFetch, mutate, useAdminData } from './admin-client'
const DocumentEditor = lazy(() => import('./DocumentEditor').then(module => ({default:module.DocumentEditor})))

const route = '/insights'
const screen = '/admin/insights'

function Edit({item,categories,dirty,onDirty}: {item?:InsightPost;categories:InsightCategory[];dirty:boolean;onDirty:()=>void}) {
  const [document,setDocument] = useState<ContentNode>(item ? JSON.parse(item.document) : emptyDocument)
  const [footnotes,setFootnotes] = useState<FootnoteLink[]>(item?.footnotes ?? [])
  const [preview,setPreview] = useState(false)
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const [uploaded,setUploaded] = useState(false)
  const [uploading,setUploading] = useState(false)
  const allowNavigation = useUnsavedWarning(dirty || busy || uploading)
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (uploading || busy) return
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const state = button?.value ?? 'draft'
    if (['deleted','private','published'].includes(state) && !window.confirm(state === 'deleted'
      ? '이 게시글을 삭제하시겠습니까? 목록에서 복원할 수 있습니다.'
      : state === 'private' ? '공개 화면에서 게시글을 숨기겠습니까?' : '수정본과 외부 공개 가능 여부를 확인했습니까?')) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    try {
      const {id} = await mutate<{id:string}>(route + (item ? '/' + item.id : ''),item ? 'PUT' : 'POST',{
        title:data.title,categoryId:data.categoryId,document,footnotes,state,pinned:data.pinned === 'on',version:item?.version,
      })
      allowNavigation.current = true
      window.location.assign(screen + '?id=' + id)
    } catch (error) { setStatus((error as Error).message); setBusy(false) }
  }
  return <form className="card operations-form" onSubmit={save}>
    <h2>{item ? '게시글 편집' : '게시글 작성'}</h2>
    {item && <p>현재 상태 {insightStates[item.state]}{item.publishedVersion != null && ` · 공개본 버전 ${item.publishedVersion}`}</p>}
    <label>제목<input name="title" required minLength={2} maxLength={150} defaultValue={item?.title} onChange={onDirty} /></label>
    <label>분류<select name="categoryId" required defaultValue={item?.categoryId} onChange={onDirty}>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    <label><input name="pinned" type="checkbox" defaultChecked={item?.pinned === 1} onChange={onDirty} /> 중요 게시글 상단 고정</label>
    {item && item.state !== 'deleted' ? <Suspense fallback={<p role="status">편집기를 불러오는 중…</p>}><DocumentEditor id={item.id} value={document} footnotes={footnotes} onChange={(value,notes)=>{setDocument(value);setFootnotes(notes);onDirty()}}
      disabled={busy} imagePath={asset => '/api/admin/insights/' + item.id + '/files/' + asset}
      upload={async (_kind,file) => {
        setUploading(true)
        try {
          const asset = await adminFetch<{id:string}>('/insights/' + item.id + '/files',{
            method:'POST',body:file,headers:{'Content-Type':file.type,'X-Rescue-CSRF':'1'},
          })
          setUploaded(true)
          onDirty()
          return asset.id
        } finally { setUploading(false) }
      }} /></Suspense> : !item && <p>초안을 만든 뒤 본문과 사진을 편집할 수 있습니다.</p>}
    {item && item.state !== 'deleted' && <>
      <button type="button" className="button button-quiet" onClick={()=>setPreview(!preview)} aria-expanded={preview}>수정본 미리보기</button>
      {preview && <SafeDocument document={JSON.stringify(document)} imageIds={imageIds(document)}
        assetPath={asset=>routePhoto(item.id,asset)} />}
    </>}
    {uploading && <p role="status">파일 업로드 중…</p>}
    {dirty && !uploading && <p role="status">{uploaded ? '업로드한 사진은 수정본을 저장하거나 게시할 때 본문에 연결됩니다.' : '저장하지 않은 변경사항이 있습니다.'}</p>}
    <div className="content-controls">
      {item?.state === 'deleted' ? <button className="button button-primary" value="private" formNoValidate disabled={busy || uploading || dirty}>비공개로 복원</button> : <>
        <button className="button button-quiet" value="draft" disabled={busy || uploading}>{item ? '수정본 저장' : '초안 만들기'}</button>
        {item && <>
          <button className="button button-primary" value="published" disabled={busy || uploading}>{item.publishedVersion != null ? '재게시' : '게시'}</button>
          <button className="button button-quiet" value="private" formNoValidate disabled={busy || uploading || dirty}>비공개</button>
          <button className="button button-quiet" value="deleted" formNoValidate disabled={busy || uploading || dirty}>삭제</button>
        </>}
      </>}
    </div>
    {status && <p role="alert">{status}</p>}
  </form>
}

const routePhoto = (id:string, asset:string) => '/api/admin/insights/' + id + '/files/' + asset
function imageIds(node:ContentNode): string[] {
  const own = node.type === 'image' && typeof node.attrs?.assetId === 'string' ? [node.attrs.assetId] : []
  return [...own,...(node.content ?? []).flatMap(imageIds)]
}

type Revision = {version:number;title:string;publishedAt:string;current:number;document:string}

function InsightHistory({item,dirty}: {item:InsightPost;dirty:boolean}) {
  const [selected,setSelected] = useState<number>()
  const [offset,setOffset] = useState(0)
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const base = route + '/' + item.id + '/history'
  const list = useAdminData<{items:Revision[];more:boolean}>(base+'?offset='+offset)
  const detail = useAdminData<Revision>(selected === undefined ? null : base + '/' + selected)
  async function restore(version:number) {
    if (!window.confirm('선택한 게시본을 현재 작업용 수정본으로 복원하시겠습니까?')) return
    setBusy(true)
    try {
      await mutate(base + '/' + version,'POST',{version:item.version,confirmation:'restore'})
      window.location.assign(screen + '?id=' + item.id)
    } catch (error) {setMessage((error as Error).message);setBusy(false)}
  }
  if (list?.error) return <p role="alert">{list.error}</p>
  if (!list?.data || (!list.data.items.length && !offset)) return null
  return <section className="card operations-form"><h2>게시 이력</h2>
    <ul className="content-list">{list.data.items.map(row=><li key={row.version}>
      <button type="button" className="button button-quiet" onClick={()=>setSelected(row.version)}>{row.title} · 버전 {row.version}</button>
      {' · '}{row.publishedAt}{Boolean(row.current) && ' · 현재 공개본'}
    </li>)}</ul>
    <nav className="content-controls" aria-label="게시 이력 페이지">
      {offset>0 && <button type="button" className="button button-quiet" onClick={()=>{setSelected(undefined);setOffset(offset-50)}}>이전</button>}
      {list.data.more && <button type="button" className="button button-quiet" onClick={()=>{setSelected(undefined);setOffset(offset+50)}}>다음</button>}
    </nav>
    {detail?.error && <p role="alert">{detail.error}</p>}
    {detail?.data && <><h3>{detail.data.title}</h3>
      <SafeDocument document={detail.data.document} imageIds={imageIds(JSON.parse(detail.data.document))}
        assetPath={asset=>routePhoto(item.id,asset)} />
      {item.state !== 'deleted' && <button type="button" className="button button-quiet" disabled={busy || dirty}
        onClick={()=>void restore(detail.data!.version)}>이 버전을 수정본으로 복원</button>}
    </>}
    {message && <p role="alert">{message}</p>}
  </section>
}

type Suggestion = {id:string;title:string;message:string;category:string;state:keyof typeof suggestionStates}

export function InsightsAdmin({url}: {url:URL}) {
  const [refresh,setRefresh] = useState(0)
  const [dirty,setDirty] = useState(false)
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [offset,setOffset] = useState(0)
  const [suggestionOffset,setSuggestionOffset] = useState(0)
  const selected = url.searchParams.get('id')
  const list = useAdminData<{items:InsightPost[];categories:InsightCategory[]}>(route + '?refresh=' + refresh + '&offset=' + offset)
  const item = useAdminData<InsightPost>(selected && selected !== 'new' ? route + '/' + selected : null)
  const suggestions = useAdminData<Suggestion[]>(route + '/suggestions?refresh=' + refresh + '&offset=' + suggestionOffset)
  async function change(path:string,method:'PUT'|'POST',data:Record<string,unknown>) {
    setBusy(true)
    try {
      await mutate(path,method,data)
      setNotice('저장했습니다.')
      setRefresh(value => value + 1)
    } catch (error) { setNotice((error as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="admin-stack">
    <header className="admin-title"><h1>구조 인사이트 관리</h1><a className="button button-primary" href={screen + '?id=new'}>게시글 작성</a></header>
    {(list?.error || item?.error || suggestions?.error) && <p role="alert">{list?.error ?? item?.error ?? suggestions?.error}</p>}
    {notice && <p role="status">{notice}</p>}
    {list?.data && (selected === 'new' || item?.data) && <Edit key={`edit-${selected}`} item={item?.data} categories={list.data.categories} dirty={dirty} onDirty={() => setDirty(true)} />}
    {item?.data && <InsightHistory key={`history-${item.data.id}`} item={item.data} dirty={dirty} />}
    <section className="card operations-form"><h2>게시글</h2>
      {!list?.data?.items.length && <p>표시할 게시글이 없습니다.</p>}
      <ul className="content-list">{list?.data?.items.map(row => <li key={row.id}><a href={screen + '?id=' + row.id}>{row.title}</a> · {insightStates[row.state]}</li>)}</ul>
      <nav className="content-controls" aria-label="관리 게시글 페이지">
        {offset > 0 && <button className="button button-quiet" onClick={() => setOffset(offset-50)}>이전</button>}
        {list?.data?.items.length === 50 && <button className="button button-quiet" onClick={() => setOffset(offset+50)}>다음</button>}
      </nav>
    </section>
    <section className="card operations-form"><h2>게시글 분류</h2>
      {[...(list?.data?.categories ?? []),{id:'',name:''}].map(row => <form className="content-controls" key={row.id} onSubmit={event => {
        event.preventDefault()
        void change(route + '/categories','POST',{id:row.id || undefined,name:new FormData(event.currentTarget).get('name')})
      }}><label>{row.id ? '분류 이름' : '새 분류'}<input name="name" required minLength={2} maxLength={60} defaultValue={row.name} /></label>
        <button className="button button-quiet" disabled={busy}>{row.id ? '이름 저장' : '분류 추가'}</button></form>)}
    </section>
    <section className="card operations-form"><h2>구조지식 건의 접수</h2>
      {!suggestions?.data?.length && <p>표시할 건의가 없습니다.</p>}
      {suggestions?.data?.map(row => <article className="content-row" key={row.id}>
        <h3>{row.title}</h3><p>{row.category}</p><p style={{whiteSpace:'pre-wrap'}}>{row.message}</p>
        <label>처리 상태<select disabled={busy} value={row.state} onChange={event => void change(route + '/suggestions/' + row.id,'PUT',{state:event.target.value})}>
          {Object.entries(suggestionStates).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      </article>)}
      <nav className="content-controls" aria-label="건의 페이지">
        {suggestionOffset > 0 && <button className="button button-quiet" onClick={() => setSuggestionOffset(suggestionOffset-50)}>이전</button>}
        {suggestions?.data?.length === 50 && <button className="button button-quiet" onClick={() => setSuggestionOffset(suggestionOffset+50)}>다음</button>}
      </nav>
    </section>
  </div>
}
