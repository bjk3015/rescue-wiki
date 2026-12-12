import { filePath } from '../../shared/public-equipment'
import { useState } from 'react'
import { BackButton } from './BackButton'
import { EquipmentArticle } from './EquipmentPage'
import type { EquipmentDetail } from '../../shared/public-equipment'
import { EquipmentPhoto } from './EquipmentResults'
import { LoadNotice } from './EquipmentListings'
import { usePublicData } from './use-public-data'
import { PdfActions, PdfDialog, type PdfResource } from '../pdf/PdfDialog'

type Summary={slug:string;name:string;manufacturer:string|null;model:string|null;coverId:string|null;sourceSlug:string|null}
type Detail=Summary&{specs:{label:string;value:string}[];videos:{title:string;url:string}[];usage_text:string;maintenance_text:string;precautions_text:string;files:{id:string;section:string;title:string;kind:string}[];source?:EquipmentDetail|null;sourceUnavailable?:boolean}
const photo=(id:string)=>`/api/measurements/files/${encodeURIComponent(id)}`
export function MeasurementList(){
 const [q,setQ]=useState(new URLSearchParams(location.search).get('q')??'')
 const [query,setQuery]=useState(q)
 const [view,setView]=useState<'cards'|'list'>(()=>localStorage.getItem('measurement-view')==='list'?'list':'cards')
 const data=usePublicData<{items:Summary[]}>(`/api/measurements/models?${new URLSearchParams({q:query})}`)
 return <section className="public-stack"><BackButton fallback="/"/><header className="card hero"><h1>측정장비 정보</h1><p>공개된 측정장비 모델을 확인하세요.</p>
  <form className="search-form" role="search" onSubmit={e=>{e.preventDefault();setQuery(q);history.replaceState(null,'','/measurements?'+new URLSearchParams({q}))}}><label className="search-field"><span className="sr-only">장비명·제조사·모델명 검색</span><input type="search" placeholder="장비명·제조사·모델명 검색" value={q} onChange={e=>setQ(e.target.value)} maxLength={100}/></label><button className="button button-primary">검색</button></form></header>
  <div className="equipment-toolbar"><p className="muted">{data.status==='ready'?`${data.data.items.length}건`:''}</p><div className="view-switch"><button className="button button-quiet" aria-pressed={view==='cards'} onClick={()=>{setView('cards');localStorage.setItem('measurement-view','cards')}}>카드형</button><button className="button button-quiet" aria-pressed={view==='list'} onClick={()=>{setView('list');localStorage.setItem('measurement-view','list')}}>목록형</button></div></div>
  {data.status==='ready'?<ul className={`equipment-results equipment-${view}`}>{data.data.items.map(item=><li key={item.slug} className="card equipment-link"><EquipmentPhoto id={item.coverId} assetPath={item.sourceSlug?filePath:photo}/><div className="equipment-meta"><h2><a href={'/measurements/models/'+item.slug}>{item.name}</a></h2><p>제조사 {item.manufacturer??'미등록'} · 모델명 {item.model??'미등록'}</p>{item.sourceSlug&&<span className="badge">구조장비 정보 연계</span>}</div></li>)}</ul>:<LoadNotice status={data.status}/>}</section>
}
export function MeasurementDetail({slug,adminId}:{slug:string;adminId?:string}){
 const data=usePublicData<Detail>(adminId?`/api/admin/measurements/models/${adminId}/preview`:`/api/measurements/models/${slug}`);const [pdf,setPdf]=useState<PdfResource>()
 const fallback=adminId?`/admin/measurements/${adminId}`:'/measurements'
 const fileUrl=(id:string)=>adminId?`/api/admin/measurements/models/${adminId}/files/${encodeURIComponent(id)}`:photo(id)
 if(data.status!=='ready')return <section className="public-stack"><BackButton fallback={fallback}/><LoadNotice status={data.status}/></section>
 const item=data.data
 if(item.sourceUnavailable) return <section className="public-stack"><BackButton fallback={fallback}/><div className="card notice-page"><h1>연계 원본을 공개할 수 없습니다</h1><p>원본 구조장비의 게시 상태를 확인하세요.</p></div></section>
 if(item.source) return <div className="public-stack"><p className="muted">기존 구조장비의 최신 공개정보를 연계해 보여 줍니다.</p><EquipmentArticle item={item.source} backFallback={fallback} /></div>
 return <article className="public-stack equipment-article measurement-article"><BackButton fallback={fallback}/><header className="card equipment-basic"><h1>{item.name}</h1><div className="equipment-basic-grid"><EquipmentPhoto id={item.coverId} assetPath={fileUrl}/><dl className="basic-fields"><div><dt>제조사</dt><dd>{item.manufacturer??'미등록'}</dd></div><div><dt>모델명</dt><dd>{item.model??'미등록'}</dd></div></dl></div></header>
 <>
  {item.specs.length>0&&<section className="card measurement-panel"><h2>장비 제원</h2><table className="spec-table"><tbody>{item.specs.map((s,i)=><tr key={i}><th>{s.label}</th><td>{s.value}</td></tr>)}</tbody></table></section>}
  {([['usage','사용법',item.usage_text],['maintenance','점검방법',item.maintenance_text],['precautions','주의사항',item.precautions_text]] as const).map(([key,label,value])=><section className="card measurement-panel" key={key}><h2>{label}</h2><p style={{whiteSpace:'pre-wrap'}}>{value||'등록된 내용이 없습니다.'}</p>{item.files.filter(f=>f.section===key).map(f=>f.kind==='inline_image'?<figure key={f.id}><img className="measurement-inline-image" src={fileUrl(f.id)} alt={f.title}/><figcaption>{f.title}</figcaption></figure>:<PdfActions key={f.id} resource={{title:f.title,name:f.title+'.pdf',source:fileUrl(f.id)}} open={()=>setPdf({title:f.title,name:f.title+'.pdf',source:fileUrl(f.id)})}/>)}</section>)}
  {item.videos.length>0&&<section className="card measurement-panel"><h2>영상</h2>{item.videos.map((v,i)=><p key={i}><a href={v.url} target="_blank" rel="noreferrer">{v.title}</a></p>)}</section>}
  {item.files.some(f=>f.section==='related')&&<section className="card measurement-panel"><h2>관련 자료</h2>{item.files.filter(f=>f.section==='related').map(f=>f.kind==='inline_image'?<figure key={f.id}><img className="measurement-inline-image" src={fileUrl(f.id)} alt={f.title}/><figcaption>{f.title}</figcaption></figure>:<PdfActions key={f.id} resource={{title:f.title,name:f.title+'.pdf',source:fileUrl(f.id)}} open={()=>setPdf({title:f.title,name:f.title+'.pdf',source:fileUrl(f.id)})}/>)}</section>}
 </>{pdf&&<PdfDialog resource={pdf} close={()=>setPdf(undefined)}/>}</article>
}
export function CalibrationPending(){return <section className="public-stack"><BackButton fallback="/"/><div className="card notice-page"><h1>검·교정 관리</h1><p>관리 기능을 준비 중입니다.</p></div></section>}
