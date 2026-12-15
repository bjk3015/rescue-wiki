import { problem, readJson } from './admin-data'
import { json } from './public-equipment'

const kinds=['classification','status','type'] as const
const eventKinds=['correction','transfer','repair','return','retire'] as const
const maxPage=10000
const latestCalibration=`(SELECT max(e.performed_on) FROM measurement_calibration_events e
 WHERE e.device_id=d.id AND e.kind='calibration'
 AND NOT EXISTS(SELECT 1 FROM measurement_calibration_events correction WHERE correction.supersedes_event_id=e.id))`
const listRows=`FROM measurement_devices d
 JOIN measurement_models m ON m.id=d.model_id
 JOIN measurement_model_revisions r ON r.id=coalesce(
   (SELECT id FROM measurement_model_revisions WHERE model_id=m.id AND sealed_at IS NULL LIMIT 1),
   (SELECT revision_id FROM measurement_model_publications WHERE model_id=m.id),
   (SELECT id FROM measurement_model_revisions WHERE model_id=m.id ORDER BY revision_no DESC LIMIT 1))
 LEFT JOIN public_equipment source ON source.equipment_id=m.source_equipment_id
 JOIN measurement_org_units station ON station.id=d.station_id
 JOIN measurement_org_units department ON department.id=d.department_id
 JOIN measurement_lookup_values classification ON classification.id=d.classification_id
 JOIN measurement_lookup_values status ON status.id=d.status_id
 JOIN measurement_lookup_values kind ON kind.id=d.type_id
 JOIN measurement_schedules schedule ON schedule.device_id=d.id AND schedule.kind='calibration'`
const columns=`d.id,d.calibration_public AS calibrationPublic,d.model_id AS modelId,d.station_id AS stationId,d.department_id AS departmentId,
 d.classification_id AS classificationId,d.status_id AS statusId,d.type_id AS typeId,
 d.management_number AS managementNumber,d.serial_number AS serialNumber,d.manufactured_on AS manufacturedOn,
 d.issued_on AS issuedOn,d.retired_at AS retiredAt,d.version,d.updated_at AS updatedAt,
 station.name AS stationName,department.name AS departmentName,classification.label AS classification,
 status.label AS status,kind.label AS deviceType,coalesce(source.name,r.name) AS name,
 coalesce(source.manufacturer,r.manufacturer) AS manufacturer,coalesce(source.model,r.model_name) AS model,
 schedule.interval_months AS calibrationMonths,
 schedule.legacy_last_on AS legacyLastOn,
 nullif(max(coalesce(schedule.legacy_last_on,''),coalesce(${latestCalibration},'')),'') AS lastCalibrationOn,
 CASE WHEN ${latestCalibration}>coalesce(schedule.legacy_last_on,'') THEN 'event'
 WHEN schedule.legacy_last_on IS NOT NULL THEN 'legacy' ELSE 'none' END AS lastCalibrationSource,
 schedule.next_due_on AS nextCalibrationOn,schedule.version AS scheduleVersion`
type Device = {id:string;version:number;scheduleVersion:number;modelId:string;stationId:string;departmentId:string;classificationId:string;statusId:string;typeId:string;managementNumber:string|null;serialNumber:string;manufacturedOn:string|null;issuedOn:string|null;retiredAt:string|null;calibrationMonths:number|null;lastCalibrationOn:string|null;nextCalibrationOn:string|null}
const clean=(value:unknown,max:number)=>typeof value==='string' && value.length<=max && ![...value].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127)?value.trim():null
function isoDate(value:unknown) {
 if(value===null || value==='')return null
 if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined
 const [year,month,day]=value.split('-').map(Number)
 const date=new Date(Date.UTC(year,month-1,day))
 return date.getUTCFullYear()===year && date.getUTCMonth()===month-1 && date.getUTCDate()===day?value:undefined
}
function parseDevice(input:Record<string,unknown>) {
 const keys=['modelId','stationId','departmentId','classificationId','statusId','typeId'] as const
 if(!keys.every(key=>clean(input[key],100)))return null
 const serial=input.serialNumber
 if(typeof serial!=='string'||serial.length>200||[...serial].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127))return null
 const management=clean(input.managementNumber??'',100)
 if(management===null)return null
 const manufactured=isoDate(input.manufacturedOn),issued=isoDate(input.issuedOn)
 const last=isoDate(input.lastCalibrationOn),next=isoDate(input.nextCalibrationOn)
 if([manufactured,issued,last,next].some(value=>value===undefined))return null
 const months=input.calibrationMonths
 if(months!==null && months!==undefined && (!Number.isInteger(months)||Number(months)<1||Number(months)>240))return null
 return {modelId:input.modelId as string,stationId:input.stationId as string,departmentId:input.departmentId as string,
  classificationId:input.classificationId as string,statusId:input.statusId as string,typeId:input.typeId as string,
  managementNumber:management||null,serialNumber:serial,manufacturedOn:manufactured,issuedOn:issued,
  calibrationMonths:months===undefined?null:months as number|null,lastCalibrationOn:last,nextCalibrationOn:next}
}
async function validChoices(db:D1DatabaseSession, fields:NonNullable<ReturnType<typeof parseDevice>>,previous?:Device) {
 const checks=await db.batch([
  db.prepare('SELECT 1 FROM measurement_models WHERE id=? AND (deleted_at IS NULL OR id=?)').bind(fields.modelId,previous?.modelId??''),
  db.prepare("SELECT 1 FROM measurement_org_units WHERE id=? AND unit_type='station' AND (active=1 OR id=?)").bind(fields.stationId,previous?.stationId??''),
  db.prepare("SELECT 1 FROM measurement_org_units WHERE id=? AND parent_id=? AND unit_type='department' AND (active=1 OR id=?)").bind(fields.departmentId,fields.stationId,previous?.departmentId??''),
  ...kinds.map((kind,index)=>db.prepare('SELECT 1 FROM measurement_lookup_values WHERE id=? AND kind=? AND (scope_station_id IS NULL OR scope_station_id=?) AND (active=1 OR id=?)')
   .bind([fields.classificationId,fields.statusId,fields.typeId][index],kind,fields.stationId,previous?[previous.classificationId,previous.statusId,previous.typeId][index]:'')),
 ])
 return checks.every(result=>result.results.length===1)
}
const today=()=>new Date().toISOString().slice(0,10)
export async function adminMeasurementDevices(db:D1DatabaseSession,request:Request,url:URL,editor:string) {
 const path=url.pathname.replace(/\/$/,'');const method=request.method
 const visibility=/^\/api\/admin\/measurements\/devices\/([\w-]+)\/calibration-public$/.exec(path)
 if(visibility){if(method!=='PUT')return problem(405,'지원하지 않는 요청입니다.');const input=await readJson(request,1000);if(typeof input?.publicVisible!=='boolean'||!Number.isSafeInteger(input?.version))return problem(400,'공개 여부와 버전을 확인하세요.');const changed=await db.prepare('UPDATE measurement_devices SET calibration_public=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?').bind(Number(input.publicVisible),editor,visibility[1],input.version).run();return changed.meta.changes?json({calibrationPublic:Number(input.publicVisible),version:input.version+1}):problem(409,'장비가 변경됐습니다. 새로고침하세요.')}
 if(path==='/api/admin/measurements/devices/export' && method==='GET') {
  const p=url.searchParams,station=p.get('station')??'',department=p.get('department')??'',classification=p.get('classification')??'',status=p.get('status')??'',model=p.get('model')??'',project=p.get('project')??'',year=Number(p.get('year')||0),months=Number(p.get('months')||0),q=(p.get('q')??'').trim().slice(0,100)
  if(year&&(!Number.isInteger(year)||year<2000||year>2200)||!Number.isInteger(months)||months<0||months>240)return problem(400,'필터를 확인하세요.')
  const result=await db.prepare(`SELECT ${columns} ${listRows} WHERE (?1='' OR d.station_id=?1) AND (?2='' OR d.department_id=?2) AND (?3='' OR d.classification_id=?3) AND (?4='' OR d.status_id=?4) AND (?5='' OR d.model_id=?5) AND (?6=0 OR schedule.interval_months=?6) AND (?7='' OR instr(lower(d.serial_number),lower(?7))>0 OR instr(lower(coalesce(source.name,r.name)),lower(?7))>0 OR instr(lower(coalesce(source.model,r.model_name,'')),lower(?7))>0 OR instr(lower(coalesce(source.manufacturer,r.manufacturer,'')),lower(?7))>0) AND (?8='' OR EXISTS(SELECT 1 FROM measurement_project_targets t WHERE t.project_id=?8 AND t.device_id=d.id AND t.removed_at IS NULL)) AND (?9=0 OR EXISTS(SELECT 1 FROM measurement_calibration_events e WHERE e.device_id=d.id AND substr(e.performed_on,1,4)=cast(?9 AS TEXT) AND NOT EXISTS(SELECT 1 FROM measurement_calibration_events n WHERE n.supersedes_event_id=e.id))) ORDER BY department.name,d.serial_number,d.id LIMIT 1001`).bind(station,department,classification,status,model,months,q,project,year).all()
  if(result.results.length>1000)return problem(413,'1,000행을 초과합니다. 필터를 좁혀 내려받으세요.')
  return json({items:result.results})
 }
 if(path==='/api/admin/measurements/devices/import-reference' && method==='GET') {
  const station=url.searchParams.get('station')??''
  if(!station)return problem(400,'관서를 선택하세요.')
  const result=await db.prepare(`SELECT ${columns} ${listRows} WHERE d.station_id=? ORDER BY d.id LIMIT 1001`).bind(station).all()
  if(result.results.length>1000)return problem(413,'관서에 1,000대가 넘습니다. 가져오기 전에 관리자에게 문의하세요.')
  return json({items:result.results})
 }
 if(path==='/api/admin/measurements/devices/import' && method==='POST') {
  const input=await readJson(request,180000)
  if(!input||!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>20)return problem(400,'한 번에 1~20행을 확인해 등록하세요.')
  const results=[] as {key:string;id?:string;reused?:boolean;error?:string}[]
  for(const raw of input.rows){
   const key=clean(raw?.key,150),action=raw?.action,fields=raw?.fields&&parseDevice(raw.fields)
   if(!key||!fields||!['create','update'].includes(action)){results.push({key:key??'',error:'행 입력값을 확인하세요.'});continue}
   const hashBytes=new TextEncoder().encode(JSON.stringify({action,fields,id:raw.id??null,version:raw.version??null,scheduleVersion:raw.scheduleVersion??null}))
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',hashBytes))).map(x=>x.toString(16).padStart(2,'0')).join('')
   const prior=await db.prepare('SELECT input_hash AS hash,device_id AS id FROM measurement_import_receipts WHERE request_key=?').bind(key).first<{hash:string;id:string}>()
   if(prior){results.push(prior.hash===hash?{key,id:prior.id,reused:true}:{key,error:'같은 재시도 키에 다른 내용이 있습니다.'});continue}
   const id=action==='create'?crypto.randomUUID():clean(raw.id,100)
   const current=action==='update'&&id?await db.prepare(`SELECT ${columns} ${listRows} WHERE d.id=?`).bind(id).first<Device>():null
   if(!id||action==='update'&&(!current||current.version!==raw.version||current.scheduleVersion!==raw.scheduleVersion)){results.push({key,error:'기존 장비 또는 버전이 변경됐습니다. 새로고침하세요.'});continue}
   if(!await validChoices(db,fields,current||undefined)){results.push({key,error:'모델·관서·부서·선택항목을 확인하세요.'});continue}
   if(current&&fields.stationId!==current.stationId){results.push({key,error:'관서 변경은 개별 장비 화면에서 처리하세요.'});continue}
   try {
    const receipt=db.prepare('INSERT INTO measurement_import_receipts(request_key,input_hash,action,device_id,station_id,editor_id) VALUES(?,?,?,?,?,?)').bind(key,hash,action,id,fields.stationId,editor)
    if(action==='create'){
     await db.batch([db.prepare(`INSERT INTO measurement_devices(id,model_id,station_id,department_id,classification_id,status_id,type_id,management_number,serial_number,manufactured_on,issued_on,change_on,change_details,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,fields.modelId,fields.stationId,fields.departmentId,fields.classificationId,fields.statusId,fields.typeId,fields.managementNumber,fields.serialNumber,fields.manufacturedOn,fields.issuedOn,today(),'엑셀 일괄 등록',editor),db.prepare(`INSERT INTO measurement_schedules(device_id,kind,interval_months,legacy_last_on,next_due_on,source,updated_by) VALUES(?,'calibration',?,?,?,'import',?)`).bind(id,fields.calibrationMonths,fields.lastCalibrationOn,fields.nextCalibrationOn,editor),receipt])
    }else{
     const guarded=db.prepare(`INSERT INTO measurement_import_receipts(request_key,input_hash,action,device_id,station_id,editor_id) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM measurement_devices d JOIN measurement_schedules s ON s.device_id=d.id AND s.kind='calibration' WHERE d.id=? AND d.version=? AND s.version=?)`).bind(key,hash,action,id,fields.stationId,editor,id,raw.version,raw.scheduleVersion)
     const changed=await db.batch([guarded,db.prepare(`UPDATE measurement_devices SET model_id=?,department_id=?,classification_id=?,status_id=?,type_id=?,management_number=?,serial_number=?,manufactured_on=?,issued_on=?,version=version+1,change_kind=?,change_on=?,change_details=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM measurement_import_receipts WHERE request_key=?)`).bind(fields.modelId,fields.departmentId,fields.classificationId,fields.statusId,fields.typeId,fields.managementNumber,fields.serialNumber,fields.manufacturedOn,fields.issuedOn,fields.departmentId===current!.departmentId?'correction':'transfer',today(),'엑셀 일괄 갱신',editor,id,raw.version,key),db.prepare(`UPDATE measurement_schedules SET interval_months=?,legacy_last_on=coalesce(?,legacy_last_on),next_due_on=coalesce(?,next_due_on),source='import',version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE device_id=? AND kind='calibration' AND version=? AND EXISTS(SELECT 1 FROM measurement_import_receipts WHERE request_key=?)`).bind(fields.calibrationMonths,fields.lastCalibrationOn,fields.nextCalibrationOn,editor,id,raw.scheduleVersion,key)])
     if(!changed[0].meta.changes||!changed[1].meta.changes||!changed[2].meta.changes)throw Error('conflict')
    }
    results.push({key,id})
   }catch{results.push({key,error:'등록 충돌 또는 중복 관리번호입니다. 행을 확인한 후 재시도하세요.'})}
  }
  const failed=results.filter(x=>x.error).length
  return json({results,success:results.length-failed,failed},failed?207:201)
 }
 if(path==='/api/admin/measurements/org-units') {
  if(method==='GET')return json({items:(await db.prepare('SELECT * FROM measurement_org_units ORDER BY unit_type DESC,parent_id,sort_order,name').all()).results})
  if(method!=='POST')return problem(405,'지원하지 않는 요청 방식입니다.')
  const input=await readJson(request,2000);const name=clean(input?.name,100),type=input?.unitType
  const parent=type==='department'?clean(input?.parentId,100):null
  if(!name||!['station','department'].includes(type)||type==='department'&&!parent)return problem(400,'관서·부서 이름과 상위 관서를 확인하세요.')
  if(parent&&!await db.prepare("SELECT 1 FROM measurement_org_units WHERE id=? AND unit_type='station' AND active=1").bind(parent).first())return problem(400,'활성 관서를 선택하세요.')
  const id=crypto.randomUUID()
  try{await db.prepare('INSERT INTO measurement_org_units(id,parent_id,unit_type,name,updated_by) VALUES(?,?,?,?,?)').bind(id,parent,type,name,editor).run()}
  catch{return problem(409,'같은 관서 또는 부서 이름이 이미 있습니다.')}
  return json({id},201)
 }
 const unit=/^\/api\/admin\/measurements\/org-units\/([\w-]+)$/.exec(path)
 if(unit) {
  if(method!=='PUT')return problem(405,'지원하지 않는 요청 방식입니다.')
  const input=await readJson(request,2000),name=clean(input?.name,100),active=input?.active
  if(!name||typeof active!=='boolean'||!Number.isSafeInteger(input?.version))return problem(400,'이름, 활성 상태와 버전을 확인하세요.')
  try{const updated=await db.prepare('UPDATE measurement_org_units SET name=?,active=?,sort_order=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?')
   .bind(name,Number(active),Number.isSafeInteger(input?.sortOrder)?input.sortOrder:0,editor,unit[1],input.version).run()
   return updated.meta.changes?json({version:input.version+1}):problem(409,'관서·부서가 변경됐습니다. 새로고침하세요.')
  }catch{return problem(409,'이름이 중복되거나 참조 상태가 변경됐습니다.')}
 }
 if(path==='/api/admin/measurements/lookups') {
  if(method==='GET')return json({items:(await db.prepare('SELECT * FROM measurement_lookup_values ORDER BY kind,sort_order,label').all()).results})
  if(method!=='POST')return problem(405,'지원하지 않는 요청 방식입니다.')
  const input=await readJson(request,2000),label=clean(input?.label,150),kind=input?.kind
  const scope=input?.scopeStationId?clean(input.scopeStationId,100):null
  if(!label||!kinds.includes(kind)||input?.scopeStationId&& !scope)return problem(400,'선택항목 종류와 이름을 확인하세요.')
  if(scope&&!await db.prepare("SELECT 1 FROM measurement_org_units WHERE id=? AND unit_type='station' AND active=1").bind(scope).first())return problem(400,'관서 범위를 확인하세요.')
  const id=crypto.randomUUID(),code='custom-'+id.slice(0,8)
  try{await db.prepare('INSERT INTO measurement_lookup_values(id,kind,scope_station_id,code,label,updated_by) VALUES(?,?,?,?,?,?)').bind(id,kind,scope,code,label,editor).run()}
  catch{return problem(409,'같은 선택항목 이름이 이미 있습니다.')}
  return json({id},201)
 }
 const lookup=/^\/api\/admin\/measurements\/lookups\/([\w-]+)$/.exec(path)
 if(lookup) {
  if(method!=='PUT')return problem(405,'지원하지 않는 요청 방식입니다.')
  const input=await readJson(request,2000),label=clean(input?.label,150),active=input?.active
  if(!label||typeof active!=='boolean'||!Number.isSafeInteger(input?.version))return problem(400,'선택항목 이름, 활성 상태와 버전을 확인하세요.')
  try{const updated=await db.prepare('UPDATE measurement_lookup_values SET label=?,active=?,sort_order=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?')
   .bind(label,Number(active),Number.isSafeInteger(input?.sortOrder)?input.sortOrder:0,editor,lookup[1],input.version).run()
   return updated.meta.changes?json({version:input.version+1}):problem(409,'선택항목이 변경됐습니다. 새로고침하세요.')
  }catch{return problem(409,'이름이 중복되거나 참조 상태가 변경됐습니다.')}
 }
 if(path==='/api/admin/measurements/devices') {
  if(method==='GET') {
   const params=url.searchParams,q=(params.get('q')??'').trim().slice(0,100)
   const station=params.get('station')??'',department=params.get('department')??'',classification=params.get('classification')??'',status=params.get('status')??'',months=Number(params.get('months')||0)
   if(!Number.isSafeInteger(months)||months<0||months>240)return problem(400,'교정주기 필터를 확인하세요.')
   const page=Math.min(maxPage,Math.max(1,Math.trunc(Number(params.get('page')))||1))
   const sort=({last_asc:'lastCalibrationOn ASC',last_desc:'lastCalibrationOn DESC',next_asc:'schedule.next_due_on ASC',next_desc:'schedule.next_due_on DESC'} as Record<string,string>)[params.get('sort')??'']??'d.updated_at DESC'
   const filter=` WHERE (?1='' OR instr(lower(coalesce(source.name,r.name)),lower(?1))>0 OR instr(lower(coalesce(source.model,r.model_name,'')),lower(?1))>0 OR instr(lower(coalesce(source.manufacturer,r.manufacturer,'')),lower(?1))>0 OR instr(lower(d.serial_number),lower(?1))>0 OR instr(lower(coalesce(d.management_number,'')),lower(?1))>0)
    AND (?2='' OR d.station_id=?2) AND (?3='' OR d.department_id=?3) AND (?4='' OR d.classification_id=?4) AND (?5='' OR d.status_id=?5) AND (?6=0 OR schedule.interval_months=?6)`
   const args=[q,station,department,classification,status,months]
   const [items,count]=await db.batch([
    db.prepare(`SELECT ${columns} ${listRows} ${filter} ORDER BY ${sort} NULLS LAST,d.id LIMIT 50 OFFSET ?7`).bind(...args,(page-1)*50),
    db.prepare(`SELECT count(*) AS total ${listRows} ${filter}`).bind(...args),
   ])
   return json({items:items.results,total:(count.results[0] as {total:number}).total,page})
  }
  if(method!=='POST')return problem(405,'지원하지 않는 요청 방식입니다.')
  const input=await readJson(request,8000),fields=input&&parseDevice(input)
  if(!fields)return problem(400,'실물장비 입력값과 날짜를 확인하세요.')
  if(!await validChoices(db,fields))return problem(400,'활성 모델·관서·부서·선택항목을 확인하세요.')
  const id=crypto.randomUUID(),on=isoDate(input.changeOn??today())
  if(!on)return problem(400,'등록일을 확인하세요.')
  try {await db.batch([
   db.prepare(`INSERT INTO measurement_devices(id,model_id,station_id,department_id,classification_id,status_id,type_id,management_number,serial_number,manufactured_on,issued_on,change_on,change_details,updated_by)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,fields.modelId,fields.stationId,fields.departmentId,fields.classificationId,fields.statusId,fields.typeId,fields.managementNumber,fields.serialNumber,fields.manufacturedOn,fields.issuedOn,on,'실물장비 등록',editor),
   db.prepare(`INSERT INTO measurement_schedules(device_id,kind,interval_months,legacy_last_on,next_due_on,updated_by) VALUES(?,'calibration',?,?,?,?)`)
    .bind(id,fields.calibrationMonths,fields.lastCalibrationOn,fields.nextCalibrationOn,editor),
  ])}catch{return problem(409,'관리번호 중복 또는 등록 충돌을 확인하세요.')}
  return json({id},201)
 }
 const match=/^\/api\/admin\/measurements\/devices\/([\w-]+)(?:\/(events))?$/.exec(path)
 if(!match)return problem(404,'실물장비 경로를 찾을 수 없습니다.')
 const id=match[1]
 if(match[2]==='events'){
  if(method!=='GET')return problem(405,'지원하지 않는 요청 방식입니다.')
  return json({items:(await db.prepare('SELECT * FROM measurement_device_events WHERE device_id=? ORDER BY occurred_on DESC,created_at DESC LIMIT 200').bind(id).all()).results})
 }
 const current=await db.prepare(`SELECT ${columns} ${listRows} WHERE d.id=?`).bind(id).first<Device>()
 if(!current)return problem(404,'실물장비를 찾을 수 없습니다.')
 if(method==='GET')return json(current)
 if(method!=='PUT')return problem(405,'지원하지 않는 요청 방식입니다.')
 const input=await readJson(request,8000),fields=input&&parseDevice(input)
 if(!fields||!Number.isSafeInteger(input?.version)||!Number.isSafeInteger(input?.scheduleVersion))return problem(400,'실물장비 입력값과 버전을 확인하세요.')
 if(input.version!==current.version||input.scheduleVersion!==current.scheduleVersion)return problem(409,'실물장비가 변경됐습니다. 새로고침하세요.')
 if(!await validChoices(db,fields,current))return problem(400,'활성 모델·관서·부서·선택항목을 확인하세요.')
 const event=eventKinds.includes(input.eventType)?input.eventType:'correction',on=isoDate(input.changeOn??today()),details=clean(input.details??'',1000)
 if(!on||details===null||event!=='correction'&&!details)return problem(400,'변경일자와 변경내용을 확인하세요.')
 if(fields.departmentId!==current.departmentId&&event!=='transfer')return problem(400,'부서 이동은 변경 종류를 부서 이동으로 선택하세요.')
 const retired=event==='retire'?new Date().toISOString():event==='return'?null:current.retiredAt
 try {const results=await db.batch([
  db.prepare(`UPDATE measurement_devices SET model_id=?,station_id=?,department_id=?,classification_id=?,status_id=?,type_id=?,management_number=?,serial_number=?,manufactured_on=?,issued_on=?,retired_at=?,version=version+1,change_kind=?,change_on=?,change_details=?,updated_by=?,updated_at=CURRENT_TIMESTAMP
   WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM measurement_schedules WHERE device_id=? AND kind='calibration' AND version=?)`)
   .bind(fields.modelId,fields.stationId,fields.departmentId,fields.classificationId,fields.statusId,fields.typeId,fields.managementNumber,fields.serialNumber,fields.manufacturedOn,fields.issuedOn,retired,event,on,details,editor,id,input.version,id,input.scheduleVersion),
  db.prepare(`UPDATE measurement_schedules SET interval_months=?,legacy_last_on=?,next_due_on=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE device_id=? AND kind='calibration' AND version=? AND changes()=1`)
   .bind(fields.calibrationMonths,fields.lastCalibrationOn,fields.nextCalibrationOn,editor,id,input.scheduleVersion),
 ])
 return results[0].meta.changes&&results[1].meta.changes?json({version:current.version+1,scheduleVersion:current.scheduleVersion+1}):problem(409,'수정 중 충돌했습니다. 새로고침하세요.')
 }catch{return problem(409,'관리번호 중복 또는 변경 충돌을 확인하세요.')}
}
