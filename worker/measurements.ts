import { json, publicRequest, type PublicEnv } from './public-equipment'
import { problem, readJson } from './admin-data'
import { serveFile, type StoredFile } from './file-response'
import { readBytes, verifyUpload, uploadValidationVersion } from './content-assets'
import { sha256 } from './sha256'
import { youtubeSource } from '../shared/content-document'
import { publicCalibration } from './public-calibration'
import { quotaParams, uploadQuota, uploadQuotaGuard, type UsageEnv } from './usage'

type Model = { id:string; public_slug:string; source_equipment_id:string|null; revision_id:string; name:string; manufacturer:string|null; model_name:string|null; cover_asset_id:string|null; edit_version:number; published_id:string|null; sealed_at:string|null; deleted_at:string|null; specs_json:string; usage_text:string; maintenance_text:string; precautions_text:string; videos_json:string }
const row = `SELECT m.id,m.public_slug,m.source_equipment_id,m.deleted_at,r.id AS revision_id,r.name,r.manufacturer,r.model_name,r.cover_asset_id,r.edit_version,r.specs_json,r.usage_text,r.maintenance_text,r.precautions_text,r.videos_json,p.revision_id AS published_id,r.sealed_at FROM measurement_models m JOIN measurement_model_revisions r ON r.id=coalesce((SELECT id FROM measurement_model_revisions WHERE model_id=m.id AND sealed_at IS NULL ORDER BY revision_no DESC LIMIT 1),p.revision_id,(SELECT id FROM measurement_model_revisions WHERE model_id=m.id ORDER BY revision_no DESC LIMIT 1)) LEFT JOIN measurement_model_publications p ON p.model_id=m.id`
const clean = (value:unknown, max:number) => typeof value === 'string' && value.length <= max ? value.trim() : null
function parse(input: Record<string,unknown>) {
  const name=clean(input.name,200), manufacturer=clean(input.manufacturer,200), model=clean(input.model,200)
  const specs=input.specs, videos=input.videos
  if (!name || !Array.isArray(specs) || specs.length>100 || !specs.every(v=>v && typeof v==='object' && clean(v.label,200) && clean(v.value,1000)!==null)
    || !Array.isArray(videos) || videos.length>30 || !videos.every(v=>v && typeof v==='object' && clean(v.title,200) && typeof v.url==='string' && youtubeSource(v.url))) return null
  const usage=clean(input.usage,20000),maintenance=clean(input.maintenance,20000),precautions=clean(input.precautions,20000)
  if (usage===null || maintenance===null || precautions===null) return null
  return {name,manufacturer,model,specs:JSON.stringify(specs),videos:JSON.stringify(videos),usage,maintenance,precautions}
}
const get = (db:D1DatabaseSession,id:string) => db.prepare(row+' WHERE m.id=?').bind(id).first<Model>()
const summary = `SELECT p.public_slug AS slug,coalesce(src.name,p.name) AS name,coalesce(src.manufacturer,p.manufacturer) AS manufacturer,coalesce(src.model,p.model_name) AS model,coalesce(src.cover_asset_id,p.cover_asset_id) AS coverId,p.source_equipment_id AS sourceEquipmentId,e.public_slug AS sourceSlug FROM public_measurement_models p LEFT JOIN equipment e ON e.id=p.source_equipment_id LEFT JOIN public_equipment src ON src.equipment_id=p.source_equipment_id`
export async function publicMeasurements(request:Request,url:URL,env:PublicEnv) {
  const db=env.DB.withSession('first-primary')
  const path=url.pathname
  if(path.startsWith('/api/measurements/calibration/'))return publicCalibration(request,url,env)
  if (request.method!=='GET' && request.method!=='HEAD') return problem(405,'지원하지 않는 요청 방식입니다.')
  if (path==='/api/measurements/models') {
    const q=(url.searchParams.get('q')??'').trim().slice(0,100)
    const items=await db.prepare(`${summary} WHERE ?='' OR instr(lower(coalesce(src.name,p.name)),lower(?))>0 OR instr(lower(coalesce(src.manufacturer,p.manufacturer,'')),lower(?))>0 OR instr(lower(coalesce(src.model,p.model_name,'')),lower(?))>0 ORDER BY p.name COLLATE NOCASE LIMIT 200`).bind(q,q,q,q).all()
    return json({items:items.results})
  }
  const match=/^\/api\/measurements\/models\/([a-z0-9-]+)$/.exec(path)
  if (match) {
    const item=await db.prepare(`SELECT p.public_slug AS slug,coalesce(src.name,p.name) AS name,coalesce(src.manufacturer,p.manufacturer) AS manufacturer,coalesce(src.model,p.model_name) AS model,coalesce(src.cover_asset_id,p.cover_asset_id) AS coverId,p.source_equipment_id AS sourceEquipmentId,e.public_slug AS sourceSlug,p.specs_json,p.usage_text,p.maintenance_text,p.precautions_text,p.videos_json,p.updated_at FROM public_measurement_models p LEFT JOIN equipment e ON e.id=p.source_equipment_id LEFT JOIN public_equipment src ON src.equipment_id=p.source_equipment_id WHERE p.public_slug=?`).bind(match[1]).first<Record<string,unknown>>()
    if (!item) return problem(404,'측정장비 정보를 찾을 수 없습니다.')
    const files=await db.prepare(`SELECT f.asset_id AS id,f.section,f.title,a.kind FROM measurement_model_files f JOIN public_measurement_models p ON p.revision_id=f.revision_id JOIN assets a ON a.id=f.asset_id WHERE p.public_slug=? AND a.access_state='approved' ORDER BY f.section,f.position`).bind(match[1]).all()
    const source=item.sourceSlug ? await Promise.resolve(publicRequest(request,new URL('/api/equipment/'+item.sourceSlug,url),env)).then(r=>r.ok?r.json():null) : null
    return json({...item,specs:JSON.parse(item.specs_json as string),videos:JSON.parse(item.videos_json as string),files:files.results,source})
  }
  const file=/^\/api\/measurements\/files\/([\w-]+)$/.exec(path)
  if (file) {
    const asset=await db.prepare(`SELECT a.object_key,a.media_type,a.size_bytes,a.original_name FROM assets a WHERE a.id=? AND a.access_state='approved' AND (EXISTS (SELECT 1 FROM public_measurement_models p WHERE p.cover_asset_id=a.id) OR EXISTS (SELECT 1 FROM measurement_model_files f JOIN public_measurement_models p ON p.revision_id=f.revision_id WHERE f.asset_id=a.id))`).bind(file[1]).first<StoredFile>()
    return asset?serveFile(env.FILES,asset,request,url):problem(404,'파일을 찾을 수 없습니다.')
  }
  return problem(404,'경로를 찾을 수 없습니다.')
}
export async function adminMeasurements(db:D1DatabaseSession,bucket:R2Bucket,request:Request,url:URL,editor:string,usageEnv:UsageEnv & PublicEnv) {
  const path=url.pathname.replace(/\/$/,''); const method=request.method
  if (path==='/api/admin/measurements/assets' && method==='GET') {
    const result=await db.prepare(`SELECT a.id,a.original_name AS name,a.kind,a.size_bytes AS size,
      m.id AS modelId,r.name AS modelName,
      EXISTS(SELECT 1 FROM measurement_model_revisions v WHERE v.model_id=m.id AND v.cover_asset_id=a.id
        UNION SELECT 1 FROM measurement_model_files f JOIN measurement_model_revisions v ON v.id=f.revision_id
          WHERE v.model_id=m.id AND f.asset_id=a.id) AS linked
      FROM measurement_model_assets ma JOIN assets a ON a.id=ma.asset_id
      JOIN measurement_models m ON m.id=ma.model_id
      JOIN measurement_model_revisions r ON r.id=coalesce(
        (SELECT id FROM measurement_model_revisions WHERE model_id=m.id AND sealed_at IS NULL LIMIT 1),
        (SELECT revision_id FROM measurement_model_publications WHERE model_id=m.id),
        (SELECT id FROM measurement_model_revisions WHERE model_id=m.id ORDER BY revision_no DESC LIMIT 1))
      ORDER BY a.created_at DESC LIMIT 200`).all()
    return json({items:result.results})
  }
  if (path==='/api/admin/measurements/models' && method==='GET') {
    const rows=await db.prepare(`${row} ORDER BY m.created_at DESC LIMIT 200`).all<Model>()
    return json({items:rows.results.map(v=>({...v,specs:JSON.parse(v.specs_json),videos:JSON.parse(v.videos_json)}))})
  }
  if (path==='/api/admin/measurements/models' && method==='POST') {
    const input=await readJson(request,100_000); if(!input) return problem(400,'입력을 확인하세요.')
    const fields=parse(input);if(!fields)return problem(400,'장비정보를 확인하세요.')
    const source=clean(input.sourceEquipmentId,100)
    if (source===null)return problem(400,'연계 정보를 확인하세요.')
    if (source && !await db.prepare('SELECT 1 FROM equipment WHERE id=? AND deleted_at IS NULL').bind(source).first())return problem(400,'원본 구조장비를 찾을 수 없습니다.')
    const id=crypto.randomUUID(), revision=crypto.randomUUID(),slug=id
    try {await db.batch([
      db.prepare('INSERT INTO measurement_models(id,public_slug,source_equipment_id) VALUES(?,?,?)').bind(id,slug,source||null),
      db.prepare(`INSERT INTO measurement_model_revisions(id,model_id,revision_no,name,manufacturer,model_name,specs_json,usage_text,maintenance_text,precautions_text,videos_json,editor_id) VALUES(?,?,1,?,?,?,?,?,?,?,?,?)`).bind(revision,id,fields.name,fields.manufacturer,fields.model,fields.specs,fields.usage,fields.maintenance,fields.precautions,fields.videos,editor),
    ])}catch{return problem(409,'이미 연결된 원본 장비이거나 등록 중 충돌했습니다.')}
    return json({id,revisionId:revision,editVersion:0},201)
  }
  const match=/^\/api\/admin\/measurements\/models\/([\w-]+)(?:\/(preview|publish|unpublish|trash|restore|files)(?:\/([\w-]+))?)?$/.exec(path)
  if(!match)return problem(404,'경로를 찾을 수 없습니다.')
  const [,id,action,fileId]=match;const item=await get(db,id)
  if(!item)return problem(404,'측정장비를 찾을 수 없습니다.')
  if(action==='preview' && method==='GET') {
    const files=await db.prepare(`SELECT f.asset_id AS id,f.section,f.title,a.kind FROM measurement_model_files f
      JOIN assets a ON a.id=f.asset_id WHERE f.revision_id=? AND a.access_state='approved'
      ORDER BY f.section,f.position`).bind(item.revision_id).all()
    const sourceSlug=item.source_equipment_id && await db.prepare('SELECT public_slug FROM public_equipment WHERE equipment_id=?')
      .bind(item.source_equipment_id).first<string>('public_slug')
    const source=sourceSlug ? await Promise.resolve(publicRequest(request,new URL('/api/equipment/'+sourceSlug,url),{DB:usageEnv.DB,FILES:bucket})).then(r=>r.ok?r.json():null) : null
    return json({slug:item.public_slug,name:item.name,manufacturer:item.manufacturer,model:item.model_name,
      coverId:item.cover_asset_id,specs:JSON.parse(item.specs_json),videos:JSON.parse(item.videos_json),
      usage_text:item.usage_text,maintenance_text:item.maintenance_text,precautions_text:item.precautions_text,
      files:files.results,source,sourceUnavailable:Boolean(item.source_equipment_id&&!source)})
  }
  if(!action && method==='GET') {
    const files=await db.prepare('SELECT f.asset_id AS id,f.section,f.title,a.kind FROM measurement_model_files f JOIN assets a ON a.id=f.asset_id WHERE f.revision_id=? ORDER BY f.section,f.position').bind(item.revision_id).all()
    return json({...item,specs:JSON.parse(item.specs_json),videos:JSON.parse(item.videos_json),files:files.results})
  }
  if(action==='files' && fileId && (method==='GET'||method==='HEAD')) {
    const asset=await db.prepare(`SELECT a.object_key,a.media_type,a.size_bytes,a.original_name FROM assets a JOIN measurement_model_assets ma ON ma.asset_id=a.id WHERE ma.model_id=? AND a.id=? AND a.access_state='approved'`).bind(id,fileId).first<StoredFile>()
    return asset?serveFile(bucket,asset,request,url):problem(404,'파일을 찾을 수 없습니다.')
  }
  if (item.deleted_at && action!=='restore')return problem(409,'휴지통의 장비입니다.')
  if(action==='files' && !fileId && method==='POST') {
    const version=Number(url.searchParams.get('version')), kind=url.searchParams.get('kind'), name=url.searchParams.get('name')??'', section=url.searchParams.get('section')??'', title=url.searchParams.get('title')??''
    const mime=request.headers.get('content-type')
    if(version!==item.edit_version || item.published_id===item.revision_id || !['cover','inline_image','uploaded_pdf'].includes(kind??'') || !['image/jpeg','image/png','application/pdf'].includes(mime??'') || !name || name.length>255 || (/[/\\]/.test(name) || [...name].some(c=>c.charCodeAt(0)<32)) || (kind==='uploaded_pdf' ? !/\.pdf$/i.test(name)||mime!=='application/pdf' : mime==='image/jpeg'?!/\.jpe?g$/i.test(name):mime==='image/png'?!/\.png$/i.test(name):true) || kind!=='cover' && (!['usage','maintenance','precautions','related'].includes(section)||!clean(title,200)))return problem(400,'파일 종류, 이름 또는 수정 버전을 확인하세요.')
    const limit=kind==='uploaded_pdf'?25*1024**2:10*1024**2
    const bytes=await readBytes(request,limit);if(!bytes)return problem(413,'파일 크기 제한을 초과했습니다.')
    const hash=await sha256(bytes)
    if(!await verifyUpload(bytes,mime as 'image/jpeg'|'image/png'|'application/pdf'))return problem(422,'파일 검증에 실패했습니다.')
    const assetId=crypto.randomUUID(),key=`measurements/${id}/${assetId}.${mime==='application/pdf'?'pdf':mime==='image/png'?'png':'jpg'}`
    const inserted=await db.prepare(`INSERT INTO assets(id,kind,object_key,original_name,media_type,size_bytes,sha256,validation_version) SELECT ?,?,?,?,?,?,?,? WHERE ${uploadQuotaGuard}`).bind(assetId,kind,key,name,mime,bytes.length,hash,uploadValidationVersion,...quotaParams(usageEnv,bytes.length)).run()
    if(!inserted.meta.changes)return await uploadQuota(db,usageEnv,bytes.length)?problem(409,'업로드 중 충돌했습니다.'):problem(413,'업로드 한도에 도달했습니다.')
    try {
      const stored=await bucket.put(key,bytes,{sha256:hash,httpMetadata:{contentType:mime!}})
      if(stored.size!==bytes.length||stored.checksums.toJSON().sha256!==hash)throw new Error('checksum')
      const saved=await db.batch([
        db.prepare('INSERT INTO measurement_model_assets(model_id,asset_id) VALUES(?,?)').bind(id,assetId),
        db.prepare('UPDATE assets SET access_state=\'approved\' WHERE id=?').bind(assetId),
        kind==='cover'?db.prepare('UPDATE measurement_model_revisions SET cover_asset_id=?,edit_version=edit_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND edit_version=? AND sealed_at IS NULL').bind(assetId,item.revision_id,version):db.prepare(`INSERT INTO measurement_model_files(revision_id,asset_id,section,title)
          SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM measurement_model_revisions
            WHERE id=? AND edit_version=? AND sealed_at IS NULL)`).bind(item.revision_id,assetId,section,title,item.revision_id,version),
      ])
      if (!saved[2].meta.changes) return problem(409,'업로드 중 수정본이 변경되었습니다. 저장된 파일은 정리 대상으로 남았습니다.')
      return json({id:assetId,editVersion:version+(kind==='cover'?1:0)},201)
    }catch{return problem(503,'파일 저장을 완료하지 못했습니다. 다시 시도하세요.')}
  }
  const input=await readJson(request,100_000);if(!input)return problem(400,'요청을 확인하세요.')
  if(input.version!==item.edit_version)return problem(409,'최신 편집 버전을 다시 확인하세요.')
  if(!action && method==='PUT') {
    const fields=parse(input);if(!fields)return problem(400,'장비정보를 확인하세요.')
    if(item.sealed_at) {
      const revision=crypto.randomUUID()
      const source=clean(input.sourceEquipmentId,100)
      if(source===null || (source||null)!==item.source_equipment_id)return problem(409,'원본 장비 연결 변경은 별도 검토가 필요합니다.')
      await db.batch([
        db.prepare(`INSERT INTO measurement_model_revisions(id,model_id,revision_no,name,manufacturer,model_name,cover_asset_id,specs_json,usage_text,maintenance_text,precautions_text,videos_json,editor_id) SELECT ?,model_id,revision_no+1,?,?,?,?,?,?,?,?,?,? FROM measurement_model_revisions WHERE id=?`).bind(revision,fields.name,fields.manufacturer,fields.model,item.cover_asset_id,fields.specs,fields.usage,fields.maintenance,fields.precautions,fields.videos,editor,item.revision_id),
        db.prepare('INSERT INTO measurement_model_files(revision_id,asset_id,section,title,position) SELECT ?,asset_id,section,title,position FROM measurement_model_files WHERE revision_id=?').bind(revision,item.revision_id),
      ])
      return json({revisionId:revision,editVersion:0})
    }
    const source=clean(input.sourceEquipmentId,100)
    if(source===null || (source||null)!==item.source_equipment_id)return problem(409,'원본 장비 연결 변경은 별도 검토가 필요합니다.')
    const result=await db.prepare('UPDATE measurement_model_revisions SET name=?,manufacturer=?,model_name=?,specs_json=?,usage_text=?,maintenance_text=?,precautions_text=?,videos_json=?,edit_version=edit_version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND edit_version=? AND sealed_at IS NULL').bind(fields.name,fields.manufacturer,fields.model,fields.specs,fields.usage,fields.maintenance,fields.precautions,fields.videos,item.revision_id,input.version).run()
    return result.meta.changes?json({revisionId:item.revision_id,editVersion:item.edit_version+1}):problem(409,'수정 중 충돌했습니다.')
  }
  if(method==='POST'&&action==='publish') {
    if(item.source_equipment_id && !await db.prepare('SELECT 1 FROM public_equipment WHERE equipment_id=?').bind(item.source_equipment_id).first())return problem(409,'원본 구조장비가 공개되어 있지 않습니다.')
    await db.batch([db.prepare('UPDATE measurement_model_revisions SET sealed_at=coalesce(sealed_at,CURRENT_TIMESTAMP) WHERE id=?').bind(item.revision_id),db.prepare('INSERT INTO measurement_model_publications(model_id,revision_id) VALUES(?,?) ON CONFLICT(model_id) DO UPDATE SET revision_id=excluded.revision_id,published_at=CURRENT_TIMESTAMP').bind(id,item.revision_id)])
    return json({ok:true})
  }
  if(method==='POST'&&['unpublish','trash','restore'].includes(action??'')) {
    if(action==='unpublish')await db.prepare('DELETE FROM measurement_model_publications WHERE model_id=?').bind(id).run()
    else await db.prepare(`UPDATE measurement_models SET deleted_at=${action==='trash'?'CURRENT_TIMESTAMP':'NULL'} WHERE id=?`).bind(id).run()
    return json({ok:true})
  }
  return problem(405,'지원하지 않는 요청 방식입니다.')
}
