/* global URLSearchParams, URL, document, window */
import process from 'node:process'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {randomUUID} from 'node:crypto'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import puppeteer from 'puppeteer-core'
import {restoreBackup} from './restore-backup.mjs'
import {startAdminHarness} from './fixtures/admin-harness.mjs'
import {pdf} from './fixtures/public-equipment.mjs'

const model={name:'가상 검교정 모델',manufacturer:'시험 제조사',model:'CAL-TEST',sourceEquipmentId:'',specs:[],usage:'',maintenance:'',precautions:'',videos:[]}
test('검교정, 공유 성적서, 사업 복제와 관리자 접근',async()=>{
 const {harness,env,token,url,close}=await startAdminHarness()
 const auth={'Cf-Access-Jwt-Assertion':token()}
 const headers={...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/json'}
 const call=async(path,status,init={})=>{const r=await harness.fetch(path,{headers:auth,...init});assert.equal(r.status,status,`${path}: ${await r.clone().text()} ${JSON.stringify(harness.getLogs().slice(-2))}`);return r}
 const get=async path=>(await call(path,200)).json()
 const write=async(path,status,body,method='POST')=>(await call(path,status,{method,headers,body:JSON.stringify(body)})).json()
 const root='/api/admin/measurements'
 try{
  const station=(await get(root+'/org-units')).items.find(x=>x.unit_type==='station')
  const dept=(await get(root+'/org-units')).items.find(x=>x.unit_type==='department')
  const options=(await get(root+'/lookups')).items
  const kind=k=>options.find(x=>x.kind===k).id
  const {id:modelId}=await write(root+'/models',201,model)
  await write(root+'/models/'+modelId+'/publish',200,{version:0})
  const device={modelId,stationId:station.id,departmentId:dept.id,classificationId:kind('classification'),statusId:kind('status'),typeId:kind('type'),serialNumber:'0001-CAL',managementNumber:'',manufacturedOn:'',issuedOn:'',calibrationMonths:12,lastCalibrationOn:'2024-04-01',nextCalibrationOn:'2026-12-01'}
  const first=(await write(root+'/devices',201,device)).id
  const second=(await write(root+'/devices',201,{...device,serialNumber:'0002-CAL'})).id
  await call(root+'/projects',401,{headers:{}})
  await call(root+'/projects',403,{method:'POST',headers:auth,body:'{}'})
  await call('/api/measurements/calibrations',404)
  const project=(await write(root+'/projects',201,{stationId:station.id,year:2026,period:'second',name:'가상 하반기 사업',startsOn:'2026-11-01',endsOn:'2026-12-31',agency:'가상 기관',budgetKrw:100000,state:'active'})).id
  const publicRoot='/api/measurements/calibration'
  assert.equal((await get(publicRoot+'/devices')).items.length,0)
  assert.equal((await get(publicRoot+'/projects')).items.length,0)
  await call(publicRoot+'/devices/'+first,404)
  await call(publicRoot+'/projects/'+project,404)
  const targetBody={version:0,deviceIds:[first,second],confirmedDepartments:{[first]:dept.id,[second]:dept.id}}
  await write(root+'/projects/'+project+'/targets',200,targetBody,'PUT')
  await call(root+'/certificates?'+new URLSearchParams({station:station.id,name:'broken.pdf'}),422,{method:'POST',headers:{...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/pdf'},body:new Uint8Array([1,2,3])})
  const certificate=await (await call(root+'/certificates?'+new URLSearchParams({station:station.id,number:'TEST-1',agency:'가상 기관',issued:'2026-12-01',name:'test.pdf'}),201,{method:'POST',headers:{...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/pdf'},body:pdf})).json()
  assert.ok(certificate.id,JSON.stringify(certificate))
  const reused=await (await call(root+'/certificates?'+new URLSearchParams({station:station.id,number:'TEST-2',agency:'가상 기관',issued:'2026-12-01',name:'test.pdf',replaces:certificate.id}),201,{method:'POST',headers:{...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/pdf'},body:pdf})).json()
  assert.equal(reused.reused,true)
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM assets').first()).n,1)
  await call(root+'/certificates/'+certificate.id+'/file',200)
  await call(root+'/certificates/'+certificate.id+'/file',401,{headers:{}})
  const requestId=randomUUID()
  const item={kind:'calibration',performedOn:'2026-12-01',agency:'가상 기관',result:'적합',certificateNumber:'TEST-1',costKrw:50000,notes:'가상 검증',nextDueOn:'2027-12-01',projectId:project,certificateIds:[certificate.id]}
  const saved=await write(root+'/calibrations',201,{requestId,items:[{...item,deviceId:first},{...item,deviceId:second,costKrw:60000}]})
  assert.equal(saved.success,2)
  const retry=await write(root+'/calibrations',201,{requestId,items:[{...item,deviceId:first},{...item,deviceId:second,costKrw:60000}]})
  assert.equal(retry.results[0].reused,true)
  const changedRetry=await write(root+'/calibrations',207,{requestId,items:[{...item,deviceId:first,result:'불합격'}]})
  assert.equal(changedRetry.failed,1)
  assert.equal((await get(root+'/calibrations?project='+project)).items.length,2)
  assert.equal((await get(root+'/devices/'+first)).lastCalibrationOn,'2026-12-01')
  const original=saved.results[0].id
  const corrected=await write(root+'/calibrations',201,{requestId:randomUUID(),items:[{...item,deviceId:first,performedOn:'2026-12-02',supersedesEventId:original}]})
  assert.equal(corrected.success,1)
  assert.equal((await get(root+'/devices/'+first)).lastCalibrationOn,'2026-12-02')
  assert.equal((await get(root+'/calibrations?device='+first)).items.length,2)
  assert.equal((await get(root+'/calibrations?device='+first)).items[0].departmentNameAtEvent,dept.name)
  const duplicate=await write(root+'/calibrations',207,{requestId:randomUUID(),items:[{...item,deviceId:second}]})
  assert.equal(duplicate.failed,1)
  const repeat=await write(root+'/calibrations',201,{requestId:randomUUID(),items:[{...item,deviceId:second,repeatConfirmed:true,notes:'같은 날 재교정 확인'}]})
  assert.equal(repeat.success,1)
  await write(root+'/devices/'+first+'/calibration-public',200,{publicVisible:true,version:0},'PUT')
  await write(root+'/projects/'+project+'/public',200,{publicVisible:true,version:1},'PUT')
  const visibleDevices=(await get(publicRoot+'/devices')).items
  assert.equal(visibleDevices.length,1)
  assert.equal(visibleDevices[0].id,first)
  for(const forbidden of ['serialNumber','managementNumber','costKrw','notes','certificateNumber','editorId'])assert.ok(!JSON.stringify(await get(publicRoot+'/devices/'+first)).includes(forbidden))
  await call(publicRoot+'/devices/'+second,404)
  const visibleProject=await get(publicRoot+'/projects/'+project)
  assert.equal(visibleProject.targets.length,1)
  assert.equal(visibleProject.targets[0].id,first)
  assert.equal((await get(publicRoot+'/projects')).items[0].targetCount,1)
  const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-proxy-server']})
  try{const page=await browser.newPage();for(const width of [390,1440])for(const dark of [false,true]){
   await page.setViewport({width,height:850});await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:dark?'dark':'light'}]);await page.goto(new URL('/measurements/calibration/devices',url).href);await page.waitForSelector('.calibration-list');const screen=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:window.innerWidth,text:document.querySelector('.calibration-list')?.textContent??''}));assert.ok(screen.width<=width,JSON.stringify(screen));assert.ok(screen.text.includes('가상 검교정 모델'))
   await page.goto(new URL('/measurements/calibration/projects',url).href);await page.waitForSelector('.calibration-list');assert.ok((await page.$eval('.calibration-list',el=>el.textContent)).includes('가상 하반기 사업'))
  }
   await page.setCookie({name:'rescue-local-access',value:token(),url:url.origin})
   await page.goto(new URL('/admin/measurements/devices/'+first,url).href)
   await page.waitForSelector('.device-form-grid')
   await page.locator('::-p-aria(장비별 검·교정 이력 보기)').click()
   const popup=await page.waitForSelector('[role="dialog"][aria-label="장비별 검·교정 이력"]')
   await page.waitForFunction(()=>document.querySelector('[role="dialog"][aria-label="장비별 검·교정 이력"]')?.textContent?.includes('2026-12-02'))
   assert.ok((await popup.evaluate(el=>el.textContent)).includes('정정 전'))
   assert.ok(await page.$('[role="dialog"] a[href*="/certificates/"]'))
   await page.locator('::-p-aria(이력 정정)').click()
   assert.ok((await popup.evaluate(el=>el.textContent)).includes('검·교정 이력 정정'))
   await page.keyboard.press('Escape')
   await page.waitForSelector('[role="dialog"][aria-label="장비별 검·교정 이력"]',{hidden:true})
  }finally{await browser.close()}
  await write(root+'/devices/'+first+'/calibration-public',200,{publicVisible:false,version:1},'PUT')
  await call(publicRoot+'/devices/'+first,404)
  const next=(await write(root+'/projects',201,{stationId:station.id,year:2027,period:'first',name:'가상 후속 사업',copyFromId:project})).id
  const candidates=(await get(root+'/projects/'+next+'/candidate-targets?from='+project)).items
  assert.equal(candidates.length,2)
  assert.equal((await get(root+'/projects/'+next+'/targets')).items.length,0)
  assert.equal((await get(root+'/calibrations?project='+next)).items.length,0)
  await write(root+'/projects/'+next+'/targets',200,targetBody,'PUT')
  assert.equal((await get(root+'/projects/'+next)).targetCount,2)
  const file=await (await call(root+'/projects/'+project+'/files?'+new URLSearchParams({kind:'official',name:'letter.pdf'}),201,{method:'POST',headers:{...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/pdf'},body:pdf})).json()
  assert.equal(file.reused,true)
  await call(root+'/projects/'+project+'/files/'+file.id,200)
  assert.equal((await get(root+'/projects/'+next+'/files')).items.length,0)
  const third=(await write(root+'/devices',201,{...device,serialNumber:'0003-CAL'})).id
  const partialId=randomUUID()
  const partial=await write(root+'/calibrations',207,{requestId:partialId,items:[{...item,deviceId:first},{...item,deviceId:third}]})
  assert.equal(partial.success,1);assert.equal(partial.failed,1)
  await write(root+'/projects/'+project+'/targets',200,{version:2,deviceIds:[first,second,third],confirmedDepartments:{[first]:dept.id,[second]:dept.id,[third]:dept.id}},'PUT')
  const resumed=await write(root+'/calibrations',201,{requestId:partialId,items:[{...item,deviceId:first},{...item,deviceId:third}]})
  assert.equal(resumed.results[0].reused,true);assert.equal(resumed.success,2)
  await write(root+'/org-units/'+dept.id,200,{name:'가상 변경 부서',active:true,version:0,sortOrder:0},'PUT')
  assert.equal((await get(root+'/calibrations?device='+first)).items[0].departmentNameAtEvent,dept.name)
  assert.equal((await get(root+'/projects/'+next+'/candidate-targets?from='+project)).items[0].oldDepartmentName,dept.name)
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM measurement_internal_asset_references').first()).n>=3,true)
  const assetId=(await env.DB.prepare('SELECT asset_id FROM measurement_certificates WHERE id=?').bind(certificate.id).first()).asset_id
  const removal=await get('/api/admin/file-cleanup');assert.ok(!removal.items?.some(x=>x.id===assetId))
  await write('/api/admin/file-cleanup/'+assetId,409,{confirmation:'백업 후 삭제'})
  const archiveId=(await write('/api/admin/backup',201,{})).id
  const archive=await (await call('/api/admin/backup/'+archiveId,200)).text()
  const temp=await mkdtemp(join(tmpdir(),'calibration-backup-'))
  try{const filePath=join(temp,'archive.json');await writeFile(filePath,archive);const summary=await restoreBackup(filePath,true);assert.equal(summary.files,1);assert.equal(summary.tables.measurement_calibration_events,6)
   const legacy=JSON.parse(archive);legacy.schema=12;delete legacy.tables.equipment_revision_departments;for(const row of legacy.tables.equipment_revisions)delete row.departments_public;for(const row of legacy.tables.measurement_devices)delete row.calibration_public;for(const row of legacy.tables.measurement_projects)delete row.public_visible;const oldPath=join(temp,'schema-12.json');await writeFile(oldPath,JSON.stringify(legacy));assert.equal((await restoreBackup(oldPath,true)).verified,true)
  }finally{await rm(temp,{recursive:true,force:true})}
  assert.equal((await env.DB.prepare('PRAGMA foreign_key_check').all()).results.length,0)
 }finally{await close()}
})
