import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAdminHarness } from './fixtures/admin-harness.mjs'

const model={name:'가상 측정모델',manufacturer:'시험 제조사',model:'TEST-C',sourceEquipmentId:'',specs:[],usage:'',maintenance:'',precautions:'',videos:[]}
test('실물장비, 선택항목, 부서 이동과 변경이력은 관리자에만 보인다',async()=>{
 const {harness,env,token,url,close}=await startAdminHarness()
 const auth={'Cf-Access-Jwt-Assertion':token()}
 const headers={...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/json'}
 const call=async(path,status,options={})=>{const response=await harness.fetch(path,{headers:auth,...options});assert.equal(response.status,status,`${path}: ${await response.clone().text()} ${JSON.stringify(harness.getLogs().slice(-2))}`);return response}
 const get=async path=>(await call(path,200)).json()
 const write=async(path,status,body,method='POST')=>(await call(path,status,{method,headers,body:JSON.stringify(body)})).json()
 const base='/api/admin/measurements'
 try{
  const units=(await get(base+'/org-units')).items
  assert.equal(units.filter(v=>v.unit_type==='station').length,1)
  assert.equal(units.filter(v=>v.unit_type==='department').length,7)
  const choices=(await get(base+'/lookups')).items
  assert.equal(choices.filter(v=>v.kind==='classification').length,10)
  const station=units.find(v=>v.unit_type==='station')
  const oldDepartment=units.find(v=>v.name==='구조대')
  const nextDepartment=units.find(v=>v.name==='현장대응단')
  const classification=choices.find(v=>v.kind==='classification')
  const status=choices.find(v=>v.kind==='status')
  const type=choices.find(v=>v.kind==='type')
  await call(base+'/devices',401,{headers:{}})
  await call(base+'/devices',403,{method:'POST',headers:auth,body:JSON.stringify({})})
  await call('/api/measurements/devices',404)
  const registered=await write(base+'/models',201,model)
  const fields={modelId:registered.id,stationId:station.id,departmentId:oldDepartment.id,classificationId:classification.id,statusId:status.id,typeId:type.id,
   managementNumber:'M-001',serialNumber:'0012-A',manufacturedOn:'2020-02-29',issuedOn:'2021-03-01',calibrationMonths:12,lastCalibrationOn:'2025-12-01',nextCalibrationOn:'2026-12-01'}
  await write(base+'/devices',400,{...fields,issuedOn:'2021-02-29'})
  await write(base+'/devices',400,{...fields,classificationId:status.id})
  const first=await write(base+'/devices',201,fields)
  const second=await write(base+'/devices',201,{...fields,managementNumber:'M-002'})
  await write(base+'/devices',409,{...fields,managementNumber:'M-001'})
  const list=await get(base+'/devices?department='+oldDepartment.id+'&months=12&sort=next_asc')
  assert.equal(list.total,2)
  assert.deepEqual(list.items.map(v=>v.serialNumber),['0012-A','0012-A'])
  assert.equal((await get(base+'/devices?q=TEST-C')).total,2)
  const detail=await get(base+'/devices/'+first.id)
  assert.equal(detail.managementNumber,'M-001')
  await write(base+'/devices/'+first.id,200,{...fields,departmentId:nextDepartment.id,version:0,scheduleVersion:0,eventType:'transfer',changeOn:'2026-12-12',details:'가상 부서 이동'},'PUT')
  await write(base+'/devices/'+first.id,409,{...fields,version:0,scheduleVersion:0},'PUT')
  const moved=await get(base+'/devices/'+first.id)
  assert.equal(moved.departmentName,'현장대응단')
  assert.equal(moved.serialNumber,'0012-A')
  assert.equal((await get(base+'/devices?department='+oldDepartment.id)).total,1)
  assert.equal((await get(base+'/devices?department='+nextDepartment.id)).total,1)
  await write(base+'/devices/'+first.id,200,{...fields,departmentId:nextDepartment.id,nextCalibrationOn:'2027-01-05',version:1,scheduleVersion:1,eventType:'repair',changeOn:'2026-12-13',details:'가상 수리'},'PUT')
  await write(base+'/devices/'+first.id,200,{...fields,departmentId:nextDepartment.id,nextCalibrationOn:'2027-01-05',version:2,scheduleVersion:2,eventType:'return',changeOn:'2026-12-14',details:'가상 복귀'},'PUT')
  await write(base+'/devices/'+first.id,200,{...fields,departmentId:nextDepartment.id,nextCalibrationOn:'2027-01-05',version:3,scheduleVersion:3,eventType:'retire',changeOn:'2026-12-15',details:'가상 불용'},'PUT')
  const retired=await get(base+'/devices/'+first.id)
  assert.ok(retired.retiredAt)
  const events=(await get(base+'/devices/'+first.id+'/events')).items
  assert.ok(events.some(e=>e.event_type==='transfer'&&e.details==='가상 부서 이동'))
  assert.ok(events.some(e=>e.event_type==='repair'))
  assert.ok(events.some(e=>e.event_type==='return'))
  assert.ok(events.some(e=>e.event_type==='retire'))
  assert.ok(events.some(e=>e.event_type==='schedule_change'))
  assert.equal((await get(base+'/devices/'+second.id)).serialNumber,'0012-A')
  await write(base+'/lookups/'+status.id,200,{label:'사용',active:false,version:0},'PUT')
  assert.equal((await get(base+'/devices/'+first.id)).status,'사용')
  await write(base+'/devices',400,{...fields,managementNumber:'M-003'})
  const newStatus=await write(base+'/lookups',201,{kind:'status',label:'시험 상태'})
  const unit=await write(base+'/org-units',201,{unitType:'department',parentId:station.id,name:'가상 시험 부서'})
  assert.ok(newStatus.id&&unit.id)
  assert.equal((await env.DB.prepare('PRAGMA foreign_key_check').all()).results.length,0)
 }finally{await close()}
})
