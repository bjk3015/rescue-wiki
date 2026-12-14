import { useState } from 'react'
import { mutate, useAdminData } from './admin-client'
import { DeviceCalibration } from './MeasurementCalibration'
import { useUnsavedWarning } from './useUnsavedWarning'
import './measurement-devices.css'

type Unit={id:string;name:string;unit_type:'station'|'department';parent_id:string|null;active:number;version:number;sort_order:number}
type Lookup={id:string;kind:'classification'|'status'|'type';label:string;active:number;version:number;sort_order:number}
type Model={id:string;name:string;manufacturer:string|null;model_name:string|null;deleted_at:string|null}
type Device={id:string;modelId:string;stationId:string;departmentId:string;classificationId:string;statusId:string;typeId:string;managementNumber:string|null;serialNumber:string;manufacturedOn:string|null;issuedOn:string|null;calibrationMonths:number|null;lastCalibrationOn:string|null;nextCalibrationOn:string|null;version:number;scheduleVersion:number;classification:string;model:string;departmentName:string;status:string;deviceType:string;manufacturer:string;stationName:string;retiredAt:string|null;calibrationPublic:number}
type Event={id:string;event_type:string;occurred_on:string;details:string;editor_id:string;before_json:string|null;after_json:string}
const base='/measurements'
const route='/admin/measurements/devices'
const columns=['장비분류','모델명','부서','시리얼번호','장비상태','장비구분','제조사','제조일자','지급일자','교정주기(개월)','최근교정일자','차기교정일자']
const empty={modelId:'',stationId:'',departmentId:'',classificationId:'',statusId:'',typeId:'',managementNumber:'',serialNumber:'',manufacturedOn:'',issuedOn:'',calibrationMonths:'',lastCalibrationOn:'',nextCalibrationOn:''}
const select=(items:{id:string;label?:string;name?:string;active:number}[],value:string,onChange:(v:string)=>void,label:string,required=true)=><label>{label}<select required={required} value={value} onChange={e=>onChange(e.target.value)}><option value="">선택</option>{items.filter(i=>i.active||i.id===value).map(i=><option value={i.id} key={i.id}>{i.label??i.name}{i.active?'':' (비활성)'}</option>)}</select></label>
function Notice({message}:{message:string}){return <p role="alert">{message}</p>}
export function MeasurementDevices({url}:{url:URL}){
 const units=useAdminData<{items:Unit[]}>(base+'/org-units')
 const lookups=useAdminData<{items:Lookup[]}>(base+'/lookups')
 const params=url.searchParams
 const result=useAdminData<{items:Device[];total:number}>(base+'/devices?'+params)
 const [query,setQuery]=useState(params.get('q')??'')
 const update=(key:string,value:string)=>{const next=new URLSearchParams(params);if(value)next.set(key,value);else next.delete(key);next.delete('page');location.assign(route+(next.size?'?'+next:''))}
 const stations=units?.data?.items.filter(x=>x.unit_type==='station')??[]
 const depts=units?.data?.items.filter(x=>x.unit_type==='department'&&(!params.get('station')||x.parent_id===params.get('station')))??[]
 const choices=(kind:Lookup['kind'])=>lookups?.data?.items.filter(x=>x.kind===kind)??[]
 return <div className="admin-stack"><header className="admin-title"><h1>실물장비 현황</h1><div className="admin-actions"><a className="button button-quiet" href="/admin/measurements/settings">관서·선택항목</a><a className="button button-quiet" href={route+'/excel'+(params.size?'?'+params:'')}>엑셀 입출력</a><a className="button button-primary" href={route+'/new'}>실물장비 등록</a></div></header>
 <p className="muted">관리자 전용 관리대장 · 기존 12개 열 순서</p>
 <section className="card admin-panel"><form className="device-filters" onSubmit={e=>{e.preventDefault();update('q',query)}}><label>장비명·모델·제조사·시리얼·관리번호 검색<input value={query} onChange={e=>setQuery(e.target.value)}/></label><button className="button button-primary">검색</button>
 {select(stations,params.get('station')??'',v=>update('station',v),'관서',false)}{select(depts,params.get('department')??'',v=>update('department',v),'부서',false)}{select(choices('classification'),params.get('classification')??'',v=>update('classification',v),'장비분류',false)}{select(choices('status'),params.get('status')??'',v=>update('status',v),'장비상태',false)}
 <label>교정주기(개월)<input type="number" min="1" max="240" defaultValue={params.get('months')??''} onBlur={e=>update('months',e.target.value)}/></label><label>일자 정렬<select value={params.get('sort')??''} onChange={e=>update('sort',e.target.value)}><option value="">최근 수정</option><option value="last_asc">최근교정일 ↑</option><option value="last_desc">최근교정일 ↓</option><option value="next_asc">차기교정일 ↑</option><option value="next_desc">차기교정일 ↓</option></select></label></form></section>
 {result?.error?<Notice message={result.error}/>:<section className="card admin-panel"><p>{result?.data?.total??0}대</p><div className="device-table-wrap"><table className="device-table"><thead><tr>{columns.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead><tbody>{result?.data?.items.map(d=><tr key={d.id}><td>{d.classification}</td><td><a href={route+'/'+d.id}>{d.model||'모델 열기'}</a></td><td>{d.departmentName}</td><td>{d.serialNumber}</td><td>{d.status}</td><td>{d.deviceType}</td><td>{d.manufacturer}</td><td>{d.manufacturedOn}</td><td>{d.issuedOn}</td><td>{d.calibrationMonths}</td><td>{d.lastCalibrationOn}</td><td>{d.nextCalibrationOn}</td></tr>)}</tbody></table></div>{result?.data?.total===0&&<p>등록된 실물장비가 없습니다.</p>}{(result?.data?.total??0)>50&&<div className="admin-actions"><a href={route+'?'+new URLSearchParams({...Object.fromEntries(params),page:String(Math.max(1,Number(params.get('page')||1)-1))})}>이전</a><a href={route+'?'+new URLSearchParams({...Object.fromEntries(params),page:String(Number(params.get('page')||1)+1)})}>다음</a></div>}</section>}</div>
}
export function MeasurementDeviceEditor({id}:{id?:string}){
 const detail=useAdminData<Device>(id?base+'/devices/'+id:null)
 const units=useAdminData<{items:Unit[]}>(base+'/org-units')
 const lookups=useAdminData<{items:Lookup[]}>(base+'/lookups')
 const models=useAdminData<{items:Model[]}>(base+'/models')
 const events=useAdminData<{items:Event[]}>(id?base+'/devices/'+id+'/events':null)
 const [form,setForm]=useState<Record<string,string>|null>(null)
 const [message,setMessage]=useState('')
 const [busy,setBusy]=useState(false)
 const [eventType,setEventType]=useState('correction')
 const [changeOn,setChangeOn]=useState(new Date().toISOString().slice(0,10))
 const [details,setDetails]=useState('')
 const [historyOpen,setHistoryOpen]=useState(false)
 const [publicBusy,setPublicBusy]=useState(false)
 const source=detail?.data
 const initial=source?Object.fromEntries(Object.keys(empty).map(k=>[k,String((source as unknown as Record<string,unknown>)[k]??'')])):empty
 const fields:Record<string,string>=form??initial
 const dirty=!!form&&JSON.stringify(form)!==JSON.stringify(initial)
 const navigation=useUnsavedWarning(dirty||busy)
 const change=(key:string,value:string)=>setForm({...fields,[key]:value})
 const stations=units?.data?.items.filter(x=>x.unit_type==='station')??[]
 const departments=units?.data?.items.filter(x=>x.unit_type==='department'&&x.parent_id===fields.stationId)??[]
 const choices=(kind:Lookup['kind'])=>lookups?.data?.items.filter(x=>x.kind===kind)??[]
 const input=(key:string,label:string,type='text')=><label>{label}<input type={type} value={fields[key]} onChange={e=>change(key,e.target.value)} /></label>
 async function save(e:React.FormEvent){e.preventDefault();setBusy(true);setMessage('');try{const body={...fields,calibrationMonths:fields.calibrationMonths?Number(fields.calibrationMonths):null,...(id?{version:source?.version,scheduleVersion:source?.scheduleVersion,eventType,changeOn,details}:{changeOn})};const result=await mutate<{id?:string}>(base+'/devices'+(id?'/'+id:''),id?'PUT':'POST',body);navigation.current=true;location.assign(route+'/'+(result.id??id))}catch(error){setMessage((error as Error).message)}finally{setBusy(false)}}
 return <div className="admin-stack"><header className="admin-title"><h1>{id?'실물장비 상세·수정':'실물장비 등록'}</h1><a className="button button-quiet" href={route}>현황으로</a></header><p className="muted">모델을 명시적으로 선택합니다. 시리얼번호는 그대로 보존되며 자동 갱신 기준으로 사용하지 않습니다.</p>{detail?.error&&<Notice message={detail.error}/>}
 {(!id||source)&&<form onSubmit={e=>void save(e)}><section className="card admin-panel"><h2>기존 관리대장 12개 항목</h2><div className="device-form-grid">
 {select(choices('classification'),fields.classificationId,v=>change('classificationId',v),'1. 장비분류')}
 <label>2. 모델명<select required value={fields.modelId} onChange={e=>change('modelId',e.target.value)}><option value="">모델 선택</option>{models?.data?.items.filter(m=>!m.deleted_at||m.id===fields.modelId).map(m=><option key={m.id} value={m.id}>{m.name} · {m.model_name??''} · {m.manufacturer??''}</option>)}</select></label>
 {select(departments,fields.departmentId,v=>change('departmentId',v),'3. 부서')}{input('serialNumber','4. 시리얼번호')}{select(choices('status'),fields.statusId,v=>change('statusId',v),'5. 장비상태')}{select(choices('type'),fields.typeId,v=>change('typeId',v),'6. 장비구분')}
 <label>7. 제조사<input readOnly value={models?.data?.items.find(m=>m.id===fields.modelId)?.manufacturer??source?.manufacturer??''}/></label>{input('manufacturedOn','8. 제조일자','date')}{input('issuedOn','9. 지급일자','date')}{input('calibrationMonths','10. 교정주기(개월)','number')}{input('lastCalibrationOn','11. 최근교정일자','date')}{input('nextCalibrationOn','12. 차기교정일자','date')}
 </div></section><section className="card admin-panel"><h2>소속 및 추가 정보</h2><div className="device-form-grid">{select(stations,fields.stationId,v=>setForm({...fields,stationId:v,departmentId:''}),'관서')}{input('managementNumber','장비관리번호 (선택)')}</div></section>
 {id&&<section className="card admin-panel"><h2>변경 이력 기록</h2><div className="device-form-grid"><label>변경 종류<select value={eventType} onChange={e=>setEventType(e.target.value)}><option value="correction">정보 수정</option><option value="transfer">부서 이동</option><option value="repair">수리</option><option value="return">사용 복귀</option><option value="retire">불용 처리</option></select></label><label>변경일자<input type="date" required value={changeOn} onChange={e=>setChangeOn(e.target.value)}/></label><label>변경내용<textarea value={details} onChange={e=>setDetails(e.target.value)}/></label></div></section>}
 <button className="button button-primary" disabled={busy}>저장</button>{message&&<Notice message={message}/>}</form>}
 {id&&source&&<section className="card admin-panel"><h2>검·교정 현황 공개</h2><p>기존 내부자료는 비공개입니다. 이 장비의 승인된 모델 정보와 유효 교정이력만 공개합니다. 시리얼번호·성적서·비용은 공개하지 않습니다.</p><button type="button" className="button button-quiet" disabled={publicBusy||dirty} onClick={async()=>{setPublicBusy(true);try{await mutate(base+'/devices/'+id+'/calibration-public','PUT',{publicVisible:!source.calibrationPublic,version:source.version});location.reload()}catch(error){setMessage((error as Error).message)}finally{setPublicBusy(false)}}}>{source.calibrationPublic?'외부 공개 해제':'외부 공개 승인'}</button>{dirty&&<p role="status">변경사항을 저장한 뒤 공개 여부를 바꾸세요.</p>}</section>}
 {id&&<DeviceCalibration id={id}/>}
 {id&&<section className="card admin-panel"><h2>장비 변경 이력</h2><button type="button" className="button button-quiet" onClick={()=>setHistoryOpen(true)}>장비별 변경이력 보기</button></section>}
 {historyOpen&&<div className="suggestion-overlay" onClick={()=>setHistoryOpen(false)}><div className="card device-history-dialog" role="dialog" aria-modal="true" aria-label="장비 변경 이력" onClick={e=>e.stopPropagation()}><div className="admin-title"><h2>장비 변경 이력</h2><button type="button" className="button button-quiet" onClick={()=>setHistoryOpen(false)}>닫기</button></div><div className="device-history-scroll">{events?.data?.items.map(ev=><article className="content-row" key={ev.id}><h3>{ev.occurred_on} · {({transfer:'부서 이동',repair:'수리',return:'사용 복귀',retire:'불용',correction:'정보 수정',registration:'등록',schedule_change:'교정 일정 변경'} as Record<string,string>)[ev.event_type]??ev.event_type}</h3><p>{ev.details} · 처리자 {ev.editor_id}</p><details><summary>변경 전·후 정보</summary><pre>변경 전: {ev.before_json??'최초 등록'}\n변경 후: {ev.after_json}</pre></details></article>)}{events?.data?.items.length===0&&<p>기록이 없습니다.</p>}</div></div></div>}</div>
}
export function MeasurementSettings(){
 const units=useAdminData<{items:Unit[]}>(base+'/org-units');const lookups=useAdminData<{items:Lookup[]}>(base+'/lookups')
 const [message,setMessage]=useState('');const [name,setName]=useState('');const [kind,setKind]=useState('department');const [station,setStation]=useState('')
 async function add(){try{await mutate(base+(kind==='station'||kind==='department'?'/org-units':'/lookups'),'POST',kind==='station'||kind==='department'?{unitType:kind,parentId:station,name}:{kind,label:name,scopeStationId:station||null});location.reload()}catch(e){setMessage((e as Error).message)}}
 async function update(item:Unit|Lookup,group:'org-units'|'lookups',active:boolean){const current='label' in item?item.label:item.name;const proposed=prompt('이름을 수정하세요. 연결된 이력은 유지됩니다.',current);if(proposed===null)return;try{await mutate(base+'/'+group+'/'+item.id,'PUT',{[('label' in item? 'label':'name')]:proposed,active,version:item.version,sortOrder:item.sort_order});location.reload()}catch(e){setMessage((e as Error).message)}}
 return <div className="admin-stack"><header className="admin-title"><h1>관서·부서·선택항목</h1><a href={route} className="button button-quiet">실물장비 현황</a></header><section className="card admin-panel"><h2>추가</h2><div className="device-form-grid"><label>종류<select value={kind} onChange={e=>setKind(e.target.value)}><option value="station">관서</option><option value="department">부서</option><option value="classification">장비분류</option><option value="status">장비상태</option><option value="type">장비구분</option></select></label><label>관서<select value={station} onChange={e=>setStation(e.target.value)}><option value="">선택</option>{units?.data?.items.filter(x=>x.unit_type==='station'&&x.active).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>이름<input value={name} onChange={e=>setName(e.target.value)}/></label><button className="button button-primary" disabled={!name.trim()||kind==='department'&&!station} onClick={()=>void add()}>추가</button></div></section>{message&&<Notice message={message}/>}
 <section className="card admin-panel"><h2>관서·부서</h2>{units?.data?.items.map(x=><p key={x.id}>{x.unit_type==='station'?'관서':'부서'} · {x.name} {x.active?'':'(비활성)'} <button className="button button-quiet" onClick={()=>void update(x,'org-units',!!x.active)}>이름 수정</button><button className="button button-quiet" onClick={()=>void update(x,'org-units',!x.active)}>{x.active?'비활성화':'활성화'}</button></p>)}</section><section className="card admin-panel"><h2>장비분류·상태·구분</h2>{lookups?.data?.items.map(x=><p key={x.id}>{x.kind} · {x.label} {x.active?'':'(비활성)'} <button className="button button-quiet" onClick={()=>void update(x,'lookups',!!x.active)}>이름 수정</button><button className="button button-quiet" onClick={()=>void update(x,'lookups',!x.active)}>{x.active?'비활성화':'활성화'}</button></p>)}</section></div>
}
