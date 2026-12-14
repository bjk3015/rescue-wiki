import assert from 'node:assert/strict'
import {test} from 'node:test'
import {performance} from 'node:perf_hooks'
import console from 'node:console'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DOMParser} from '@xmldom/xmldom'
import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate'
import {makeWorkbook,parseWorkbook,headers} from '../src/admin/measurement-excel.ts'
import {startAdminHarness} from './fixtures/admin-harness.mjs'
import {restoreBackup} from './restore-backup.mjs'

globalThis.DOMParser=DOMParser
const sample=['시험분류','TEST-E','구조대','0001-A','사용','일반','시험 제조사','2026-01-02','2026-01-03','12','2026-02-03','2027-02-03']
test('원본 12열을 D~O 순서로 읽고 시리얼을 보존한다',()=>{
 for(const count of [100,500,1000]){
  const input=Array.from({length:count},(_,i)=>sample.map((v,j)=>j===3?`00${i}-A`:v))
  const start=performance.now(),bytes=makeWorkbook(input),parsed=parseWorkbook(bytes)
  assert.equal(parsed.length,count);assert.deepEqual(parsed[0].values,input[0]);assert.deepEqual(parsed.at(-1).values,input.at(-1));assert.ok(parsed.every(x=>x.issues.length===0))
  assert.ok(bytes.length<8*1024*1024)
  console.log(`${count}행 생성·해석 ${Math.round(performance.now()-start)}ms, ${bytes.length} bytes`)
 }
 const formula=sample.map((v,j)=>j===3?'=HYPERLINK("https://invalid.test")':v)
 assert.equal(parseWorkbook(makeWorkbook([formula]))[0].values[3],formula[3])
 const entries=unzipSync(makeWorkbook([sample]))
 let sheet=strFromU8(entries['xl/worksheets/sheet1.xml'])
 sheet=sheet.replace(/<c r="O2"[^>]*>.*?<\/c>/,'<c r="O2" t="str"><f>EDATE(N2,M2)</f><v>2027-02-03</v></c>')
 entries['xl/worksheets/sheet1.xml']=strToU8(sheet)
 assert.equal(parseWorkbook(zipSync(entries))[0].issues.length,0)
 sheet=sheet.replace(/<c r="D2"[^>]*>.*?<\/c>/,'<c r="D2" t="str"><f>HYPERLINK("bad")</f><v>시험분류</v></c>')
 entries['xl/worksheets/sheet1.xml']=strToU8(sheet)
 assert.ok(parseWorkbook(zipSync(entries))[0].issues.some(x=>x.includes('수식은 가져올 수 없습니다')))
 const bomb=makeWorkbook([sample]),view=new DataView(bomb.buffer,bomb.byteOffset,bomb.byteLength)
 for(let i=0;i<bomb.length-46;i++)if(view.getUint32(i,true)===0x02014b50){view.setUint32(i+24,20*1024*1024,true);break}
 assert.throws(()=>parseWorkbook(bomb),/압축 해제 크기/)
 assert.deepEqual(headers,[...sample.map((_,i)=>headers[i])])
})

test('일괄 등록·갱신·재시도·부분 실패·권한·필터 내보내기',async()=>{
 const {harness,env,token,url,close}=await startAdminHarness()
 const auth={'Cf-Access-Jwt-Assertion':token()},headers={...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/json'}
 const call=async(path,status,init={})=>{const r=await harness.fetch(path,{headers:auth,...init});assert.equal(r.status,status,`${path}: ${await r.clone().text()}`);return r}
 const get=async path=>(await call(path,200)).json()
 const post=async(path,status,body)=>(await call(path,status,{method:'POST',headers,body:JSON.stringify(body)})).json()
 const root='/api/admin/measurements'
 try{
  const units=(await get(root+'/org-units')).items,lookups=(await get(root+'/lookups')).items
  const station=units.find(x=>x.unit_type==='station'),department=units.find(x=>x.unit_type==='department')
  const kind=k=>lookups.find(x=>x.kind===k).id
  const model=await post(root+'/models',201,{name:'가상 엑셀 모델',manufacturer:'시험 제조사',model:'TEST-E',sourceEquipmentId:'',specs:[],usage:'',maintenance:'',precautions:'',videos:[]})
  const fields={stationId:station.id,departmentId:department.id,classificationId:kind('classification'),statusId:kind('status'),typeId:kind('type'),modelId:model.id,serialNumber:'0001-A',managementNumber:'',manufacturedOn:'2026-01-02',issuedOn:'2026-01-03',calibrationMonths:12,lastCalibrationOn:'2026-02-03',nextCalibrationOn:'2027-02-03'}
  await call(root+'/devices/import',401,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
  await call(root+'/devices/import',403,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:'{}'})
  await call('/api/measurements/devices/import',404)
  const rows=[{key:'file-1-row-2',action:'create',fields},{key:'file-1-row-3',action:'create',fields:{...fields,serialNumber:'0002-B'}}]
  const first=await post(root+'/devices/import',201,{rows});assert.equal(first.success,2)
  const retry=await post(root+'/devices/import',201,{rows});assert.ok(retry.results.every(x=>x.reused))
  assert.equal((await get(root+'/devices/export?station='+station.id)).items.length,2)
  const changed=await post(root+'/devices/import',207,{rows:[{...rows[0],fields:{...fields,serialNumber:'changed'}}]});assert.equal(changed.failed,1)
  const invalid=await post(root+'/devices/import',207,{rows:[{key:'file-2-row-2',action:'create',fields:{...fields,classificationId:kind('status')}},{key:'file-2-row-3',action:'create',fields:{...fields,serialNumber:'0003-C'}}]});assert.equal(invalid.success,1);assert.equal(invalid.failed,1)
  const update={key:'file-3-row-2',action:'update',id:first.results[0].id,version:0,scheduleVersion:0,fields:{...fields,serialNumber:'0001-A',nextCalibrationOn:'2027-03-04'}}
  const updated=await post(root+'/devices/import',201,{rows:[update]});assert.equal(updated.success,1)
  assert.equal((await get(root+'/devices/'+update.id)).nextCalibrationOn,'2027-03-04')
  assert.equal((await post(root+'/devices/import',201,{rows:[update]})).results[0].reused,true)
  assert.equal((await post(root+'/devices/import',207,{rows:[{...update,key:'stale-key'}]})).failed,1)
  const stored=await env.DB.prepare('SELECT count(*) AS n FROM measurement_import_receipts').first();assert.equal(stored.n,4)
  const exportRows=(await get(root+'/devices/export?station='+station.id+'&q=0002')).items;assert.equal(exportRows.length,1);assert.equal(exportRows[0].serialNumber,'0002-B')
  assert.equal((await get(root+'/devices/import-reference?station='+station.id)).items.length,3)
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM measurement_calibration_events').first()).n,0)
  assert.equal((await env.DB.prepare('PRAGMA foreign_key_check').all()).results.length,0)
  const archiveId=(await (await call('/api/admin/backup',201,{method:'POST',headers,body:'{}'})).json()).id
  const archive=await (await call('/api/admin/backup/'+archiveId,200)).text(),dir=await mkdtemp(join(tmpdir(),'excel-restore-'))
  try{const path=join(dir,'backup.json');await writeFile(path,archive);const restored=await restoreBackup(path,true);assert.equal(restored.verified,true);assert.equal(restored.tables.measurement_import_receipts,4)}finally{await rm(dir,{recursive:true,force:true})}
 }finally{await close()}
})

test('100·500·1,000행을 20행씩 저장하고 재요청은 재사용한다',async()=>{
 const {harness,token,url,close}=await startAdminHarness(),auth={'Cf-Access-Jwt-Assertion':token()},headers={...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/json'},root='/api/admin/measurements'
 const get=async path=>(await harness.fetch(root+path,{headers:auth})).json()
 const post=async(path,body)=>{const r=await harness.fetch(root+path,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(r.status,201,await r.clone().text());return r.json()}
 try{
  const units=(await get('/org-units')).items,lookup=(await get('/lookups')).items,model=await post('/models',{name:'가상 대량 모델',manufacturer:'시험',model:'BULK',sourceEquipmentId:'',specs:[],usage:'',maintenance:'',precautions:'',videos:[]})
  const field={stationId:units.find(x=>x.unit_type==='station').id,departmentId:units.find(x=>x.unit_type==='department').id,classificationId:lookup.find(x=>x.kind==='classification').id,statusId:lookup.find(x=>x.kind==='status').id,typeId:lookup.find(x=>x.kind==='type').id,modelId:model.id,managementNumber:'',manufacturedOn:'',issuedOn:'',calibrationMonths:12,lastCalibrationOn:'',nextCalibrationOn:''}
  let started=performance.now()
  for(let index=0;index<1000;index+=20){const rows=Array.from({length:20},(_,offset)=>({key:`bulk-${index+offset}`,action:'create',fields:{...field,serialNumber:`00${index+offset}-B`}}));const result=await post('/devices/import',{rows});assert.equal(result.success,20)
   if([100,500,1000].includes(index+20)){console.log(`${index+20}행 서버 저장 ${Math.round(performance.now()-started)}ms`);started=performance.now()}
  }
  assert.equal((await get('/devices?station='+field.stationId)).total,1000)
  const retry=await post('/devices/import',{rows:[{key:'bulk-0',action:'create',fields:{...field,serialNumber:'000-B'}}]});assert.equal(retry.results[0].reused,true)
 }finally{await close()}
})
