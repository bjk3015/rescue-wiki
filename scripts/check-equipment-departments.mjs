/* global document, localStorage, window, fetch, URL, getComputedStyle */
import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import {mkdir} from 'node:fs/promises'
import puppeteer from 'puppeteer-core'
import {startAdminHarness} from './fixtures/admin-harness.mjs'
import {seedPublicEquipment} from './fixtures/public-equipment.mjs'

test('보유 부서의 수정본·게시본 분리, 비공개 차단, 부서 선택 유지와 화면 폭',async()=>{
 const {url,env,token,close}=await startAdminHarness()
 const auth=token(),origin=new URL(url).origin
 const call=async(path,status=200,body)=>{
  const response=await fetch(new URL(path,url),{method:body?'POST':'GET',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':auth,'X-Rescue-CSRF':'1',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined})
  assert.equal(response.status,status,path+' '+(status===response.status?'':await response.clone().text()))
  return response.json()
 }
 const put=async(path,body,status=200)=>{
  const response=await fetch(new URL(path,url),{method:'PUT',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':auth,'X-Rescue-CSRF':'1','Content-Type':'application/json'},body:JSON.stringify(body)})
  assert.equal(response.status,status,path+' '+(status===response.status?'':await response.clone().text()))
  return response.json()
 }
 const publicGet=async(path,status=200)=>{const response=await fetch(new URL(path,url));assert.equal(response.status,status,path);return response.json()}
 const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-proxy-server']})
 try{
  const evidence=process.env.STEP71_SCREENSHOTS
  if(evidence)await mkdir(evidence,{recursive:true})
  await seedPublicEquipment(env)
  const publicUnits=(await publicGet('/api/equipment-departments')).items
  assert.equal(publicUnits.length,6)
  const departments=await call('/api/admin/equipment-departments')
  const rescue=departments.find(d=>d.name==='구조대'),center=departments.find(d=>d.name.includes('안전센터'))
  assert.ok(rescue&&center)
  assert.equal(departments.some(d=>d.name==='현장대응단'),false)
  const id='secondary',detail=await call('/api/admin/equipment/'+id)
  const basic={name:detail.name,manufacturer:detail.manufacturer,model:detail.model,note:detail.note,
   aliases:detail.aliases,categoryId:detail.categoryId,serviceLife:detail.serviceLife,
   revisionId:detail.revisionId,editVersion:detail.editVersion,departmentIds:[rescue.id,center.id],departmentsPublic:true}
  await put('/api/admin/equipment/'+id,{...basic,departmentIds:['unknown']},400)
  const saved=await put('/api/admin/equipment/'+id,basic)
  assert.notEqual(saved.revisionId,detail.revisionId)
  assert.equal((await publicGet('/api/equipment-departments')).items.length,6)
  assert.equal((await publicGet('/api/equipment?department='+rescue.id)).equipment.length,0)
  await call('/api/admin/equipment/'+id+'/publish',200,{...saved,publicationId:detail.publicationId})
  const options=(await publicGet('/api/equipment-departments')).items
  assert.ok(options.some(d=>d.id===rescue.id)&&options.some(d=>d.id===center.id))
  assert.deepEqual((await publicGet('/api/equipment?department='+rescue.id)).equipment.map(x=>x.slug),['fixture-secondary'])
  assert.deepEqual((await publicGet('/api/equipment?q=%EA%B2%80%EC%A6%9D%EC%9A%A9&department='+center.id)).equipment.map(x=>x.slug),['fixture-secondary'])
  assert.deepEqual((await publicGet('/api/categories/01?department='+rescue.id)).equipment.map(x=>x.slug),['fixture-secondary'])
  assert.equal((await publicGet('/api/equipment')).equipment.length,2)
  assert.deepEqual((await publicGet('/api/equipment/fixture-secondary')).departments.map(d=>d.id).sort(),[rescue.id,center.id].sort())
  const latest=await call('/api/admin/equipment/'+id)
  const hidden=await put('/api/admin/equipment/'+id,{...basic,revisionId:latest.revisionId,editVersion:latest.editVersion,departmentsPublic:false})
  assert.equal((await publicGet('/api/equipment?department='+rescue.id)).equipment.length,1)
  await call('/api/admin/equipment/'+id+'/publish',200,{...hidden,publicationId:latest.publicationId})
  assert.equal((await publicGet('/api/equipment-departments')).items.length,6)
  assert.equal((await publicGet('/api/equipment?department='+rescue.id)).equipment.length,0)
  assert.deepEqual((await publicGet('/api/equipment/fixture-secondary')).departments,[])
  assert.equal((await publicGet('/api/equipment')).equipment.length,2)
  const page=await browser.newPage()
  await page.setCookie({name:'rescue-local-access',value:auth,url:origin})
  for(const width of [390,1440])for(const dark of [false,true]){
   await page.setViewport({width,height:850})
   await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:dark?'dark':'light'}])
   for(const path of ['/','/categories/01','/search?q=fixture']){
    await page.goto(new URL(path,url).href)
    await page.waitForSelector('.equipment-department-select select')
    await page.waitForFunction(()=>document.querySelector('.equipment-department-select select')?.options.length===7)
    const shape=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:window.innerWidth,options:document.querySelector('.equipment-department-select select').options.length}))
    assert.ok(shape.scroll<=width,JSON.stringify({path,width,dark,shape}))
    assert.equal(shape.options,7)
    if(evidence&&path==='/')await page.screenshot({path:`${evidence}/step71-${width}-${dark?'dark':'light'}.png`,fullPage:true})
   }
  }
  // A fresh public approval should expose a choice and retain it after navigation.
  const after=await call('/api/admin/equipment/'+id)
  const visible=await put('/api/admin/equipment/'+id,{...basic,revisionId:after.revisionId,editVersion:after.editVersion,departmentsPublic:true})
  await call('/api/admin/equipment/'+id+'/publish',200,{...visible,publicationId:after.publicationId})
  await page.goto(new URL('/',url).href)
  await page.waitForFunction(()=>document.querySelector('.equipment-department-select select')?.options.length===7)
  await page.select('.equipment-department-select select',rescue.id)
  assert.equal(await page.evaluate(()=>localStorage.getItem('rescue-equipment-department')),rescue.id)
  await page.goto(new URL('/categories/01',url).href)
  await page.waitForFunction(id=>document.querySelector('.equipment-department-select select')?.value===id,{timeout:5000},rescue.id)
  assert.equal(await page.evaluate(()=>localStorage.getItem('rescue-equipment-department')),rescue.id)
  assert.equal(await page.$eval('.equipment-results',element=>element.querySelectorAll('.equipment-link').length),1)
  for(const width of [390,1440])for(const dark of [false,true]){
   await page.setViewport({width,height:850})
   await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:dark?'dark':'light'}])
   await page.goto(new URL('/admin/equipment/'+id,url).href)
   await page.waitForSelector('.equipment-department-options input')
   await page.waitForFunction(()=>document.querySelectorAll('.equipment-department-options input:checked').length===2)
   assert.equal(await page.$eval('.equipment-department-public input',element=>element.checked),true)
   const checkLayout=await page.$eval('.equipment-department-options label',element=>({display:getComputedStyle(element).display,height:element.getBoundingClientRect().height,inputWidth:element.querySelector('input').getBoundingClientRect().width}))
   assert.equal(checkLayout.display,'flex');assert.ok(checkLayout.height<80&&checkLayout.inputWidth<40,JSON.stringify(checkLayout))
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
   if(evidence)await page.screenshot({path:`${evidence}/admin-${width}-${dark?'dark':'light'}.png`,fullPage:true})
  }
  const created=await call('/api/admin/equipment',201,{...basic,name:'가상 신규 장비',revisionId:undefined,editVersion:undefined})
  const newDetail=await call('/api/admin/equipment/'+created.id)
  assert.deepEqual(newDetail.departmentIds.sort(),[rescue.id,center.id].sort())
  assert.equal(newDetail.departmentsPublic,true)
  assert.equal((await publicGet('/api/equipment')).equipment.length,2)
  const restored=await call('/api/admin/equipment/'+id+'/history/'+saved.revisionId,201,{})
  assert.equal((await publicGet('/api/equipment/fixture-secondary')).slug,'fixture-secondary')
  const restoredDetail=await call('/api/admin/equipment/'+id)
  assert.deepEqual(restoredDetail.departmentIds.sort(),[rescue.id,center.id].sort())
  await call('/api/admin/equipment/'+id+'/publish',200,{revisionId:restored.id,editVersion:restoredDetail.editVersion,publicationId:visible.revisionId})
  assert.equal((await publicGet('/api/equipment?department='+rescue.id)).equipment.length,1)
 }finally{await browser.close();await close()}
})
