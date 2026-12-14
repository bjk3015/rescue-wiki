import { useState } from 'react'
import { adminFetch, mutate, useAdminData } from './admin-client'
import { FileInput } from './FileInput'
import { EquipmentPhoto } from '../public/EquipmentResults'
import { useUnsavedWarning } from './useUnsavedWarning'

type Model={id:string;public_slug:string;name:string;manufacturer:string|null;model_name:string|null;source_equipment_id:string|null;cover_asset_id:string|null;revision_id:string;edit_version:number;published_id:string|null;sealed_at:string|null;deleted_at:string|null;specs:{label:string;value:string}[];usage_text:string;maintenance_text:string;precautions_text:string;videos:{title:string;url:string}[];files:{id:string;title:string;section:string;kind:string}[]}
const blank={name:'',manufacturer:'',model:'',sourceEquipmentId:'',specs:[] as {label:string;value:string}[],usage:'',maintenance:'',precautions:'',videos:[] as {title:string;url:string}[]}
const path=(id:string)=>'/measurements/models/'+id
const edit=(id:string)=>'/admin/measurements/'+id
export function MeasurementAdmin({id}:{id?:string}){
 const list=useAdminData<{items:Model[]}>('/measurements/models')
 const detail=useAdminData<Model>(id&&id!=='new'?path(id):null)
 const [form,setForm]=useState<typeof blank|null>(id==='new'?blank:null)
 const [version,setVersion]=useState(0)
 const [sourceQuery,setSourceQuery]=useState('')
 const [sources,setSources]=useState<{id:string;name:string;model:string|null}[]>([])
 const [message,setMessage]=useState('')
 const [busy,setBusy]=useState(false)
 const [uploading,setUploading]=useState(false)
 const [pdfTitle,setPdfTitle]=useState('')
 const [pdfSection,setPdfSection]=useState('related')
 const item=detail?.data
 const initial=item?{name:item.name,manufacturer:item.manufacturer??'',model:item.model_name??'',sourceEquipmentId:item.source_equipment_id??'',specs:item.specs,usage:item.usage_text,maintenance:item.maintenance_text,precautions:item.precautions_text,videos:item.videos}:blank
 const fields=form??initial
 const currentVersion=form?version:item?.edit_version??0
 const dirty=JSON.stringify(fields)!==JSON.stringify(initial)
 const allowNavigation=useUnsavedWarning(dirty||busy||uploading)
 function update(patch:Partial<typeof blank>){setForm({...fields,...patch});if(!form)setVersion(item?.edit_version??0)}
 async function action(operation:string, body:unknown){setBusy(true);setMessage('');try{const result=await mutate<{id?:string;revisionId?:string;editVersion?:number}>(id==='new'?'/measurements/models':path(id!)+(operation==='save'?'':'/'+operation),operation==='save'&&id!=='new'?'PUT':'POST',body);if(result.id){allowNavigation.current=true;location.assign(edit(result.id))}else {setMessage('완료했습니다.');allowNavigation.current=true;if(operation==='save')setForm(null);location.reload()}}catch(e){setMessage((e as Error).message)}finally{setBusy(false)}}
 async function saveAndPublish(){if(!item||!id||!fields.name||busy||uploading||!confirm('공개할 수정본과 첨부자료를 확인했습니까? 저장 후 게시합니다.'))return
  setBusy(true);setMessage('')
  try{const saved=dirty?await mutate<{editVersion:number}>(path(id),'PUT',{...fields,version:currentVersion}):null
   await mutate(path(id)+'/publish','POST',{version:saved?.editVersion??currentVersion})
   allowNavigation.current=true;location.reload()
  }catch(e){setMessage((e as Error).message+' 저장 상태를 확인한 뒤 다시 시도하세요.')}finally{setBusy(false)}
 }
 async function findSource(){try{const data=await adminFetch<{items:{id:string;name:string;model:string|null}[]}>('/equipment?'+new URLSearchParams({q:sourceQuery}));setSources(data.items)}catch(e){setMessage((e as Error).message)}}
 async function upload(file:File,kind:'cover'|'inline_image'|'uploaded_pdf',section='related',title=''){
  if(!id||id==='new'||!item)return
  setUploading(true);setMessage('')
  try{const params=new URLSearchParams({version:String(currentVersion),kind,name:file.name,section,title})
   const response=await fetch('/api/admin'+path(id)+'/files?'+params,{method:'POST',headers:{'Content-Type':file.type,'X-Rescue-CSRF':'1'},body:file})
   const result=await response.json() as {error?:string};if(!response.ok)throw Error(result.error??'파일 업로드 실패')
   allowNavigation.current=true;location.reload()
  }catch(e){setMessage((e as Error).message)}finally{setUploading(false)}
 }
 if(!id)return <div className="admin-stack"><header className="admin-title"><h1>측정장비 관리</h1><a className="button button-primary" href={edit('new')}>모델 등록</a></header>{list?.error&&<p role="alert">{list.error}</p>}<ul className="card admin-list">{list?.data?.items.map(v=><li key={v.id}><div><h2><a href={edit(v.id)}>{v.name}</a></h2><p className="muted">{v.manufacturer} · {v.model_name} · {v.deleted_at?'휴지통':v.published_id?'게시됨':'비공개'}</p></div></li>)}</ul></div>
 if(id!=='new'&&!item)return <p role="status">{detail?.error??'불러오는 중…'}</p>
 return <div className="admin-stack"><header className="admin-title"><h1>{id==='new'?'측정모델 등록':'측정모델 편집'}</h1><a className="button button-quiet" href="/admin/measurements">목록</a></header>
 <section className="card admin-panel"><h2>기본정보</h2><div className="content-fields"><label>장비명<input value={fields.name} maxLength={200} onChange={e=>update({name:e.target.value})}/></label><label>제조사<input value={fields.manufacturer} maxLength={200} onChange={e=>update({manufacturer:e.target.value})}/></label><label>모델명<input value={fields.model} maxLength={200} onChange={e=>update({model:e.target.value})}/></label></div>
 <p>기존 구조장비 모델을 연결하면 공통 정보는 최신 공개본에서 가져옵니다. 연결은 관리자 선택으로만 확정합니다.</p>
 <div className="content-controls"><input aria-label="원본 구조장비 검색" value={sourceQuery} onChange={e=>setSourceQuery(e.target.value)}/><button className="button button-quiet" type="button" onClick={()=>void findSource()}>구조장비 찾기</button></div>
 <label>연계 모델<select disabled={id!=='new'} value={fields.sourceEquipmentId} onChange={e=>update({sourceEquipmentId:e.target.value})}><option value="">독립 모델</option>{item?.source_equipment_id&&!sources.some(s=>s.id===item.source_equipment_id)&&<option value={item.source_equipment_id}>현재 연결 모델</option>}{sources.map(s=><option key={s.id} value={s.id}>{s.name} · {s.model??''}</option>)}</select></label>
 </section>
 {!fields.sourceEquipmentId&&<><section className="card admin-panel"><h2>장비 제원</h2>{fields.specs.map((s,i)=><div className="content-fields" key={i}><label>항목<input value={s.label} onChange={e=>update({specs:fields.specs.map((v,n)=>n===i?{...v,label:e.target.value}:v)})}/></label><label>값<input value={s.value} onChange={e=>update({specs:fields.specs.map((v,n)=>n===i?{...v,value:e.target.value}:v)})}/></label><button className="button button-quiet" onClick={()=>update({specs:fields.specs.filter((_,n)=>n!==i)})}>삭제</button></div>)}<button className="button button-quiet" onClick={()=>update({specs:[...fields.specs,{label:'',value:''}]})}>제원 추가</button></section>
 {([['usage','사용법'],['maintenance','점검방법'],['precautions','주의사항']] as const).map(([key,label])=><section className="card admin-panel" key={key}><h2>{label}</h2><textarea rows={8} value={fields[key]} onChange={e=>update({[key]:e.target.value})}/></section>)}
 <section className="card admin-panel"><h2>영상 링크</h2>{fields.videos.map((v,i)=><div className="content-fields" key={i}><label>제목<input value={v.title} onChange={e=>update({videos:fields.videos.map((x,n)=>n===i?{...x,title:e.target.value}:x)})}/></label><label>유튜브 URL<input value={v.url} onChange={e=>update({videos:fields.videos.map((x,n)=>n===i?{...x,url:e.target.value}:x)})}/></label><button className="button button-quiet" onClick={()=>update({videos:fields.videos.filter((_,n)=>n!==i)})}>삭제</button></div>)}<button className="button button-quiet" onClick={()=>update({videos:[...fields.videos,{title:'',url:''}]})}>영상 추가</button></section></>}
 {item&&!item.deleted_at&&<section className="card admin-panel"><h2>자료 관리</h2><EquipmentPhoto id={item.cover_asset_id} assetPath={asset=>'/api/admin'+path(id)+'/files/'+asset}/><FileInput kind="cover" disabled={dirty||uploading||Boolean(item.sealed_at)} onUpload={file=>upload(file,'cover')}/>
 <p className="muted">파일 업로드와 문서 저장은 별개입니다. 변경한 정보를 먼저 저장하세요.</p>{item.files.map(f=><p key={f.id}>{f.title} <a href={'/api/admin'+path(id)+'/files/'+f.id}>{f.kind==='inline_image'?'사진 보기':'PDF 보기'}</a></p>)}
 <label>첨부자료 제목<input value={pdfTitle} onChange={e=>setPdfTitle(e.target.value)}/></label><label>PDF 구역<select value={pdfSection} onChange={e=>setPdfSection(e.target.value)}><option value="related">관련 자료</option><option value="usage">사용법</option><option value="maintenance">점검방법</option><option value="precautions">주의사항</option></select></label><FileInput kind="inline_image" disabled={dirty||uploading||Boolean(item.sealed_at)||!pdfTitle.trim()} onUpload={file=>upload(file,'inline_image',pdfSection,pdfTitle)}/><FileInput kind="uploaded_pdf" disabled={dirty||uploading||Boolean(item.sealed_at)||!pdfTitle.trim()} onUpload={file=>upload(file,'uploaded_pdf',pdfSection,pdfTitle)}/></section>}
 <section className="card admin-panel"><h2>수정본 미리보기</h2><p>{fields.name} · {fields.manufacturer} · {fields.model}</p><p style={{whiteSpace:'pre-wrap'}}>{fields.usage}</p><p style={{whiteSpace:'pre-wrap'}}>{fields.maintenance}</p><p style={{whiteSpace:'pre-wrap'}}>{fields.precautions}</p><div className="admin-actions"><button className="button button-primary" disabled={!fields.name||busy} onClick={()=>void action('save',{...fields,version:currentVersion})}>{id==='new'?'등록 및 임시저장':'임시저장'}</button>{item&&<><a className="button button-quiet" href={edit(id)+'/preview'}>수정본 미리보기</a><button className="button button-primary" disabled={busy||uploading||!fields.name} onClick={()=>void saveAndPublish()}>저장 및 게시</button><button className="button button-quiet" disabled={busy||!item.published_id} onClick={()=>void action('unpublish',{version:currentVersion})}>비공개</button><button className="button button-quiet" disabled={busy} onClick={()=>{if(confirm('휴지통으로 옮길까요?'))void action('trash',{version:currentVersion})}}>휴지통</button>{item.deleted_at&&<button className="button button-quiet" onClick={()=>void action('restore',{version:currentVersion})}>복원</button>}</>}</div>{message&&<p role="alert">{message}</p>}</section></div>
}
