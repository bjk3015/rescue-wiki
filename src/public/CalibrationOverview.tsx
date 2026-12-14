import {useState} from 'react'
import {BackButton} from './BackButton'
import {LoadNotice} from './EquipmentListings'
import {usePublicData} from './use-public-data'

type Device={id:string;name:string;manufacturer:string|null;model:string|null;department:string;classification:string;calibrationMonths:number|null;lastCalibrationOn:string|null;nextCalibrationOn:string|null}
type Event={kind:string;performedOn:string;result:string;agency:string}
type Project={id:string;year:number;period:string;name:string;startsOn:string|null;endsOn:string|null;state:string;targetCount:number;completedCount:number}
type Target={id:string;name:string;model:string|null;department:string;result:string|null}
const unique=(items:string[])=>Array.from(new Set(items.filter(Boolean))).sort((a,b)=>a.localeCompare(b,'ko'))
const day=(v:string|null)=>v||'미등록'
const choice=(label:string,items:string[],value:string,set:(v:string)=>void)=><label>{label}<select value={value} onChange={e=>set(e.target.value)}><option value="">전체</option>{items.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
export function CalibrationOverview({mode,id}:{mode:'devices'|'projects';id?:string}){
 const [q,setQ]=useState(''),[dep,setDep]=useState(''),[cls,setCls]=useState(''),[model,setModel]=useState(''),[year,setYear]=useState('')
 const devices=usePublicData<{items:Device[]}>(mode==='devices'&&!id?'/api/measurements/calibration/devices':null)
 const projects=usePublicData<{items:Project[]}>(mode==='projects'&&!id?'/api/measurements/calibration/projects':null)
 const detail=usePublicData<{item:Device;events:Event[]}>(mode==='devices'&&id?'/api/measurements/calibration/devices/'+id:null)
 const project=usePublicData<{item:Project;targets:Target[]}>(mode==='projects'&&id?'/api/measurements/calibration/projects/'+id:null)
 const all=devices.status==='ready'?devices.data.items:[],allProjects=projects.status==='ready'?projects.data.items:[]
 const filtered=all.filter(x=>(!q||`${x.name} ${x.manufacturer??''} ${x.model??''}`.toLowerCase().includes(q.toLowerCase()))&&(!dep||x.department===dep)&&(!cls||x.classification===cls)&&(!model||x.model===model))
 const base='/measurements/calibration'
 return <section className="public-stack calibration-public"><BackButton fallback={id?base:'/measurements'}/><header className="card hero"><h1>검·교정 현황</h1><p>관리자가 공개 승인한 현황만 표시합니다.</p><nav className="admin-actions" aria-label="조회 방식"><a className="button button-quiet" aria-current={mode==='devices'?'page':undefined} href={base+'/devices'}>장비별 조회</a><a className="button button-quiet" aria-current={mode==='projects'?'page':undefined} href={base+'/projects'}>사업별 조회</a></nav></header>
 {mode==='devices'&&!id&&<><div className="card calibration-filters"><label>장비명·제조사·모델명<input type="search" value={q} onChange={e=>setQ(e.target.value)}/></label>{choice('부서',unique(all.map(x=>x.department)),dep,setDep)}{choice('장비분류',unique(all.map(x=>x.classification)),cls,setCls)}{choice('모델',unique(all.map(x=>x.model??'')),model,setModel)}</div>{devices.status!=='ready'?<LoadNotice status={devices.status}/>:filtered.length?<ul className="calibration-list">{filtered.map(x=><li className="card" key={x.id}><a href={base+'/devices/'+x.id}><strong>{x.name}</strong> · {x.manufacturer||'제조사 미등록'} · {x.model||'모델명 미등록'}</a><p>{x.department} · {x.classification} · 교정주기 {x.calibrationMonths??'미등록'}개월</p><p>최근 {day(x.lastCalibrationOn)} · 차기 {day(x.nextCalibrationOn)}</p></li>)}</ul>:<p className="card notice-page">조건에 맞는 공개 장비가 없습니다.</p>}</>}
 {mode==='projects'&&!id&&<><div className="card calibration-filters">{choice('연도',unique(allProjects.map(x=>String(x.year))),year,setYear)}</div>{projects.status!=='ready'?<LoadNotice status={projects.status}/>:<ul className="calibration-list">{allProjects.filter(x=>!year||String(x.year)===year).map(x=><li className="card" key={x.id}><a href={base+'/projects/'+x.id}><strong>{x.name}</strong></a><p>{x.year}년 · {day(x.startsOn)} ~ {day(x.endsOn)} · {x.state}</p><p>공개 대상 {x.targetCount}대 · 완료 {x.completedCount}대 · 미완료 {Math.max(0,x.targetCount-x.completedCount)}대</p></li>)}</ul>}</>}
 {mode==='devices'&&id&&(detail.status!=='ready'?<LoadNotice status={detail.status}/>:<><article className="card measurement-panel"><h2>{detail.data.item.name}</h2><p>{detail.data.item.manufacturer} · {detail.data.item.model} · {detail.data.item.department}</p><p>교정주기 {detail.data.item.calibrationMonths??'미등록'}개월 · 최근 {day(detail.data.item.lastCalibrationOn)} · 차기 {day(detail.data.item.nextCalibrationOn)}</p></article><section className="card measurement-panel"><h2>검·교정 이력</h2>{detail.data.events.length?detail.data.events.map((e,i)=><p key={i}>{e.performedOn} · {e.kind==='calibration'?'교정':'검정'} · {e.result} · {e.agency}</p>):<p>공개할 유효 이력이 없습니다.</p>}</section></>)}
 {mode==='projects'&&id&&(project.status!=='ready'?<LoadNotice status={project.status}/>:<><article className="card measurement-panel"><h2>{project.data.item.name}</h2><p>{project.data.item.year}년 · {day(project.data.item.startsOn)} ~ {day(project.data.item.endsOn)}</p></article><section className="card measurement-panel"><h2>공개 대상과 결과</h2>{project.data.targets.map(x=><p key={x.id}><a href={base+'/devices/'+x.id}>{x.name} · {x.model}</a> · {x.department} · {x.result||'미완료'}</p>)}</section></>)}
 </section>
}
