import { Bookmark } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { defaultSettings, requestKinds, sections, type Settings } from '../../shared/operations'
import type { EquipmentDetail, EquipmentList } from '../../shared/public-equipment'
import { EquipmentResults } from './EquipmentResults'
import { usePublicData } from './use-public-data'

const storageKey = 'rescue-wiki-favorites'
function readFavorites(): Record<string,number> {
  try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(storageKey) ?? '{}'))
    .filter((entry): entry is [string,number] => /^[a-z0-9-]+$/.test(entry[0]) && typeof entry[1] === 'number')) }
  catch { return {} }
}
let favorites = readFavorites()
const subscribers = new Set<() => void>()
window.addEventListener('storage', (event) => {
  if (event.key === storageKey || event.key === null) {
    favorites = readFavorites()
    subscribers.forEach(notify => notify())
  }
})
function subscribe(notify: () => void) {
  subscribers.add(notify)
  return () => { subscribers.delete(notify) }
}
function useFavorites() { return useSyncExternalStore(subscribe, () => favorites) }

export function FavoriteButton({slug}: {slug:string}) {
  const saved = Object.hasOwn(useFavorites(),slug)
  return <button type="button" aria-pressed={saved} className="button button-quiet" onClick={() => {
    const next = {...favorites}
    if (saved) delete next[slug]
    else next[slug] = Date.now()
    favorites = next
    try { localStorage.setItem(storageKey,JSON.stringify(next)) } catch { /* 현재 탭에서도 사용할 수 있다. */ }
    subscribers.forEach(notify => notify())
  }}><Bookmark size={17} fill={saved ? 'currentColor' : 'none'} />{saved ? '즐겨찾기 해제' : '즐겨찾기 등록'}</button>
}

export function FavoritesPage() {
  const saved = useFavorites()
  const result = usePublicData<EquipmentList>('/api/equipment')
  const [sort,setSort] = useState('recent')
  const equipment = result.status === 'ready' ? result.data.equipment.filter(item => Object.hasOwn(saved,item.slug))
    .sort((a,b) => sort === 'name' ? a.name.localeCompare(b.name,'ko') : saved[b.slug] - saved[a.slug]) : []
  const missing = result.status === 'ready' ? Object.keys(saved).filter(slug => !equipment.some(item => item.slug === slug)) : []
  return <section className="public-stack"><h1>즐겨찾기</h1><p className="muted">이 브라우저에 저장됩니다.</p>
    <label>정렬 <select value={sort} onChange={event => setSort(event.target.value)}><option value="recent">최근 등록순</option><option value="name">장비명순</option></select></label>
    {result.status === 'ready' ? <EquipmentResults equipment={equipment} emptyTitle="표시할 장비가 없습니다" emptyDescription="장비 목록 또는 상세에서 즐겨찾기에 등록하세요." />
      : <p role="status">{result.status === 'loading' ? '불러오는 중…' : '장비를 불러올 수 없습니다.'}</p>}
    {missing.map((slug,index) => <div className="card notice-page" key={slug}><p>현재 열람할 수 없는 장비 {index + 1}</p><FavoriteButton slug={slug} /></div>)}
  </section>
}

type PublicSettings = Settings & {turnstileKey:string|null}
let publicSettings: PublicSettings = {...defaultSettings,turnstileKey:null}
let settingsRequest: Promise<void> | undefined
const settingListeners = new Set<() => void>()
function subscribeSettings(update: () => void) {
  settingListeners.add(update)
  return () => { settingListeners.delete(update) }
}

export function useSiteSettings() {
  useEffect(() => {
    settingsRequest ??= fetch('/api/settings').then(async (response) => {
      if (!response.ok) throw new Error('설정을 읽을 수 없습니다.')
      publicSettings = await response.json() as PublicSettings
      settingListeners.forEach(update => update())
    }).catch(() => { settingsRequest = undefined })
  },[])
  return useSyncExternalStore(subscribeSettings, () => publicSettings)
}

type Turnstile = {
  render(element: HTMLElement, options: {sitekey:string;action:string;callback:(token:string)=>void;'expired-callback':()=>void}): string;
  reset(id:string): void; remove(id:string): void
}
const widgetApi = () => (window as Window & {turnstile?:Turnstile}).turnstile
let turnstileScript: Promise<void> | undefined
function loadTurnstile() {
  if (!turnstileScript) turnstileScript = new Promise((resolve,reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.onload = () => resolve()
    script.onerror = () => { script.remove(); turnstileScript = undefined; reject(new Error('스팸 방지 확인을 불러올 수 없습니다.')) }
    document.head.append(script)
  })
  return turnstileScript
}

export function useTurnstile(siteKey: string | null, setToken: (value: string) => void, setStatus: (value: string) => void) {
  const widget = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string>(undefined)
  useEffect(() => {
    if (!siteKey) return
    let active = true
    void loadTurnstile().then(() => {
      if (active && widget.current) widgetId.current = widgetApi()?.render(widget.current,{
        sitekey:siteKey,action:'correction',callback:setToken,'expired-callback':() => setToken(''),
      })
    }, (error: Error) => { if (active) setStatus(error.message) })
    return () => { active = false; if (widgetId.current) widgetApi()?.remove(widgetId.current) }
  },[siteKey, setToken, setStatus])
  return { widget, reset: () => { if (widgetId.current) widgetApi()?.reset(widgetId.current) } }
}

export function CorrectionForm({item,siteKey}: {item:EquipmentDetail;siteKey:string|null}) {
  const [kind,setKind] = useState('error')
  const [section,setSection] = useState('other')
  const [message,setMessage] = useState('')
  const [token,setToken] = useState('')
  const [status,setStatus] = useState('')
  const [busy,setBusy] = useState(false)
  const { widget, reset } = useTurnstile(siteKey, setToken, setStatus)
  async function submit(event:FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const response = await fetch('/api/equipment/' + item.slug + '/corrections',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({revisionId:item.revisionId,kind,section,message,token}),
      })
      const data = await response.json()
      setStatus(response.ok ? '요청을 접수했습니다.' : data.error ?? '접수에 실패했습니다.')
      if (response.ok) setMessage('')
    } catch { setStatus('접수에 실패했습니다. 다시 시도하세요.') }
    finally { setBusy(false); setToken(''); reset() }
  }
  return <form className="card operations-form" onSubmit={submit}>
    <h2>오류 및 수정 요청</h2><p>대상 장비 {item.name}</p>
    <label>요청 유형<select value={kind} onChange={event => setKind(event.target.value)}>{Object.entries(requestKinds).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>해당 항목<select value={section} onChange={event => setSection(event.target.value)}>{Object.entries(sections).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>요청 내용<textarea minLength={10} maxLength={2000} rows={4} required value={message} onChange={event => setMessage(event.target.value)} /></label>
    <p className="muted">이름, 연락처, 이메일 등 개인정보를 입력하지 마세요.</p>
    <div ref={widget} />{!siteKey && <p>현재 스팸 방지 확인을 이용할 수 없습니다.</p>}
    <button className="button button-primary" disabled={!token || busy}>요청 제출</button>
    {status && <p role="status">{status}</p>}
  </form>
}

export function useRecordView(slug: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return
    let sent = false
    function record() {
      if (sent || document.visibilityState !== 'visible') return
      sent = true
      try {
        const key = 'rescue-view:' + slug
        const now = Date.now()
        if (now - Number(sessionStorage.getItem(key)) < 60000) return
        sessionStorage.setItem(key,String(now))
      } catch { /* 열람은 저장소 설정과 무관하게 작동한다. */ }
      void fetch('/api/equipment/' + slug + '/view',{method:'POST',keepalive:true}).catch(() => {})
    }
    record()
    document.addEventListener('visibilitychange', record)
    return () => document.removeEventListener('visibilitychange', record)
  },[slug,ready])
}
