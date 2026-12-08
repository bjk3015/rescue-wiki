import { useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { requestKinds, requestStates, sections, seoulDay, settingLengths, type Settings } from '../../shared/operations'
import { equipmentQrSvg } from '../../shared/equipment-qr'
import type { EquipmentDetail } from '../../shared/public-equipment'
import { EquipmentArticle } from '../public/EquipmentPage'
import { assetUrl, editUrl, equipmentApi, mutate, useAdminData } from './admin-client'

const quiet = 'button button-quiet'
const primary = 'button button-primary'

function Panel({title,children}:{title:string;children:ReactNode}) {
  return <div className="admin-stack"><header className="admin-title"><h1>{title}</h1></header>{children}</div>
}

function Search({label,submit}:{label:string;submit:(value:string)=>void}) {
  const [query,setQuery] = useState('')
  return <form className="card operations-form" onSubmit={event => {event.preventDefault();submit(query)}}>
    <label>{label}<input value={query} maxLength={150} onChange={event => setQuery(event.target.value)} /></label>
    <button className={quiet}>검색</button>
  </form>
}

function useOperation() {
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const [refresh,setRefresh] = useState(0)
  async function run(task:()=>Promise<unknown>,success:string) {
    setBusy(true)
    setMessage('')
    try { await task(); setMessage(success);setRefresh(value => value+1) }
    catch(error) { setMessage((error as Error).message) }
    finally { setBusy(false) }
  }
  return {run,busy,refresh,message}
}

interface Report {
  id:string; equipment_id:string; reported_revision_id:string; name:string;
  kind:keyof typeof requestKinds; section:keyof typeof sections; status:keyof typeof requestStates;
  message:string; resolution:string|null; handling_note:string|null; handled_at:string|null; handled_by:string|null; created_at:string;deleted_at:string|null;
}

function ReportDetails({report,changed}:{report:Report;changed:()=>void}) {
  const action = useOperation()
  const [status,setStatus] = useState(report.status)
  const [resolution,setResolution] = useState(report.resolution ?? '')
  const [note,setNote] = useState(report.handling_note ?? '')
  return <form className="operations-form" onSubmit={event => {
    event.preventDefault()
    void action.run(async () => {
      await mutate('/requests/'+report.id,'PUT',{status,resolution,note,expectedAt:report.handled_at,expectedStatus:report.status,
        expectedResolution:report.resolution,expectedNote:report.handling_note})
      changed()
    },'처리 기록을 저장했습니다.')
  }}>
    <p className="operations-message">{report.message}</p>
    <div className="admin-actions"><a href={editUrl(report.equipment_id) + '/history?revision=' + encodeURIComponent(report.reported_revision_id)}>신고 당시 버전</a>
      {!report.deleted_at && <a href={editUrl(report.equipment_id)}>장비 수정</a>}</div>
    <label>처리 상태<select value={status} onChange={event => setStatus(event.target.value as Report['status'])}>{Object.entries(requestStates).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>처리 결과<textarea value={resolution} maxLength={2000} onChange={event => setResolution(event.target.value)} /></label>
    <label>관리자 메모<textarea value={note} maxLength={2000} onChange={event => setNote(event.target.value)} /></label>
    {report.handled_at && <p className="muted">{report.handled_at} UTC · {report.handled_by}</p>}
    <button className={primary} disabled={action.busy}>처리 기록 저장</button><p role="status">{action.message}</p>
  </form>
}

export function ReportsPage() {
  const [query,setQuery] = useState('')
  const [status,setStatus] = useState('')
  const [order,setOrder] = useState('latest')
  const [refresh,setRefresh] = useState(0)
  const data = useAdminData<Report[]>('/requests?' + new URLSearchParams({q:query,status,order,refresh:String(refresh)}))
  return <Panel title="오류 및 수정 요청"><Search label="대상 장비명" submit={setQuery} />
    <div className="card operations-form"><label>상태<select value={status} onChange={event => setStatus(event.target.value)}><option value="">전체</option>{Object.entries(requestStates).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>접수일 순서<select value={order} onChange={event => setOrder(event.target.value)}><option value="latest">최근순</option><option value="oldest">오래된순</option></select></label></div>
    {data?.error && <p role="alert">{data.error}</p>}
    {data?.data?.length === 0 && <p>접수된 요청이 없습니다.</p>}
    {data?.data?.map(report => <details key={report.id} className="card admin-panel">
      <summary>{report.name} · {requestKinds[report.kind]} · {sections[report.section]} · {requestStates[report.status]} · {report.created_at}</summary>
      <ReportDetails key={report.handled_at + report.status} report={report} changed={() => setRefresh(value => value+1)} />
    </details>)}
  </Panel>
}

const settingLabels = {title:'사이트 표시 명칭',intro:'서비스 안내문',organization:'기관 표시명',footer:'하단 안내문',copyright:'저작권 안내'}
function SettingsForm({initial}:{initial:Settings}) {
  const [fields,setFields] = useState(initial)
  const action = useOperation()
  return <form className="card operations-form" onSubmit={event => {
    event.preventDefault()
    void action.run(() => mutate('/settings','PUT',fields),'환경설정을 저장했습니다.')
  }}>
    {Object.entries(settingLabels).map(([key,label]) => {
      const field = key as keyof typeof settingLabels
      return <label key={key}>{label}<input required={field === 'title'} maxLength={settingLengths[field]} value={fields[field]} onChange={event => setFields({...fields,[field]:event.target.value})}/></label>
    })}
    <label className="operation-check"><input type="checkbox" checked={fields.corrections} onChange={event => setFields({...fields,corrections:event.target.checked})}/> 오류 및 수정 요청 접수</label>
    <label>기본 화면 표시 방식<select value={fields.view} onChange={event => setFields({...fields,view:event.target.value})}><option value="cards">카드형</option><option value="list">목록형</option></select></label>
    <LabelOptions columns={fields.labelColumns} size={fields.labelSize} update={(labelColumns,labelSize) => setFields({...fields,labelColumns,labelSize})}/>
    <button className={primary} disabled={action.busy}>설정 저장</button><p role="status">{action.message}</p>
  </form>
}
export function SettingsPage() {
  const result = useAdminData<Settings>('/settings')
  return <Panel title="환경설정">{result?.data ? <SettingsForm initial={result.data}/> : <p>{result?.error ?? '불러오는 중…'}</p>}</Panel>
}

type QrRow = {id:string; name:string;manufacturer:string|null;model:string|null;url:string; published:number; test:boolean}
const qrImage = (url:string) => 'data:image/svg+xml,'+encodeURIComponent(equipmentQrSvg(url))
function LabelOptions({columns,size,update}:{columns:number;size:number;update:(columns:number,size:number)=>void}) {
  return <div className="admin-actions">
    <label>라벨 배치<select value={columns} onChange={event => update(Number(event.target.value),size)}>{[2,3,4].map(value => <option key={value} value={value}>{value}열</option>)}</select></label>
    <label>QR 크기<select value={size} onChange={event => update(columns,Number(event.target.value))}>{[25,32,40].map(value => <option key={value} value={value}>{value} mm</option>)}</select></label>
  </div>
}

export function QrPage() {
  const [q,setQ] = useState('')
  const results = useAdminData<QrRow[]>('/qr?q='+encodeURIComponent(q))
  const settings = useAdminData<Settings>('/settings')
  return <Panel title="장비 QR코드"><Search label="장비명" submit={setQ}/>
    {results?.error && <p role="alert">{results.error}</p>}
    {results?.data && settings?.data && <QrLabels key={q} rows={results.data} settings={settings.data}/>}
  </Panel>
}

function QrLabels({rows,settings}:{rows:QrRow[];settings:Settings}) {
  const [selected,setSelected] = useState<string[]>([])
  const [columns,setColumns] = useState(settings.labelColumns)
  const [size,setSize] = useState(settings.labelSize)
  const [message,setMessage] = useState('')
  function download(url:string,name:string) {
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
  }
  function print() {
    document.body.classList.add('print-qr')
    window.addEventListener('afterprint',() => document.body.classList.remove('print-qr'),{once:true})
    window.print()
  }
  return <>
    <section className="card operations-form"><LabelOptions columns={columns} size={size} update={(c,s) => {setColumns(c);setSize(s)}}/>
      <div className="admin-actions"><button className={quiet} onClick={() => setSelected(selected.length === rows.length ? [] : rows.map(row => row.id))}>전체 선택 전환</button>
        <button className={primary} disabled={!selected.length} onClick={print}>A4 라벨 인쇄 ({selected.length}개)</button>
        <button className={quiet} disabled={!selected.length} onClick={() => {
          const labels = rows.filter(row => selected.includes(row.id))
          const files = labels.map(row => ({name:row.name,url:row.url,status:row.test || !row.published ? '검증용·비공개' : '공개',svg:equipmentQrSvg(row.url)}))
          download('data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(files,null,2)),'rescue-qr-labels.json')
        }}>선택 QR 일괄 발급</button></div>
      <p role="status">{message}</p>
    </section>
    <div className="qr-results">{rows.map(row => <section className="card operations-form" key={row.id}>
      <label className="operation-check"><input type="checkbox" checked={selected.includes(row.id)} onChange={event => setSelected(event.target.checked ? [...selected,row.id] : selected.filter(id => id !== row.id))}/>{row.name}</label>
      <img width="120" height="120" src={qrImage(row.url)} alt={row.name+' QR코드'}/>
      <p className="muted operation-url">{row.url}</p>{(row.test || !row.published) && <strong>검증용 또는 비공개</strong>}
      <div className="admin-actions">
        <button className={quiet} onClick={() => download(qrImage(row.url),row.id+'.svg')}>SVG</button>
        <button className={quiet} onClick={() => void QRCode.toDataURL(row.url,{width:512,margin:4}).then(value => download(value,row.id+'.png'),() => setMessage('PNG를 만들 수 없습니다.'))}>PNG</button>
        <button className={quiet} onClick={() => void navigator.clipboard.writeText(row.url).then(() => setMessage('주소를 복사했습니다.'),() => setMessage('표시된 주소를 직접 복사하세요.'))}>주소 복사</button>
      </div>
    </section>)}</div>
    <div className="operations-label-sheet" style={{gridTemplateColumns:`repeat(${columns},minmax(0,1fr))`}}>
      {rows.filter(row => selected.includes(row.id)).map(row => <section className="operations-label" key={row.id}>
        <strong>TOOL · 구조위키</strong><p>{row.name}</p><p>{[row.manufacturer,row.model].filter(Boolean).join(' · ')}</p>
        <img src={qrImage(row.url)} style={{width:`${size}mm`}} alt="장비 QR코드"/>
        {(row.test || !row.published) && <strong>검증용 또는 비공개</strong>}
      </section>)}
    </div>
  </>
}

interface Stats {
  totals:{total:number; today:number}; items:{id:string;name:string;category:string;state:string;count:number}[];
  trends:{date:string;count:number}[];
}
function period(key:string) {
  const today = seoulDay()
  return key === 'month' ? today.slice(0,7)+'-01' : key === 'year' ? today.slice(0,4)+'-01-01'
    : seoulDay(Date.now() - (key === '7' ? 6 : key === '30' ? 29 : 0)*86400000)
}

export function StatisticsPage() {
  const [from,setFrom] = useState(period('30'))
  const [to,setTo] = useState(seoulDay())
  const [span,setSpan] = useState('30')
  const [group,setGroup] = useState('day')
  const params = new URLSearchParams({from,to})
  const data = useAdminData<Stats>('/statistics?'+params)
  const stats = data?.data
  const trend = new Map<string,number>()
  const categories = new Map<string,number>()
  stats?.trends.forEach(row => {
    const key = group === 'month' ? row.date.slice(0,7) : row.date
    trend.set(key,(trend.get(key) ?? 0)+row.count)
  })
  stats?.items.forEach(row => categories.set(row.category,(categories.get(row.category) ?? 0)+row.count))
  return <Panel title="조회수 통계"><section className="card operations-form">
    <label>기간<select value={span} onChange={event => {
      setSpan(event.target.value)
      if (event.target.value !== 'custom') {setFrom(period(event.target.value));setTo(seoulDay())}
    }}><option value="today">오늘</option><option value="7">최근 7일</option><option value="30">최근 30일</option><option value="month">이번 달</option><option value="year">올해</option><option value="custom">직접 선택</option></select></label>
    <label>시작일<input type="date" value={from} onChange={event => {setFrom(event.target.value);setSpan('custom')}}/></label>
    <label>종료일<input type="date" value={to} onChange={event => {setTo(event.target.value);setSpan('custom')}}/></label>
    <a href={'/api/admin/statistics?'+params+'&csv=1'}>CSV 다운로드</a>
  </section>{data?.error && <p role="alert">{data.error}</p>}
    {stats && <><section className="card operations-form"><p>누적 {stats.totals.total}회 · 오늘 {stats.totals.today}회 · 선택 기간 {stats.items.reduce((sum,item) => sum+item.count,0)}회</p>
      <label>추이 단위<select value={group} onChange={event => setGroup(event.target.value)}><option value="day">일별</option><option value="month">월별</option></select></label>
      {trend.size === 0 && <p>선택 기간의 조회 기록이 없습니다.</p>}
      {[...trend].map(([date,count]) => <div className="stats-bar" key={date}><span>{date}</span><meter aria-label={date+' 조회수'} max={Math.max(1,...trend.values())} value={count}/><strong>{count}</strong></div>)}
    </section><section className="card operations-form"><h2>장비별 조회수 순위</h2>
      <div className="document-table"><table><thead><tr><th>장비</th><th>분류</th><th>상태</th><th>조회수</th></tr></thead><tbody>
        {stats.items.map(row => <tr key={row.id}><td>{row.name}</td><td>{row.category}</td><td>{row.state}</td><td>{row.count}</td></tr>)}
      </tbody></table></div><h2>분류별 조회수</h2><dl>{[...categories].map(([name,count]) => <div key={name}><dt>{name}</dt><dd>{count}회</dd></div>)}</dl>
    </section></>}
  </Panel>
}

interface Revision {id:string;version:number;name:string;updatedAt:string;note:string|null;editor:string;draft:number;published:number;unavailable:number}
export function HistoryPage({id,initial}:{id:string;initial:string|null}) {
  const [selected,setSelected] = useState(initial)
  const action = useOperation()
  const list = useAdminData<Revision[]>(equipmentApi(id)+'/history?refresh='+action.refresh)
  const detail = useAdminData<EquipmentDetail>(selected ? equipmentApi(id)+'/history/'+selected : null)
  const published = list?.data?.find(row => row.published)
  const current = useAdminData<EquipmentDetail>(published && selected && published.id !== selected ? equipmentApi(id)+'/history/'+published.id : null)
  const hasDraft = list?.data?.some(row => row.draft)
  return <Panel title="장비 수정이력"><a href={editUrl(id)}>편집 화면</a>
    <section className="card operations-form">
      {list?.data?.map(row => <div key={row.id} className="content-row">
        <p>버전 {row.version} · {row.name} · {row.updatedAt} UTC · {row.editor}</p>
        <p>{row.note} {row.published ? '현재 공개' : row.draft ? '작업용 수정본' : '보존 버전'}</p>
        {Boolean(row.unavailable) && <p role="alert">승인 취소되거나 사용할 수 없는 자료가 있습니다.</p>}
        <div className="admin-actions"><button className={quiet} onClick={() => setSelected(row.id)}>버전 미리보기</button>
          {!row.draft && <button className={quiet} disabled={hasDraft || action.busy} onClick={() => {
            if (window.confirm('선택한 버전을 작업용 수정본으로 복원할까요?')) void action.run(() => mutate(equipmentApi(id)+'/history/'+row.id),'작업용 수정본으로 복원했습니다.')
          }}>이전 버전 복원</button>}</div>
      </div>)}
      {hasDraft && <p className="muted">작업용 수정본이 있습니다. 해당 작업을 마친 뒤 복원하세요.</p>}
      <p role="status">{action.message || list?.error || detail?.error}</p>
    </section>
    {detail?.data && selected && <>
      {current?.data && <section className="card operations-form"><h2>현재 공개본과 비교</h2>
        <div className="document-table"><table><thead><tr><th>항목</th><th>선택 버전</th><th>현재 공개본</th></tr></thead><tbody>
          {(['name','manufacturer','model','categoryCode','serviceLife'] as const).map((key,index) => <tr key={key}><th>{['장비명','제조사','모델명','분류번호','내용연수'][index]}</th><td>{detail.data![key]}</td><td>{current.data![key]}</td></tr>)}
          {(['specs','videos','documents'] as const).map((key,index) => {
            const selected = detail.data![key]
            const active = current.data![key]
            return <tr key={key}><th>{['제원','영상','문서 및 자료'][index]}</th><td>{selected.length}건</td>
              <td>{active.length}건 · {JSON.stringify(selected.map(row => ({...row,id:undefined,fileId:(!("document" in row) || row.document) ? undefined : row.fileId}))) === JSON.stringify(active.map(row => ({...row,id:undefined,fileId:(!("document" in row) || row.document) ? undefined : row.fileId}))) ? '동일' : '변경'}</td></tr>
          })}
        </tbody></table></div><button className={quiet} onClick={() => setSelected(published!.id)}>현재 공개본 미리보기</button></section>}
      <EquipmentArticle item={detail.data} assetPath={asset=>assetUrl(id,asset)+'?revision='+selected}/>
    </>}
  </Panel>
}

interface TrashRow {id:string;name:string;manufacturer:string|null;model:string|null;category:string;deletedAt:string;revisionId:string}
export function TrashPage() {
  const [q,setQ] = useState('')
  const action = useOperation()
  const data = useAdminData<TrashRow[]>('/trash?'+new URLSearchParams({q,refresh:String(action.refresh)}))
  return <Panel title="휴지통"><Search label="삭제 장비명" submit={setQ}/><p role="status">{action.message || data?.error}</p>
    {data?.data?.length === 0 && <p>휴지통이 비어 있습니다.</p>}
    {data?.data?.map(row => <section key={row.id} className="card operations-form"><h2>{row.name}</h2>
      <p>{row.manufacturer} {row.model} · {row.category} · {row.deletedAt} UTC</p>
      <div className="admin-actions"><a href={editUrl(row.id)+'/history?revision='+row.revisionId}>삭제 전 수정이력</a>
        <button className={quiet} disabled={action.busy} onClick={() => {
          if(window.confirm('이 장비를 비공개 상태로 복원할까요?')) void action.run(() => mutate('/trash/'+row.id),'장비를 비공개 상태로 복원했습니다.')
        }}>장비 복원</button></div>
    </section>)}
  </Panel>
}

type Backup = {id:string;createdAt:string;size:number;sha256:string}
export function BackupPage() {
  const action = useOperation()
  const maintenance = useAdminData<{failures:{id:string;name:string;error:string|null;finishedAt:number|null}[];candidates:{count:number}}>('/maintenance')
  const data = useAdminData<Backup[]>('/backup?refresh='+action.refresh)
  return <Panel title="백업 관리"><section className="card operations-form">
    <p>D1 데이터와 R2 파일을 묶어 저장합니다. 파일 체크섬을 검증한 백업을 내려받을 수 있습니다.</p>
    <button className={primary} disabled={action.busy} onClick={() => void action.run(() => mutate('/backup'),'백업 생성 및 파일 검증 완료')}>{action.busy ? '백업 생성 및 검증 중…' : '백업 생성'}</button>
    <p role="status">{action.message || data?.error}</p>
    {data?.data?.length === 0 && <p>검증된 백업이 없습니다.</p>}
    {data?.data?.map(entry => <div className="content-row" key={entry.id}>
      <p>{entry.createdAt} UTC · {Math.ceil(entry.size/1024)} KiB · SHA-256 확인</p><code className="operation-url">{entry.sha256}</code>
      <a href={'/api/admin/backup/'+entry.id}>보호된 백업 다운로드</a>
    </div>)}
    {maintenance?.data && <><h2>파일 유지관리</h2><p>정리 후보 {maintenance.data.candidates.count}건</p>
      <ul>{maintenance.data.failures.map(job => <li key={job.id}>{job.name} · {job.error ?? '작업 만료'}</li>)}</ul></>}
    <h2>격리 복원</h2><p>터미널에서 백업 내용을 미리 확인한 뒤 임시 D1·R2 환경으로 복원 검증합니다.</p>
    <code>npm run backup:restore -- 백업파일.json</code><code>npm run backup:restore -- 백업파일.json --confirm-isolated</code>
  </section></Panel>
}

export function OperationsMetrics() {
  const metrics = useAdminData<{today:number;month:number;pending:number;backup:string|null;published:{id:string;name:string;date:string}[]}>('/operations-metrics')
  return <>{metrics?.data && <>
    <dl className="admin-metrics">
      <div className="card admin-panel"><dt><a href="/admin/statistics">오늘 조회수</a></dt><dd>{metrics.data.today}회</dd></div>
      <div className="card admin-panel"><dt><a href="/admin/statistics">최근 30일 조회수</a></dt><dd>{metrics.data.month}회</dd></div>
      <div className="card admin-panel"><dt><a href="/admin/requests">미처리 수정 요청</a></dt><dd>{metrics.data.pending}건</dd></div>
      <div className="card admin-panel"><dt><a href="/admin/backup">최근 백업 검증</a></dt><dd>{metrics.data.backup ?? '백업 기록 없음'}</dd></div>
    </dl><section className="card operations-form"><h2>최근 게시 장비</h2>
      {metrics.data.published.length ? <ul>{metrics.data.published.map(item => <li key={item.id}><a href={editUrl(item.id)}>{item.name}</a> · {item.date} UTC</li>)}</ul> : <p>게시 장비가 없습니다.</p>}
    </section>
  </>}</>
}
