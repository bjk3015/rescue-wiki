import { MeasurementDetail } from '../public/MeasurementPage'
import { MeasurementAdmin } from './MeasurementAdmin'
import { CertificateLibrary, ProjectList, ProjectDetail } from './MeasurementCalibration'
import { MeasurementDevices, MeasurementDeviceEditor, MeasurementSettings } from './MeasurementDevices'
import { MeasurementExcel } from './MeasurementExcel'
import { UsagePanel } from './UsagePanel'
import { InsightsAdmin } from './InsightsAdmin'
import { BackupPage, HistoryPage, OperationsMetrics, QrPage, ReportsPage, SettingsPage, StatisticsPage, TrashPage } from './OperationsPages'
import {
  Archive, BarChart3, ClipboardList, Files, Home, KeyRound, LayoutDashboard, LogOut, MessageSquareWarning, Plus, Settings,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AdminCategory, AdminDetail, AdminEquipment } from '../../shared/admin-equipment'
import type { EquipmentDetail } from '../../shared/public-equipment'
import { EquipmentArticle } from '../public/EquipmentPage'
import { EquipmentPhoto } from '../public/EquipmentResults'
import { adminFetch, assetUrl, editUrl, equipmentApi, mutate, useAdminData } from './admin-client'
import { EquipmentEditor } from './EquipmentEditor'
import { MaterialsPage } from './MaterialsPage'
import { derivePasswordProof, makePasswordSalt, passwordIterations } from './password-proof'
import './admin.css'

const menus = [
  ['구조 인사이트', '/admin/insights', ClipboardList],
  ['대시보드', '/admin', LayoutDashboard],
  ['장비 관리', '/admin/equipment', ClipboardList],
  ['측정장비 관리', '/admin/measurements', ClipboardList],
  ['실물장비 현황', '/admin/measurements/devices', ClipboardList],
  ['검·교정 사업', '/admin/measurements/projects', ClipboardList],
  ['성적서', '/admin/measurements/certificates', Files],
  ['자료 관리', '/admin/materials', Files],
  ['오류 및 수정 요청', '/admin/requests', MessageSquareWarning],
  ['QR코드', '/admin/qr', ClipboardList],
  ['백업 관리', '/admin/backup', Archive],
  ['통계', '/admin/statistics', BarChart3],
  ['휴지통', '/admin/trash', Archive],
  ['환경설정', '/admin/settings', Settings],
  ['관리자 비밀번호', '/admin/password', KeyRound],
] as const

const newLink = <a className="button button-primary" href="/admin/equipment/new"><Plus size={18} aria-hidden="true" /> 신규 장비 등록</a>

function Notice({ error }: { error?: string }) {
  return <section className="card admin-panel" role={error ? 'alert' : 'status'}>
    <p>{error ?? '불러오는 중…'}</p>
    {error && <button className="button button-quiet" onClick={() => window.location.reload()}>다시 불러오기</button>}
  </section>
}

function PasswordPage({shared}:{shared:boolean}) {
  const [currentPassword,setCurrentPassword]=useState('')
  const [password,setPassword]=useState('')
  const [confirm,setConfirm]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  async function submit(event:React.FormEvent) {
    event.preventDefault()
    if(password!==confirm){setMessage('새 비밀번호 확인이 일치하지 않습니다.');return}
    if(password.trim().length<14||password.length>128){setMessage('새 비밀번호는 14~128자로 입력하세요.');return}
    if(shared&&password===currentPassword){setMessage('기존 비밀번호와 다른 값을 입력하세요.');return}
    setBusy(true);setMessage('')
    try {
      const settings=await adminFetch<{salt:string|null;iterations:number}>('/password')
      if(shared&&!settings.salt)throw new Error('기존 비밀번호 설정을 확인할 수 없습니다.')
      const currentProof=shared ? await derivePasswordProof(currentPassword,settings.salt!,settings.iterations) : ''
      const newSalt=makePasswordSalt()
      const newProof=await derivePasswordProof(password,newSalt,passwordIterations)
      const result=await mutate<{changed:boolean;loginRequired:boolean}>('/password','POST',{currentProof,newProof,newSalt})
      setCurrentPassword('');setPassword('');setConfirm('')
      if(result.loginRequired)window.location.assign('/staff-login')
      else setMessage('공용 비밀번호를 변경했습니다. 기존 공용 로그인 세션은 모두 종료됐습니다.')
    } catch(error){setMessage((error as Error).message)}
    finally {setBusy(false)}
  }
  return <div className="admin-stack"><header className="admin-title"><h1>관리자 비밀번호</h1></header>
    <section className="card admin-panel"><p>중부소방서 공용 비밀번호를 설정하거나 변경합니다. 변경하면 기존 공용 로그인 세션이 모두 종료됩니다.</p>
      <form className="admin-form" onSubmit={event=>void submit(event)}>
        {shared&&<label>현재 비밀번호<input type="password" autoComplete="current-password" value={currentPassword}
          onChange={event=>setCurrentPassword(event.target.value)} required /></label>}
        <label>새 비밀번호 (14~128자)<input type="password" autoComplete="new-password" minLength={14} maxLength={128}
          value={password} onChange={event=>setPassword(event.target.value)} required /></label>
        <label>새 비밀번호 확인<input type="password" autoComplete="new-password" value={confirm}
          onChange={event=>setConfirm(event.target.value)} required /></label>
        <button className="button button-primary" disabled={busy}>{busy?'저장 중…':'비밀번호 변경'}</button>
        {message&&<p role={message.includes('변경했습니다')?'status':'alert'}>{message}</p>}
      </form>
      {!shared&&<p className="muted">Access 총괄관리자는 기존 비밀번호를 몰라도 재설정할 수 있습니다.</p>}
    </section></div>
}

function Status({ item }: { item: AdminEquipment }) {
  return <span className="admin-status">
    <span className={item.publicationId ? 'admin-badge admin-badge-public' : 'admin-badge'}>{item.publicationId ? '공개' : '비공개'}</span>
    {item.draftId && <span className="admin-badge">수정본 있음</span>}
  </span>
}

function dateText(value: string) {
  const date = new Date(value.replace(' ', 'T') + 'Z')
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short',
  })
}

function Dashboard() {
  const result = useAdminData<{ counts: { total: number; published: number; private: number; drafting: number }; recent: AdminEquipment[] }>('/dashboard')
  const counts = result?.data?.counts
  return <div className="admin-stack">
    <header className="admin-title"><h1>대시보드</h1>{newLink}</header>
    <OperationsMetrics />
    <UsagePanel />
    {counts && result.data ? <>
      <dl className="admin-metrics">
        {([['전체 등록', counts.total], ['공개', counts.published], ['비공개', counts.private], ['수정 작업 중', counts.drafting]] as const)
          .map(([label, count], index) => <div className="card admin-panel" key={label}><dt><a href={'/admin/equipment' + ['', '?state=public', '?state=private', '?state=draft'][index]}>{label}</a></dt><dd>{count}건</dd></div>)}
      </dl>
      <p className="muted">수정 작업 중에는 비공개 임시저장과 공개 장비의 별도 수정본이 포함됩니다. 공개·비공개 집계와 중복됩니다.</p>
      <section className="card admin-panel">
        <h2>최근 등록 및 수정 장비</h2>
        {result.data.recent.length ? <ul className="admin-recent">{result.data.recent.map((item) => <li key={item.id}>
          <a href={editUrl(item.id)}>{item.name}</a><Status item={item} /><span className="muted">{dateText(item.updatedAt)}</span>
        </li>)}</ul> : <p className="muted">등록된 장비가 없습니다.</p>}
      </section>
    </> : <Notice error={result?.error} />}
  </div>
}

function EquipmentList({ url }: { url: URL }) {
  const params = url.searchParams
  const result = useAdminData<{ items: AdminEquipment[]; total: number; page: number }>('/equipment' + url.search)
  const categories = useAdminData<AdminCategory[]>('/categories')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const data = result?.data
  function pageLink(page: number) {
    const next = new URLSearchParams(params)
    next.set('page', String(page))
    return '/admin/equipment?' + next.toString()
  }
  async function action(item: AdminEquipment, operation: 'duplicate' | 'trash' | 'unpublish') {
    if (busy) return
    if (operation === 'trash' && !window.confirm(`“${item.name}”을 휴지통으로 이동할까요?`)) return
    if (operation === 'unpublish' && !window.confirm(`“${item.name}”의 공개 조회와 연결 파일 접근을 제한할까요?`)) return
    setBusy(true)
    setError('')
    try {
      const response = await mutate<{ id?: string; omitted?: number }>(equipmentApi(item.id) + '/' + operation, 'POST', { revisionId: item.revisionId, editVersion: item.editVersion })
      if (response.id) window.location.assign(editUrl(response.id) + (response.omitted ? '?omitted=' + response.omitted : ''))
      else window.location.assign(pageLink(1))
    } catch (reason) {
      setError((reason as Error).message)
      setBusy(false)
    }
  }
  return <div className="admin-stack">
    <header className="admin-title"><h1>장비 관리</h1>{newLink}</header>
    <form className="card admin-panel admin-filters" action="/admin/equipment">
      <label>장비 검색<input name="q" maxLength={200} defaultValue={params.get('q') ?? ''} placeholder="장비명, 제조사, 모델명, 별칭, 분류번호" /></label>
      <label>분류<select name="category" key={categories?.data ? 'ready' : 'loading'} defaultValue={params.get('category') ?? ''} disabled={!categories?.data}>
        <option value="">전체 분류</option>{categories?.data?.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
      </select></label>
      <label>상태<select name="state" defaultValue={params.get('state') ?? ''}>
        <option value="">전체 상태</option><option value="public">공개</option><option value="private">비공개</option><option value="draft">수정 중</option>
      </select></label>
      <label>정렬<select name="sort" defaultValue={params.get('sort') ?? ''}>
        <option value="">최근 수정순</option><option value="created">최근 등록순</option><option value="name">장비명순</option>
      </select></label>
      <button className="button button-primary">검색</button>
    </form>
    {categories?.error && <p role="alert">{categories.error}</p>}
    {error && <p role="alert">{error}</p>}
    {!data ? <Notice error={result?.error} /> : <>
      <p className="muted">검색 결과 {data.total}건</p>
      {data.items.length ? <ul className="card admin-list">{data.items.map((item) => <li key={item.id}>
        <EquipmentPhoto id={item.coverId} assetPath={(asset) => assetUrl(item.id, asset)} />
        <div><h2><a href={editUrl(item.id)}>{item.name}</a></h2>
          <p className="muted">제조사 {item.manufacturer ?? '미등록'} · 모델명 {item.model ?? '미등록'}</p>
          <p className="muted">분류번호 {item.categoryCode} · 최종 수정 {dateText(item.updatedAt)}</p>
          <Status item={item} />
        </div>
        <div className="admin-actions">
          <a className="button button-quiet" href={editUrl(item.id)}>수정</a>
          <button className="button button-quiet" disabled={busy} onClick={() => void action(item, 'duplicate')}>복제</button>
          {item.publicationId && <button className="button button-quiet" disabled={busy} onClick={() => void action(item, 'unpublish')}>비공개 전환</button>}
          <button className="button button-quiet" disabled={busy} onClick={() => void action(item, 'trash')}>휴지통 이동</button>
        </div>
      </li>)}</ul> : <section className="card admin-panel">
        <p>이 조건에 해당하는 장비가 없습니다.</p><a href="/admin/equipment">검색 조건 초기화</a>
      </section>}
      <nav className="admin-actions" aria-label="장비 목록 페이지">
        {data.page > 1 && <a className="button button-quiet" href={pageLink(data.page - 1)}>이전</a>}
        <span>{data.page} / {Math.max(1, Math.ceil(data.total / 20))} 페이지</span>
        {data.page * 20 < data.total && <a className="button button-quiet" href={pageLink(data.page + 1)}>다음</a>}
      </nav>
    </>}
  </div>
}

function NewEquipment() {
  const categories = useAdminData<AdminCategory[]>('/categories')
  return categories?.data ? <EquipmentEditor categories={categories.data} /> : <Notice error={categories?.error} />
}

function EditEquipment({ id, expired, renew }: { id: string; expired: boolean; renew: () => Promise<void> }) {
  const item = useAdminData<AdminDetail>(equipmentApi(id))
  const categories = useAdminData<AdminCategory[]>('/categories')
  return item?.data && categories?.data ? <EquipmentEditor key={id} item={item.data} categories={categories.data} expired={expired} renew={renew} />
    : <Notice error={item?.error ?? categories?.error} />
}

function Preview({ id, published, review }: { id: string; published: boolean; review: string | null }) {
  const result = useAdminData<EquipmentDetail>(equipmentApi(id) + '/preview' + (published ? '?version=published' : review ? `?review=${encodeURIComponent(review)}` : ''))
  return <div className="admin-stack">
    <header className="card admin-panel admin-title"><strong>{published ? '현재 공개본' : '작업용 데이터'} · 관리자 미리보기</strong>
      <a className="button button-quiet" href={editUrl(id)}>장비 수정으로 돌아가기</a>
    </header>
    {result?.data ? <EquipmentArticle item={result.data} assetPath={(asset) => assetUrl(id, asset, published)} />
      : <Notice error={result?.error} />}
  </div>
}

export function AdminPage({ url }: { url: URL }) {
  const session = useAdminData<{ email: string; expiresAt: number; authMethod?:string }>('/session')
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState('')
  const [renewedExpiry, setRenewedExpiry] = useState<number>()
  const expiresAt = renewedExpiry ?? session?.data?.expiresAt
  async function renew() {
    const next = await adminFetch<{ expiresAt: number }>('/session')
    setRenewedExpiry(next.expiresAt)
    setExpired(false)
  }
  useEffect(() => {
    const expire = () => setExpired(true)
    const check = () => { if (expiresAt && Date.now() >= expiresAt * 1000) expire() }
    window.addEventListener('admin-expired', expire)
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload()
      else check()
    }
    window.addEventListener('pageshow', restore)
    const timer = expiresAt ? window.setInterval(check, 1000) : undefined
    return () => {
      window.removeEventListener('admin-expired', expire)
      window.removeEventListener('pageshow', restore)
      window.clearInterval(timer)
    }
  }, [expiresAt])

  const path = url.pathname.replace(/\/$/, '')
  const active = menus.find(([, href]) => path === href || (href !== '/admin' && path.startsWith(href + '/')))
  const historyRoute = /^\/admin\/equipment\/([\w-]+)\/history$/.exec(path)
  const itemRoute = /^\/admin\/equipment\/([\w-]+)(\/preview)?$/.exec(path)
  let content
  if (path === '/admin') content = <Dashboard />
  else if (path === '/admin/insights') content = <InsightsAdmin url={url} />
  else if (path === '/admin/measurements') content = <MeasurementAdmin />
  else if (path === '/admin/measurements/projects') content = <ProjectList />
  else if (path === '/admin/measurements/certificates') content = <CertificateLibrary />
  else if (/^\/admin\/measurements\/projects\/[\w-]+$/.test(path)) content = <ProjectDetail id={path.split('/').at(-1)!} />
  else if (path === '/admin/measurements/devices') content = <MeasurementDevices url={url} />
  else if (path === '/admin/measurements/devices/excel') content = <MeasurementExcel url={url} />
  else if (path === '/admin/measurements/devices/new') content = <MeasurementDeviceEditor />
  else if (path === '/admin/measurements/settings') content = <MeasurementSettings />
  else if (/^\/admin\/measurements\/devices\/[\w-]+$/.test(path)) content = <MeasurementDeviceEditor id={path.split('/').at(-1)} />
  else if (/^\/admin\/measurements\/[\w-]+\/preview$/.test(path)) content = <MeasurementDetail slug={path.split('/')[3]} adminId={path.split('/')[3]} />
  else if (/^\/admin\/measurements\/[\w-]+$/.test(path)) content = <MeasurementAdmin id={path.split('/').at(-1)} />
  else if (path === '/admin/equipment') content = <EquipmentList url={url} />
  else if (path === '/admin/equipment/new') content = <NewEquipment />
  else if (path === '/admin/materials') content = <MaterialsPage />
  else if (historyRoute) content = <HistoryPage id={historyRoute[1]} initial={url.searchParams.get('revision')} />
  else if (path === '/admin/requests') content = <ReportsPage />
  else if (path === '/admin/qr') content = <QrPage />
  else if (path === '/admin/statistics') content = <StatisticsPage />
  else if (path === '/admin/trash') content = <TrashPage />
  else if (path === '/admin/settings') content = <SettingsPage />
  else if (path === '/admin/password') content = <PasswordPage shared={session?.data?.authMethod==='shared'} />
  else if (path === '/admin/backup') content = <BackupPage />
  else if (itemRoute) content = itemRoute[2] ? <Preview id={itemRoute[1]} published={url.searchParams.get('version') === 'published'} review={url.searchParams.get('review')} />
    : <EditEquipment id={itemRoute[1]} expired={expired} renew={renew} />
  else content = <section className="card admin-panel"><h1>{active?.[0] ?? '페이지를 찾을 수 없습니다'}</h1>
    {active && <p className="muted">준비 중입니다.</p>}</section>

  if (expired && (!itemRoute || itemRoute[2])) return <section className="card admin-panel" role="alert"><h1>관리자 세션이 만료되었습니다</h1>
    <a href="/staff-login">다시 로그인</a></section>
  if (!session?.data) return <Notice error={session?.error} />
  async function logout() {
    try {
      const response = await mutate<{ location: string }>('/logout')
      window.location.assign(response.location)
    } catch (reason) { setError((reason as Error).message) }
  }
  return <div className="admin-shell">
    <aside className="card admin-panel admin-sidebar">
      <div className="admin-account"><strong>관리자</strong><span className="muted">{session.data.email}</span></div>
      <nav aria-label="관리자 메뉴">{menus.map(([label, href, Icon]) =>
        <a key={href} className="button button-quiet" href={href} aria-current={href === active?.[1] ? 'page' : undefined}>
          <Icon size={17} aria-hidden="true" />{label}
        </a>)}</nav>
      <div className="admin-account-actions">
        <a className="button button-quiet" href="/"><Home size={17} aria-hidden="true" /> 사용자 화면</a>
        <button className="button button-quiet" onClick={() => void logout()}><LogOut size={17} aria-hidden="true" /> 로그아웃</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </aside>
    <div className="admin-content">{content}</div>
  </div>
}
