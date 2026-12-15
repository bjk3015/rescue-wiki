import { problem, readJson } from './admin-data'
import { json } from './public-equipment'
import { readBytes, verifyUpload, uploadValidationVersion } from './content-assets'
import { sha256 } from './sha256'
import { serveFile, type StoredFile } from './file-response'
import { quotaParams, uploadQuota, uploadQuotaGuard, type UsageEnv } from './usage'

const string=(v:unknown,max=200)=>typeof v==='string' && v.length<=max && ![...v].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)?v.trim():null
const date=(v:unknown)=>{if(v===null||v==='')return null;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return undefined;const [y,m,d]=v.split('-').map(Number),x=new Date(Date.UTC(y,m-1,d));return x.getUTCFullYear()===y&&x.getUTCMonth()===m-1&&x.getUTCDate()===d?v:undefined}
const money=(v:unknown)=>v===null||v===''?null:Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=1_000_000_000_000?v:undefined
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(v)?v:null
const rows=(db:D1DatabaseSession,sql:string,...args:unknown[])=>db.prepare(sql).bind(...args).all()
type Device={id:string;station_id:string;department_id:string;retired_at:string|null;station_name:string;department_name:string}
type Project={id:string;station_id:string;version:number;state:string}
type EventInput={deviceId:string;kind:string;performedOn:string;agency:string;result:string;certificateNumber:string;costKrw:number|null;notes:string;nextDueOn:string|null;projectId:string|null;supersedesEventId:string|null;certificateIds:string[];repeatConfirmed:boolean}
function parseEvent(raw:Record<string,unknown>):EventInput|null {
 const deviceId=uuid(raw.deviceId),kind=raw.kind,performedOn=date(raw.performedOn),agency=string(raw.agency),result=string(raw.result),certificateNumber=string(raw.certificateNumber??'',100),notes=string(raw.notes??'',2000),costKrw=money(raw.costKrw??null),nextDueOn=date(raw.nextDueOn??null),projectId=raw.projectId?uuid(raw.projectId):null,supersedesEventId=raw.supersedesEventId?uuid(raw.supersedesEventId):null
 const certificateIds=raw.certificateIds,repeatConfirmed=raw.repeatConfirmed===true
 if(!deviceId||!['inspection','calibration'].includes(kind as string)||!performedOn||!agency||!result||certificateNumber===null||notes===null||costKrw===undefined||nextDueOn===undefined||raw.projectId&&!projectId||raw.supersedesEventId&&!supersedesEventId||!Array.isArray(certificateIds)||certificateIds.length>10||!certificateIds.every(uuid)||new Set(certificateIds).size!==certificateIds.length)return null
 return {deviceId,kind:kind as string,performedOn,agency,result,certificateNumber,costKrw:costKrw as number|null,notes,nextDueOn,projectId,supersedesEventId,certificateIds,repeatConfirmed}
}
const effective=`SELECT e.*,NOT EXISTS(SELECT 1 FROM measurement_calibration_events n WHERE n.supersedes_event_id=e.id) AS isCurrent,d.serial_number AS serialNumber,d.management_number AS managementNumber,
 m.name AS modelName,st.name AS stationName,dep.name AS departmentName,
 e.department_name_at_event AS departmentNameAtEvent,
 (SELECT json_group_array(json_object('id',c.id,'number',c.certificate_number,'assetId',c.asset_id)) FROM measurement_event_certificates ec JOIN measurement_certificates c ON c.id=ec.certificate_id WHERE ec.event_id=e.id) AS certificates
 FROM measurement_calibration_events e JOIN measurement_devices d ON d.id=e.device_id
 JOIN measurement_org_units st ON st.id=d.station_id JOIN measurement_org_units dep ON dep.id=d.department_id
 JOIN measurement_models mm ON mm.id=d.model_id JOIN measurement_model_revisions m ON m.model_id=mm.id AND m.id=coalesce((SELECT id FROM measurement_model_revisions WHERE model_id=mm.id AND sealed_at IS NULL LIMIT 1),(SELECT revision_id FROM measurement_model_publications WHERE model_id=mm.id),(SELECT id FROM measurement_model_revisions WHERE model_id=mm.id ORDER BY revision_no DESC LIMIT 1))`

async function addEvent(db:D1DatabaseSession,editor:string,requestId:string,input:EventInput){
 const requestHash=await sha256(new TextEncoder().encode(JSON.stringify(input)))
 const existing=await db.prepare('SELECT id,request_hash FROM measurement_calibration_events WHERE request_id=? AND device_id=?').bind(requestId,input.deviceId).first<{id:string;request_hash:string}>()
 if(existing)return existing.request_hash===requestHash?{id:existing.id,reused:true}:{error:'같은 요청 ID의 등록 내용이 다릅니다. 새 요청으로 등록하세요.'}
 const device=await db.prepare('SELECT d.id,d.station_id,d.department_id,d.retired_at,st.name AS station_name,dep.name AS department_name FROM measurement_devices d JOIN measurement_org_units st ON st.id=d.station_id JOIN measurement_org_units dep ON dep.id=d.department_id WHERE d.id=?').bind(input.deviceId).first<Device>()
 if(!device)return {error:'실물장비를 찾을 수 없습니다.'}
 if(input.projectId){const target=await db.prepare('SELECT 1 FROM measurement_project_targets t JOIN measurement_projects p ON p.id=t.project_id WHERE t.project_id=? AND t.device_id=? AND t.removed_at IS NULL AND p.station_id=?').bind(input.projectId,device.id,device.station_id).first();if(!target)return {error:'사업 대상장비가 아닙니다.'}}
 if(input.supersedesEventId){const prior=await db.prepare('SELECT device_id FROM measurement_calibration_events WHERE id=?').bind(input.supersedesEventId).first<{device_id:string}>();if(prior?.device_id!==device.id)return {error:'정정할 이력이 다른 장비에 속합니다.'};if(await db.prepare('SELECT 1 FROM measurement_calibration_events WHERE supersedes_event_id=?').bind(input.supersedesEventId).first())return {error:'이미 정정된 이력입니다.'}}
 if(!input.supersedesEventId){const same=await db.prepare('SELECT 1 FROM measurement_calibration_events e WHERE e.device_id=? AND e.kind=? AND e.performed_on=? AND e.project_id IS ? AND NOT EXISTS(SELECT 1 FROM measurement_calibration_events n WHERE n.supersedes_event_id=e.id) LIMIT 1').bind(device.id,input.kind,input.performedOn,input.projectId).first()
  if(same&&(!input.repeatConfirmed||!input.notes.trim()))return {error:'같은 날짜·구분의 결과가 있습니다. 정정하거나 재검·재교정 사유를 적고 중복 등록을 확인하세요.'}
 }
 if(input.certificateIds.length){const certs=await db.prepare(`SELECT id FROM measurement_certificates WHERE station_id=? AND id IN (${input.certificateIds.map(()=>'?').join(',')})`).bind(device.station_id,...input.certificateIds).all();if(certs.results.length!==input.certificateIds.length)return {error:'성적서의 소속 관서를 확인하세요.'}}
 const id=crypto.randomUUID()
 try{const batch=[db.prepare(`INSERT INTO measurement_calibration_events(id,device_id,project_id,kind,performed_on,agency,result,certificate_number,cost_krw,notes,next_due_on,station_id_at_event,department_id_at_event,station_name_at_event,department_name_at_event,supersedes_event_id,request_id,request_hash,editor_id)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,device.id,input.projectId,input.kind,input.performedOn,input.agency,input.result,input.certificateNumber,input.costKrw,input.notes,input.nextDueOn,device.station_id,device.department_id,device.station_name,device.department_name,input.supersedesEventId,requestId,requestHash,editor),
 ...input.certificateIds.map(cert=>db.prepare('INSERT INTO measurement_event_certificates(event_id,certificate_id,linked_by) VALUES(?,?,?)').bind(id,cert,editor))]
 if(input.nextDueOn!==null)batch.push(db.prepare("UPDATE measurement_schedules SET next_due_on=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE device_id=? AND kind='calibration'").bind(input.nextDueOn,editor,device.id))
 await db.batch(batch);return {id}
 }catch{return {error:'등록 중 충돌했습니다. 같은 요청으로 재시도하세요.'}}
}

async function fileAsset(db:D1DatabaseSession,bucket:R2Bucket,request:Request,url:URL,stationId:string,env:UsageEnv){
 const name=string(url.searchParams.get('name'),255),mime=request.headers.get('content-type')
 if(!name||!name.toLowerCase().endsWith('.pdf')||mime!=='application/pdf'||/[\\/]/.test(name))return {error:problem(400,'PDF 파일 이름과 형식을 확인하세요.')}
 const bytes=await readBytes(request,25*1024**2)
 if(!bytes)return {error:problem(413,'PDF 크기 제한을 초과했습니다.')}
 const hash=await sha256(bytes)
 if(!await verifyUpload(bytes,'application/pdf'))return {error:problem(422,'PDF 보안 검증에 실패했습니다.')}
 const prior=await db.prepare(`SELECT a.id FROM assets a WHERE a.sha256=? AND a.size_bytes=? AND a.access_state='approved' AND a.kind='uploaded_pdf'
 AND (EXISTS(SELECT 1 FROM measurement_certificates c WHERE c.asset_id=a.id AND c.station_id=?)
 OR EXISTS(SELECT 1 FROM measurement_project_files f JOIN measurement_projects p ON p.id=f.project_id WHERE f.asset_id=a.id AND p.station_id=?)) LIMIT 1`).bind(hash,bytes.length,stationId,stationId).first<{id:string}>()
 if(prior)return {id:prior.id,reused:true}
 const id=crypto.randomUUID(),key=`measurements/internal/${stationId}/${id}.pdf`
 const inserted=await db.prepare(`INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256,validation_version) SELECT ?,'uploaded_pdf',? ,?,'application/pdf',?,?,? WHERE ${uploadQuotaGuard}`).bind(id,key,name,bytes.length,hash,uploadValidationVersion,...quotaParams(env,bytes.length)).run()
 if(!inserted.meta.changes)return {error:await uploadQuota(db,env,bytes.length)?problem(409,'업로드 중 충돌했습니다. 다시 시도하세요.'):problem(413,'저장 한도에 도달했습니다.')}
 try{const stored=await bucket.put(key,bytes,{sha256:hash,httpMetadata:{contentType:'application/pdf'}});if(stored.size!==bytes.length||stored.checksums.toJSON().sha256!==hash)throw Error('checksum');await db.prepare("UPDATE assets SET access_state='approved' WHERE id=?").bind(id).run();return {id,reused:false}}
 catch{return {error:problem(503,'PDF 저장을 완료하지 못했습니다. 다시 시도하세요.')}}
}

export async function adminCalibration(db:D1DatabaseSession,bucket:R2Bucket,request:Request,url:URL,editor:string,env:UsageEnv){
 const path=url.pathname.replace(/\/$/,'');const method=request.method
 if(path==='/api/admin/measurements/projects'){
  if(method==='GET'){const q=url.searchParams,year=Number(q.get('year')||0),station=q.get('station')??'';if(year&&(!Number.isInteger(year)||year<2000||year>2200))return problem(400,'연도를 확인하세요.');return json({items:(await rows(db,`SELECT p.*,st.name AS stationName,(SELECT count(*) FROM measurement_project_targets t WHERE t.project_id=p.id AND t.removed_at IS NULL) AS targetCount,(SELECT count(*) FROM measurement_calibration_events e WHERE e.project_id=p.id AND NOT EXISTS(SELECT 1 FROM measurement_calibration_events n WHERE n.supersedes_event_id=e.id)) AS eventCount FROM measurement_projects p JOIN measurement_org_units st ON st.id=p.station_id WHERE (?=0 OR p.year=?) AND (?='' OR p.station_id=?) ORDER BY p.year DESC,p.created_at DESC LIMIT 200`,year,year,station,station)).results})}
  if(method!=='POST')return problem(405,'지원하지 않는 요청입니다.')
  const x=await readJson(request,4000),station=uuid(x?.stationId),year=x?.year,period=x?.period,name=string(x?.name),starts=date(x?.startsOn??null),ends=date(x?.endsOn??null),agency=string(x?.agency??''),budget=money(x?.budgetKrw??null),state=x?.state??'planned',source=x?.copyFromId?uuid(x.copyFromId):null
  if(!station||!Number.isInteger(year)||year<2000||year>2200||!['first','second','other'].includes(period)||!name||starts===undefined||ends===undefined||starts&&ends&&starts>ends||agency===null||budget===undefined||!['planned','active','completed','cancelled'].includes(state)||x?.copyFromId&&!source)return problem(400,'사업 입력값을 확인하세요.')
  const unit=await db.prepare("SELECT 1 FROM measurement_org_units WHERE id=? AND unit_type='station'").bind(station).first();if(!unit)return problem(400,'관서를 확인하세요.')
  if(source&&!await db.prepare('SELECT 1 FROM measurement_projects WHERE id=? AND station_id=?').bind(source,station).first())return problem(400,'이전 사업의 관서를 확인하세요.')
  const id=crypto.randomUUID();await db.prepare('INSERT INTO measurement_projects(id,station_id,year,period,name,starts_on,ends_on,agency,budget_krw,state,copied_from_id,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,station,year,period,name,starts,ends,agency,budget,state,source,editor).run();return json({id},201)
 }
 const project=/^\/api\/admin\/measurements\/projects\/([\w-]+)(?:\/(targets|candidate-targets|available-targets|files|public)(?:\/([\w-]+))?)?$/.exec(path)
 if(project){const [,id,action,fileId]=project;const p=await db.prepare('SELECT * FROM measurement_projects WHERE id=?').bind(id).first<Project>();if(!p)return problem(404,'사업을 찾을 수 없습니다.')
  if(action==='public'){if(method!=='PUT')return problem(405,'지원하지 않는 요청입니다.');const input=await readJson(request,1000);if(typeof input?.publicVisible!=='boolean'||!Number.isSafeInteger(input?.version))return problem(400,'공개 여부와 버전을 확인하세요.');const changed=await db.prepare('UPDATE measurement_projects SET public_visible=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?').bind(Number(input.publicVisible),editor,id,input.version).run();return changed.meta.changes?json({publicVisible:Number(input.publicVisible),version:input.version+1}):problem(409,'사업이 변경됐습니다. 새로고침하세요.')}
  if(action==='candidate-targets'&&method==='GET'){if(!p)return problem(404,'사업을 찾을 수 없습니다.');const source=url.searchParams.get('from')??p.id;const prior=await db.prepare('SELECT station_id FROM measurement_projects WHERE id=?').bind(source).first<{station_id:string}>();if(prior?.station_id!==p.station_id)return problem(400,'다른 관서의 사업입니다.');return json({items:(await rows(db,`SELECT d.id,d.serial_number AS serialNumber,d.department_id AS departmentId,dep.name AS departmentName,d.retired_at AS retiredAt,t.department_id_at_add AS oldDepartmentId,t.department_name_at_add AS oldDepartmentName FROM measurement_project_targets t JOIN measurement_devices d ON d.id=t.device_id JOIN measurement_org_units dep ON dep.id=d.department_id WHERE t.project_id=? AND t.removed_at IS NULL ORDER BY d.serial_number LIMIT 1000`,source)).results})}
  if(action==='available-targets'&&method==='GET')return json({items:(await rows(db,`SELECT d.id,d.serial_number AS serialNumber,d.department_id AS departmentId,dep.name AS departmentName,d.retired_at AS retiredAt,coalesce(r.model_name,r.name) AS model FROM measurement_devices d JOIN measurement_org_units dep ON dep.id=d.department_id JOIN measurement_models m ON m.id=d.model_id JOIN measurement_model_revisions r ON r.id=(SELECT id FROM measurement_model_revisions WHERE model_id=m.id ORDER BY sealed_at IS NULL DESC,revision_no DESC LIMIT 1) WHERE d.station_id=? ORDER BY d.serial_number LIMIT 1000`,p.station_id)).results})
  if(action==='targets'&&method==='GET')return json({items:(await rows(db,`SELECT t.*,d.serial_number AS serialNumber,d.retired_at AS retiredAt,dep.name AS departmentName,EXISTS(SELECT 1 FROM measurement_calibration_events e WHERE e.device_id=d.id AND e.project_id=t.project_id AND NOT EXISTS(SELECT 1 FROM measurement_calibration_events n WHERE n.supersedes_event_id=e.id)) AS completed FROM measurement_project_targets t JOIN measurement_devices d ON d.id=t.device_id JOIN measurement_org_units dep ON dep.id=d.department_id WHERE t.project_id=? ORDER BY t.removed_at IS NULL DESC,t.added_at DESC LIMIT 1000`,id)).results})
  if(action==='targets'&&method==='PUT'){const x=await readJson(request,150000),ids=x?.deviceIds,departments=x?.confirmedDepartments;if(!Number.isSafeInteger(x?.version)||x.version!==p.version||!Array.isArray(ids)||ids.length>1000||!ids.every(uuid)||new Set(ids).size!==ids.length||!departments||typeof departments!=='object')return problem(400,'대상장비와 버전을 확인하세요.')
   const current=(await rows(db,'SELECT device_id FROM measurement_project_targets WHERE project_id=? AND removed_at IS NULL',id)).results.map(r=>r.device_id as string)
   const add=ids.filter((item:string)=>!current.includes(item)),remove=current.filter(item=>!ids.includes(item))
   const devices=ids.length?(await db.prepare(`SELECT d.id,d.station_id,d.department_id,d.retired_at,dep.name AS department_name FROM measurement_devices d JOIN measurement_org_units dep ON dep.id=d.department_id WHERE d.id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all<Device>()).results:[]
   if(devices.length!==ids.length||devices.some(d=>d.station_id!==p.station_id||d.retired_at||departments[d.id]!==d.department_id))return problem(409,'불용·소속 변경 장비가 있습니다. 대상 목록을 다시 확인하세요.')
   try{const batch=[...remove.map(item=>db.prepare('UPDATE measurement_project_targets SET removed_at=CURRENT_TIMESTAMP,removed_by=? WHERE project_id=? AND device_id=? AND removed_at IS NULL').bind(editor,id,item)),...devices.filter(d=>add.includes(d.id)).map(d=>db.prepare(`INSERT INTO measurement_project_targets(project_id,device_id,station_id_at_add,department_id_at_add,department_name_at_add,added_by) VALUES(?,?,?,?,?,?) ON CONFLICT(project_id,device_id) DO UPDATE SET removed_at=NULL,removed_by=NULL,station_id_at_add=excluded.station_id_at_add,department_id_at_add=excluded.department_id_at_add,department_name_at_add=excluded.department_name_at_add,added_by=excluded.added_by,added_at=CURRENT_TIMESTAMP`).bind(id,d.id,d.station_id,d.department_id,d.department_name,editor)),db.prepare('UPDATE measurement_projects SET version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?').bind(editor,id,p.version)];const done=await db.batch(batch);return done.at(-1)?.meta.changes?json({version:p.version+1,targetCount:ids.length}):problem(409,'사업이 변경됐습니다. 새로고침하세요.')}catch{return problem(409,'대상장비가 변경됐습니다. 다시 확인하세요.')}
  }
  if(action==='files'&&fileId&&(method==='GET'||method==='HEAD')){const asset=await db.prepare('SELECT a.object_key,a.media_type,a.size_bytes,a.original_name FROM measurement_project_files f JOIN assets a ON a.id=f.asset_id WHERE f.project_id=? AND f.id=? AND a.access_state=\'approved\'').bind(id,fileId).first<StoredFile>();return asset?serveFile(bucket,asset,request,url):problem(404,'사업 파일을 찾을 수 없습니다.')}
  if(action==='files'&&method==='GET')return json({items:(await rows(db,'SELECT f.id,f.kind,f.replaces_file_id AS replacesFileId,f.created_at AS createdAt,a.original_name AS name,a.size_bytes AS size FROM measurement_project_files f JOIN assets a ON a.id=f.asset_id WHERE f.project_id=? ORDER BY f.created_at DESC LIMIT 200',id)).results})
  if(action==='files'&&method==='POST'){const kind=url.searchParams.get('kind'),replaces=url.searchParams.get('replaces')||null;if(!['official','report'].includes(kind??'')||replaces&&!uuid(replaces))return problem(400,'사업 파일 종류를 확인하세요.');if(replaces&&!await db.prepare('SELECT 1 FROM measurement_project_files WHERE id=? AND project_id=? AND kind=?').bind(replaces,id,kind).first())return problem(400,'교체할 사업 파일을 확인하세요.');const asset=await fileAsset(db,bucket,request,url,p.station_id,env);if(asset.error)return asset.error;const file=crypto.randomUUID();await db.prepare('INSERT INTO measurement_project_files(id,project_id,asset_id,kind,replaces_file_id,created_by) VALUES(?,?,?,?,?,?)').bind(file,id,asset.id,kind,replaces,editor).run();return json({id:file,reused:asset.reused},201)}
  if(!action&&method==='GET')return json({...p,targetCount:await db.prepare('SELECT count(*) AS n FROM measurement_project_targets WHERE project_id=? AND removed_at IS NULL').bind(id).first<number>('n')})
  if(!action&&method==='PUT'){const x=await readJson(request,4000),year=x?.year,period=x?.period,name=string(x?.name),starts=date(x?.startsOn??null),ends=date(x?.endsOn??null),agency=string(x?.agency??''),budget=money(x?.budgetKrw??null),state=x?.state;if(!Number.isSafeInteger(x?.version)||x.version!==p.version||!Number.isInteger(year)||year<2000||year>2200||!['first','second','other'].includes(period)||!name||starts===undefined||ends===undefined||starts&&ends&&starts>ends||agency===null||budget===undefined||!['planned','active','completed','cancelled'].includes(state))return problem(400,'사업 입력값 또는 버전을 확인하세요.');const changed=await db.prepare('UPDATE measurement_projects SET year=?,period=?,name=?,starts_on=?,ends_on=?,agency=?,budget_krw=?,state=?,version=version+1,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?').bind(year,period,name,starts,ends,agency,budget,state,editor,id,p.version).run();return changed.meta.changes?json({version:p.version+1}):problem(409,'사업이 변경됐습니다. 새로고침하세요.')}
  return problem(405,'지원하지 않는 요청입니다.')
 }
 if(path==='/api/admin/measurements/certificates'){
  if(method==='GET'){const station=url.searchParams.get('station')??'',year=url.searchParams.get('year')??'';return json({items:(await rows(db,`SELECT c.id,c.station_id AS stationId,c.certificate_number AS certificateNumber,c.agency,c.issued_on AS issuedOn,c.replaces_certificate_id AS replacesCertificateId,c.created_at AS createdAt,a.original_name AS name,a.size_bytes AS size FROM measurement_certificates c JOIN assets a ON a.id=c.asset_id WHERE (?='' OR c.station_id=?) AND (?='' OR substr(c.issued_on,1,4)=?) ORDER BY c.created_at DESC LIMIT 200`,station,station,year,year)).results})}
  if(method!=='POST')return problem(405,'지원하지 않는 요청입니다.')
  const station=uuid(url.searchParams.get('station')),number=string(url.searchParams.get('number')??'',100),agency=string(url.searchParams.get('agency')??''),issued=date(url.searchParams.get('issued')??null),replaces=url.searchParams.get('replaces')||null
  if(!station||number===null||agency===null||issued===undefined||replaces&&!uuid(replaces)||!await db.prepare("SELECT 1 FROM measurement_org_units WHERE id=? AND unit_type='station'").bind(station).first())return problem(400,'성적서 정보를 확인하세요.')
  if(replaces&&!await db.prepare('SELECT 1 FROM measurement_certificates WHERE id=? AND station_id=?').bind(replaces,station).first())return problem(400,'이전 성적서를 확인하세요.')
  const asset=await fileAsset(db,bucket,request,url,station,env);if(asset.error)return asset.error;const id=crypto.randomUUID();await db.prepare('INSERT INTO measurement_certificates(id,station_id,asset_id,certificate_number,agency,issued_on,replaces_certificate_id,created_by) VALUES(?,?,?,?,?,?,?,?)').bind(id,station,asset.id,number,agency,issued,replaces,editor).run();return json({id,reused:asset.reused},201)
 }
 const cert=/^\/api\/admin\/measurements\/certificates\/([\w-]+)\/file$/.exec(path)
 if(cert&&(method==='GET'||method==='HEAD')){const asset=await db.prepare('SELECT a.object_key,a.media_type,a.size_bytes,a.original_name FROM measurement_certificates c JOIN assets a ON a.id=c.asset_id WHERE c.id=? AND a.access_state=\'approved\'').bind(cert[1]).first<StoredFile>();return asset?serveFile(bucket,asset,request,url):problem(404,'성적서를 찾을 수 없습니다.')}
 if(path==='/api/admin/measurements/calibrations'){
  if(method==='GET'){const q=url.searchParams,device=q.get('device')??'',project=q.get('project')??'',year=q.get('year')??'',page=Math.min(10000,Math.max(1,Math.trunc(Number(q.get('page'))||1)));const found=(await rows(db,`${effective} WHERE (?='' OR e.device_id=?) AND (?='' OR e.project_id=?) AND (?='' OR substr(e.performed_on,1,4)=?) ORDER BY e.performed_on DESC,e.created_at DESC,e.id LIMIT 51 OFFSET ?`,device,device,project,project,year,year,(page-1)*50)).results;return json({items:found.slice(0,50),more:found.length>50,page})}
  if(method!=='POST')return problem(405,'지원하지 않는 요청입니다.')
  const x=await readJson(request,40000),requestId=uuid(x?.requestId),items=x?.items
  if(!requestId||!Array.isArray(items)||!items.length||items.length>20)return problem(400,'등록 요청 ID와 장비 목록을 확인하세요.')
  const parsed=items.map(v=>v&&typeof v==='object'?parseEvent(v):null)
  if(parsed.some(v=>!v)||new Set(parsed.map(v=>v?.deviceId)).size!==items.length)return problem(400,'장비별 검·교정 입력을 확인하세요.')
  const results=[]
  for(const item of parsed){results.push({deviceId:item!.deviceId,...await addEvent(db,editor,requestId,item!)})}
  return json({results,success:results.filter(r=>'id' in r).length,failed:results.filter(r=>'error' in r).length},results.some(r=>'error' in r)?207:201)
 }
 const event=/^\/api\/admin\/measurements\/calibrations\/([\w-]+)$/.exec(path)
 if(event&&method==='GET'){const row=await db.prepare(`${effective} WHERE e.id=?`).bind(event[1]).first();return row?json(row):problem(404,'검·교정 이력을 찾을 수 없습니다.')}
 return problem(404,'검·교정 경로를 찾을 수 없습니다.')
}
