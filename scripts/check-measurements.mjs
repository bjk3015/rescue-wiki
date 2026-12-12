/* global window */
import { URL, URLSearchParams } from 'node:url'
import { TextEncoder } from 'node:util'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import puppeteer from 'puppeteer-core'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { encode } from 'fast-png'
import { PDFDocument } from 'pdf-lib'
import { seedPublicEquipment } from './fixtures/public-equipment.mjs'

const fields={name:'합성 측정모델',manufacturer:'시험 제조사',model:'TEST-1',sourceEquipmentId:'',specs:[{label:'범위',value:'시험값'}],usage:'사용 설명',maintenance:'점검 설명',precautions:'주의',videos:[]}
test('측정모델 임시저장, 게시, 공개 차단, 연계, 이력',async()=>{
 const {harness,env,token,url,close}=await startAdminHarness()
 const auth={'Cf-Access-Jwt-Assertion':token()}
 const mutation={...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/json'}
 const call=async(path,status,options={})=>{const r=await harness.fetch(path,{headers:auth,...options});assert.equal(r.status,status,`${path}: ${await r.clone().text()} ${JSON.stringify(harness.getLogs().slice(-2))}`);return r}
 const write=(path,status,body,method='POST')=>call(path,status,{method,headers:mutation,body:JSON.stringify(body)})
 try{
  await seedPublicEquipment(env)
  await call('/api/admin/measurements/models',401,{headers:{}})
  await call('/api/admin/measurements/models',403,{method:'POST',headers:auth,body:JSON.stringify(fields)})
  const created=await (await write('/api/admin/measurements/models',201,fields)).json()
  const id=created.id,base='/api/admin/measurements/models/'+id,publicPath='/api/measurements/models/'+id
  await call(publicPath,404)
  await call(base+'/preview',401,{headers:{}})
  assert.equal((await (await call(base+'/preview',200)).json()).name,fields.name)
  const image=new Uint8Array(encode({width:2,height:2,data:new Uint8Array(16).fill(255)}))
  const upload=async(kind,name,mime,bytes,extra={})=>{
   const params=new URLSearchParams({version:kind==='cover'?'0':'1',kind,name,...extra})
   return (await call(base+'/files?'+params,201,{method:'POST',headers:{...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':mime},body:bytes})).json()
  }
  await call(base+'/files?'+new URLSearchParams({version:'0',kind:'uploaded_pdf',name:'broken.pdf',section:'related',title:'손상'}),422,{method:'POST',headers:{...auth,Origin:url.origin,'X-Rescue-CSRF':'1','Content-Type':'application/pdf'},body:new TextEncoder().encode('%PDF-1.7\n%%EOF')})
  const cover=await upload('cover','test.png','image/png',image)
  await call('/api/measurements/files/'+cover.id,404)
  const inline=await upload('inline_image','body.png','image/png',image,{section:'usage',title:'본문 시험 사진'})
  await call('/api/measurements/files/'+inline.id,404)
  const pdf=await PDFDocument.create();pdf.addPage()
  const document=await upload('uploaded_pdf','test.pdf','application/pdf',await pdf.save(),{section:'related',title:'설명서'})
  await call('/api/measurements/files/'+document.id,404)
  await call(base+'/files/'+cover.id,200)
  await write(base+'/publish',200,{version:1})
  const detail=await (await call(publicPath,200)).json()
  assert.equal(detail.name,fields.name)
  await call('/api/measurements/files/'+cover.id,200)
  await call('/api/measurements/files/'+inline.id,200)
  await call('/api/measurements/files/'+document.id,200)
  assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM asset_references WHERE asset_id=?').bind(document.id).first()).n,1)
  assert.equal(detail.specs[0].label,'범위')
  const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-proxy-server']})
  try{
   const page=await browser.newPage()
   await page.setCookie({name:'rescue-local-access',value:token(),url:url.origin})
   for(const width of [390,1440])for(const dark of [false,true]){
    await page.setViewport({width,height:850})
    await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:dark?'dark':'light'}])
    await page.goto(new URL('/measurements/models/'+id,url).href)
    await page.waitForSelector('.equipment-article')
    const layout=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:window.innerWidth,title:document.querySelector('.equipment-article h1')?.textContent}))
    assert.ok(layout.width<=width,JSON.stringify(layout));assert.equal(layout.title,fields.name)
    await page.goto(new URL('/admin/measurements/'+id+'/preview',url).href)
    await page.waitForSelector('.measurement-article')
    const preview=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:window.innerWidth,title:document.querySelector('.measurement-article h1')?.textContent}))
    assert.ok(preview.width<=width,JSON.stringify(preview));assert.equal(preview.title,fields.name)
    if(process.env.STEP63B_SCREENSHOTS){await mkdir(process.env.STEP63B_SCREENSHOTS,{recursive:true});await page.screenshot({path:join(process.env.STEP63B_SCREENSHOTS,`measurement-detail-${width}-${dark?'dark':'light'}.png`),fullPage:true})}
   }
  }finally{await browser.close()}
  await write(base,200,{...fields,name:'수정모델',version:1},'PUT')
  assert.equal((await (await call(publicPath,200)).json()).name,fields.name)
  assert.equal((await (await call(base+'/preview',200)).json()).name,'수정모델')
  await write(base+'/publish',200,{version:0})
  assert.equal((await (await call(publicPath,200)).json()).name,'수정모델')
  await call('/api/measurements/files/'+cover.id,200)
  await write(base+'/unpublish',200,{version:0})
  await call(publicPath,404)
  await call('/api/measurements/files/'+cover.id,404)
  await write(base+'/trash',200,{version:0})
  await call(publicPath,404)
  await write(base+'/restore',200,{version:0})
  await write(base+'/publish',200,{version:0})
  await call(publicPath,200)
  const sourceId=(await env.DB.prepare('SELECT equipment_id FROM public_equipment LIMIT 1').first()).equipment_id
  const linked=await (await write('/api/admin/measurements/models',201,{...fields,name:'연계 모델',sourceEquipmentId:sourceId})).json()
  await write('/api/admin/measurements/models',409,{...fields,name:'중복 연계',sourceEquipmentId:sourceId})
  await write('/api/admin/measurements/models/'+linked.id+'/publish',200,{version:0})
  await call('/api/measurements/models/'+linked.id,200)
  await env.DB.prepare('DELETE FROM equipment_publications WHERE equipment_id=?').bind(sourceId).run()
  await call('/api/measurements/models/'+linked.id,404)
  assert.equal((await env.DB.prepare('PRAGMA foreign_key_check').all()).results.length,0)
 } finally {await close()}
})
