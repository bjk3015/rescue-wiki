/* global document, window, fetch, URL, URLSearchParams, getComputedStyle, Response, DOMException */
import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { encode } from 'fast-png'
import { pdf, photo, seedPublicEquipment } from './fixtures/public-equipment.mjs'
import { readAnalytics } from '../worker/usage-analytics.ts'
import { makeWorkbook } from '../src/admin/measurement-excel.ts'

test('인사이트, 익명 건의, 저장소 집계 및 화면 폭을 검증한다', async () => {
  const { url, env, token, close } = await startAdminHarness({operations:true})
  const origin = new URL(url).origin
  const auth = token()
  const browser = await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-proxy-server']})
  const evidence = process.env.STEP41_SCREENSHOTS
  if (evidence) await mkdir(evidence,{recursive:true})
  const call = async (path,status,{admin=false,method='GET',body,bytes}={}) => {
    const response = await fetch(new URL(path,url),{method,headers:{
      Origin:origin,...(admin ? {'Cf-Access-Jwt-Assertion':auth,'X-Rescue-CSRF':'1'} : {}),
      ...(body ? {'Content-Type':'application/json'} : bytes ? {'Content-Type':'image/png'} : {}),
    },body:body ? JSON.stringify(body) : bytes})
    assert.equal(response.status,status,response.ok ? path : path + ' ' + await response.clone().text())
    return response
  }
  try {
    const api = '/api/admin/insights'
    const publicApi = '/api/insights'
    const draft = {title:'게시판 화면 검증용 게시글',categoryId:'technique',document:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'검색 검증 예제입니다.'}]}]}}
    await call('/api/admin/usage',401)
    await call('/api/admin/usage',401,{method:'POST'})
    const withoutCsrf = await fetch(new URL('/api/admin/usage',url),{method:'POST',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':auth}})
    assert.equal(withoutCsrf.status,403)
    await call(api,401)
    const usage = await (await call('/api/admin/usage',200,{admin:true})).json()
    assert.equal(usage.r2.bytes,0)
    assert.equal(usage.analytics,null)
    assert.equal(usage.analyticsDiagnostics[0].status,'not_configured')
    const refreshed = await (await call('/api/admin/usage',200,{admin:true,method:'POST'})).json()
    assert.equal(refreshed.lastAnalyticsSuccessAt,null)
    const {id} = await (await call(api,201,{admin:true,method:'POST',body:draft})).json()
    await call(publicApi + '/' + id,404)
    const {id:asset} = await (await call(api + '/' + id + '/files',201,{admin:true,method:'POST',bytes:photo})).json()
    assert.equal(await env.DB.prepare('SELECT access_state FROM assets WHERE id=?').bind(asset).first('access_state'), 'approved')
    const repeated = await (await call(api + '/' + id + '/files',200,{admin:true,method:'POST',bytes:photo})).json()
    assert.deepEqual(repeated, {id:asset,reused:true})
    await call(publicApi + '/' + id + '/files/' + asset,404)
    await call(api + '/' + id,400,{admin:true,method:'PUT',body:{...draft,state:'published',version:1,
      document:{type:'doc',content:[{type:'script'}]}}})
    const documentWithPhoto = {...draft.document,content:[...draft.document.content,{type:'image',attrs:{assetId:asset,alt:'검증 이미지'}}]}
    const save = (state,version,status=200) => call(api + '/' + id,status,{admin:true,method:'PUT',
      body:{...draft,document:documentWithPhoto,state,version,pinned:true}})
    await save('published',1)
    await save('private',1,409)
    await call(publicApi + '/' + id + '/files/' + asset,200)
    await call(publicApi + '/' + id,200)
    const listing = await (await call(publicApi + '?' + new URLSearchParams({q:'검색 검증',category:'technique'}),200)).json()
    assert.deepEqual(listing.items.map(row=>row.id),[id])
    assert.equal(listing.items[0].pinned,1)
    const suggestion = {title:'검증용 건의',message:'격리 환경의 건의 접수 검증 내용입니다.',categoryId:'technique',token:'invalid'}
    await call(publicApi + '/suggestions',422,{method:'POST',body:suggestion})
    await call(publicApi + '/suggestions',201,{method:'POST',body:{...suggestion,token:'isolated-challenge'}})
    await call(publicApi + '/suggestions',404)
    const [row] = await (await call(api + '/suggestions',200,{admin:true})).json()
    await call(api + '/suggestions/' + row.id,200,{admin:true,method:'PUT',body:{state:'review'}})
    assert.equal(await env.DB.prepare('SELECT state FROM insight_suggestions WHERE id=?').bind(row.id).first('state'),'review')
    const current = await (await call('/api/admin/usage',200,{admin:true})).json()
    assert.equal(current.r2.count,1)
    assert.equal(current.r2.bytes,photo.length)
    const units = (await (await call('/api/admin/measurements/org-units',200,{admin:true})).json()).items
    const lookups = (await (await call('/api/admin/measurements/lookups',200,{admin:true})).json()).items
    const measurementModel = await (await call('/api/admin/measurements/models',201,{admin:true,method:'POST',body:{name:'화면 검증 모델',manufacturer:'가상 제조사',model:'TEST-UI',sourceEquipmentId:'',specs:[],usage:'',maintenance:'',precautions:'',videos:[]}})).json()
    const choice = kind => lookups.find(item => item.kind===kind).id
    const measurementDevice=await (await call('/api/admin/measurements/devices',201,{admin:true,method:'POST',body:{modelId:measurementModel.id,stationId:units.find(item=>item.unit_type==='station').id,departmentId:units.find(item=>item.unit_type==='department').id,classificationId:choice('classification'),statusId:choice('status'),typeId:choice('type'),serialNumber:'0012-UI',managementNumber:'',manufacturedOn:'',issuedOn:'',calibrationMonths:null,lastCalibrationOn:'',nextCalibrationOn:''}})).json()
    const measurementProject=await (await call('/api/admin/measurements/projects',201,{admin:true,method:'POST',body:{stationId:units.find(item=>item.unit_type==='station').id,year:2026,period:'second',name:'가상 화면 검증 사업'}})).json()
    const certificateResponse=await fetch(new URL('/api/admin/measurements/certificates?'+new URLSearchParams({station:units.find(item=>item.unit_type==='station').id,name:'test.pdf'}),url),{method:'POST',headers:{Origin:origin,'Cf-Access-Jwt-Assertion':auth,'X-Rescue-CSRF':'1','Content-Type':'application/pdf'},body:pdf})
    assert.equal(certificateResponse.status,201)
    const page = await browser.newPage()
    await page.setCookie({name:'rescue-local-access',value:auth,url:origin})
    for (const dark of [false,true]) {
      await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:dark ? 'dark' : 'light'}])
      for (const width of [360,390,430,768,1280,1440,1920]) {
        await page.setViewport({width,height:950})
        for (const [path,selector,label] of [
          ['/','.category-grid','home'],['/admin','.usage-grid','dashboard'],
          ['/insights','.insight-heading','insights'],['/measurements','.equipment-toolbar','measurements'],
          ['/measurements/calibration','.notice-page','calibration'],['/admin/measurements','.admin-title','measurement-admin'],
          ['/admin/measurements/devices','.device-table-wrap','device-register'],
          ['/admin/measurements/devices/excel','.device-form-grid','measurement-excel'],
          ['/admin/measurements/devices/new','.device-form-grid','device-editor'],
          ['/admin/measurements/settings','.device-form-grid','device-options'],
          ['/admin/measurements/projects','.device-form-grid','measurement-projects'],
          ['/admin/measurements/projects/'+measurementProject.id,'.device-table-wrap','measurement-project-detail'],
          ['/admin/measurements/certificates','.device-form-grid','measurement-certificates'],
          ['/admin/measurements/devices/'+measurementDevice.id,'.device-form-grid','measurement-device-detail'],
          ['/admin/insights?id=' + id,'.content-editable','editor'],
        ]) {
          await page.goto(new URL(path,url).href)
          await page.waitForSelector(selector,{timeout:10000})
          if(path==='/admin/measurements/certificates') await page.waitForSelector('a[href^="/api/admin/measurements/certificates/"]')
          if(path==='/admin/measurements/devices') await page.waitForFunction(() => document.querySelector('.device-table')?.textContent?.includes('0012-UI'),{timeout:10000})
          const layout = await page.evaluate(() => ({
            documentWidth:document.documentElement.scrollWidth,viewport:window.innerWidth,
            columns:document.querySelector('.category-grid') ? getComputedStyle(document.querySelector('.category-grid')).gridTemplateColumns.split(' ').length : 0,
            siteWidth:document.querySelector('main').getBoundingClientRect().width,
            overflow:Array.from(document.querySelectorAll('main *')).filter(element=>element.getBoundingClientRect().right>window.innerWidth+1).slice(0,5).map(element=>({tag:element.tagName,className:typeof element.className==='string'?element.className:'',width:Math.round(element.getBoundingClientRect().width)})),
          }))
          assert.ok(layout.documentWidth <= width,JSON.stringify({width,path,layout}))
          if (path === '/insights') {
            assert.equal(await page.$('#suggestion'),null)
            await page.click('.insight-heading button')
            await page.waitForSelector('#suggestion')
            await page.click('.suggestion-panel > button')
          }
          if (path === '/') {
            assert.equal(layout.columns,width >= 768 ? 4 : 2)
            if (width >= 1280) assert.ok(layout.siteWidth > 1080)
          }
          if (evidence && [390,1440].includes(width)) await page.screenshot({path:join(evidence,`${label}-${width}-${dark?'dark':'light'}.png`),fullPage:true})
        }
      }
    }
    await page.goto(new URL('/admin/measurements/devices/excel',url).href)
    await page.waitForSelector('input[type=file]')
    await page.evaluate(bytes=>{const input=document.querySelector('input[type=file]'),transfer=new window.DataTransfer();transfer.items.add(new window.File([new Uint8Array(bytes)],'synthetic.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));input.files=transfer.files;input.dispatchEvent(new window.Event('change',{bubbles:true}))},Array.from(makeWorkbook([['시험분류','TEST-UI','구조대','0001-UI','사용','일반','가상 제조사','2026-01-02','2026-01-03','12','2026-02-03','2027-02-03']])))
    await page.waitForFunction(()=>document.body.innerText.includes('1행을 읽었습니다.'))
    assert.ok((await page.$eval('.device-table',element=>element.innerText)).includes('0001-UI'))
    await page.goto(new URL('/admin',url).href)
    await page.waitForFunction(()=>document.body.innerText.includes('Analytics 비밀값과 계정 설정을 확인하세요.'))
    const refreshResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/admin/usage' && response.request().method() === 'POST')
    await page.locator('::-p-aria(사용량 새로고침)').click()
    assert.equal((await refreshResponse).status(),200)
    await page.goto(new URL('/admin/insights?id=' + id,url).href)
    await page.waitForSelector('input[type=file]')
    async function selectPhoto(type, minWidth) {
      await page.evaluate(async (mime,width) => {
        const input = document.querySelector('input[type=file]')
        const data = new window.DataTransfer()
        let file
        if (mime === 'image/heic') {
          file = new window.File([new window.Uint8Array([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0,109,105,102,49,104,101,105,99])],
            'native.heic',{type:mime})
        } else if (width === 100000) {
          const header = new window.Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,1,134,160,0,1,134,160])
          file = new window.File([header],'oversize.png',{type:mime})
        } else {
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = 450
          const context = canvas.getContext('2d')
          context.fillStyle = '#008275'
          context.fillRect(0,0,width,450)
          const blob = await new Promise(resolve=>canvas.toBlob(resolve,mime))
          if (blob.type!==mime) throw new Error('테스트 사진 형식 인코딩 실패')
          file = new window.File([blob],'browser-fixture.'+mime.slice(6),{type:mime})
        }
        data.items.add(file)
        input.files=data.files
        input.dispatchEvent(new window.Event('change',{bubbles:true}))
      },type,minWidth)
      try { await page.locator('.content-file-input > button').setTimeout(5000).click() }
      catch (error) {
        const state = await page.$eval('.content-file-input', element => ({
          text:element.textContent, buttons:[...element.querySelectorAll('button')].map(button=>({disabled:button.disabled,text:button.textContent})),
          selected:element.querySelector('input').files.length,
        }))
        throw new Error('브라우저 첨부 버튼 '+type+' '+JSON.stringify(state),{cause:error})
      }
    }
    for (const type of ['image/jpeg','image/png','image/webp']) {
      await selectPhoto(type,2500)
      try { await page.waitForFunction(()=>document.querySelector('.content-file-input > [role=status]')?.textContent?.startsWith('파일 업로드 완료'),{timeout:10000}) }
      catch (error) { throw new Error(JSON.stringify(await page.$eval('.content-file-input',element=>({text:element.textContent,buttons:[...element.querySelectorAll('button')].map(button=>({text:button.textContent,disabled:button.disabled})),files:element.querySelector('input[type=file]')?.files.length}))),{cause:error}) }
    }
    const count = await env.DB.prepare('SELECT count(*) AS n FROM insight_assets WHERE post_id=?').bind(id).first('n')
    assert.ok(count>=3 && count<=4)
    assert.equal(await env.DB.prepare('SELECT version FROM insight_posts WHERE id=?').bind(id).first('version'),2)
    await page.waitForFunction(()=>document.body.innerText.includes('수정본 저장'))
    await selectPhoto('image/png',100000)
    await page.waitForFunction(()=>document.body.innerText.includes('5,000만 픽셀'))
    await selectPhoto('image/heic',2500)
    await page.waitForFunction(()=>document.body.innerText.includes('HEIC·HEIF를 읽을 수 없습니다.'))
    await save('deleted',2)
    await call(publicApi + '/' + id,404)
    await call(publicApi + '/' + id + '/files/' + asset,404)
    await save('private',3)
    await call(publicApi + '/' + id,404)
  } finally {
    await browser.close()
    await close()
  }
})

test('사용량 오류·부분 응답, D1 동시 조회 제한과 정상 집계 캐시를 검증한다', async t => {
  const {env,close} = await startAdminHarness()
  t.after(close)
  const db = () => env.DB.withSession('first-primary')
  const bindings = {CF_ANALYTICS_TOKEN:'isolated-analytics-secret',CF_ANALYTICS_ACCOUNT:'1'.repeat(32),
    CF_ANALYTICS_SCRIPT:'analytics-worker',CF_ANALYTICS_DATABASE:'analytics-database',CF_ANALYTICS_BUCKET:'analytics-bucket'}
  const start = Date.parse('2026-12-09T04:00:00Z')
  const attempt = (ms,manual=false) => readAnalytics(db(),bindings,manual,start+ms)
  const successAt = (ms) => new Date(start+ms).toISOString()
  const states = result => result.analyticsDiagnostics.map(row=>row.status)
  const data = (groups, errors) => Response.json({data:{viewer:{accounts:[groups]}},errors})
  const workers = [{sum:{requests:8},quantiles:{cpuTimeP95:2500},max:{cpuTime:3000,memoryUsageBytes:7000000}}]
  const d1 = [{sum:{rowsRead:4,rowsWritten:0}}]
  const r2 = [{sum:{requests:1},dimensions:{actionType:'PutObject'}},{sum:{requests:2},dimensions:{actionType:'GetObject'}}]
  let mode = 'initial'
  const calls = []
  const actualFetch = globalThis.fetch
  const fixtures = new Map([['workersInvocationsAdaptive','workers'],['d1AnalyticsAdaptiveGroups','d1'],
    ['r2OperationsAdaptiveGroups','r2'],['browserRenderingBrowserTimeUsageAdaptiveGroups','browser']])
  t.mock.method(globalThis,'fetch',async (url,init) => {
    if (url !== 'https://api.cloudflare.com/client/v4/graphql') return actualFetch(url,init)
    const {query,variables} = JSON.parse(init.body)
    const dataset = [...fixtures].find(([field])=>query.includes(field))?.[1]
    calls.push(dataset)
    assert.equal(variables.account,bindings.CF_ANALYTICS_ACCOUNT)
    if (mode === 'initial' && dataset === 'workers')
      return Response.json({errors:[{message:'Authentication error: private upstream detail'}]},{status:403})
    if (mode === 'initial' && dataset === 'd1')
      return data({account:d1,site:null},[{message:'Access denied: private upstream detail',extensions:{code:'FORBIDDEN'}}])
    if (mode === 'manual' && dataset === 'workers') return new Response('private upstream detail')
    if (mode === 'manual' && dataset === 'd1') return new Response('private upstream detail',{status:403})
    if (mode === 'manual' && dataset === 'r2') return data({},[{message:'query validation: private upstream detail'}])
    if (mode === 'manual' && dataset === 'browser') return new Response(null,{status:429})
    if (dataset === 'browser' && mode === 'recovered') throw new DOMException('private upstream detail','TimeoutError')
    if (dataset === 'browser') return data({account:[]})
    const rows = {workers,d1,r2}[dataset]
    return data({account:rows,site:rows})
  })
  const initial = await attempt(0)
  assert.deepEqual(states(initial),['authentication','permission','ok','no_data'])
  assert.equal(initial.analytics.account.rowsWritten,0)
  assert.equal(initial.analytics.site.rowsRead,null)
  assert.equal(initial.analytics.site.classB,2)
  assert.equal(initial.lastAnalyticsSuccessAt,null)
  assert.equal((await attempt(29_999,true)).refreshStatus,'rate_limited')
  assert.equal(calls.length,4)
  mode = 'recovered'
  const retries = await Promise.all([attempt(30_000),attempt(30_000)])
  assert.deepEqual(calls.slice(4).sort(),['browser','d1','workers'])
  const recovered = retries.find(result=>result.lastAnalyticsSuccessAt===successAt(30_000))
  assert.ok(recovered)
  assert.deepEqual(states(recovered),['ok','ok','ok','timeout'])
  assert.equal(recovered.analytics.site.cpuP95,2500)
  await attempt(299_999)
  assert.deepEqual(calls.slice(7),['browser'])
  await attempt(329_999)
  assert.deepEqual(calls.slice(8).sort(),['browser','r2'])
  mode = 'manual'
  const manual = await attempt(359_999,true)
  assert.equal(manual.refreshStatus,'refreshed')
  assert.deepEqual(calls.slice(10).sort(),['browser','d1','r2','workers'])
  assert.deepEqual(states(manual),['invalid_response','permission','graphql','rate_limit'])
  assert.equal(manual.lastAnalyticsSuccessAt,successAt(329_999))
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM site_settings WHERE key='cloudflare-usage-cache'").first('n'),1)
  const cache = await env.DB.prepare("SELECT value_json FROM site_settings WHERE key='cloudflare-usage-cache'").first('value_json')
  assert.doesNotMatch(JSON.stringify(manual)+cache,/isolated-analytics-secret|private upstream detail|Authorization/i)
})

const draftDocument = (...content) => ({type:'doc',content})
const paragraph = (value, marks) => ({type:'paragraph',content:[{type:'text',text:value,...(marks ? {marks} : {})}]})
const asJson = async response => response.json()

function apiFor({harness,token,url}) {
  const origin = new URL(url).origin
  const auth = {'Cf-Access-Jwt-Assertion':token(),'X-Rescue-CSRF':'1'}
  return async (path, expected, {method='GET',body,bytes,mime,anonymous=false,headers={}}={}) => {
    const response = await harness.fetch(path,{
      method,headers:{Origin:origin,...(!anonymous ? auth : {}),
        ...(body ? {'Content-Type':'application/json'} : mime ? {'Content-Type':mime} : {}),...headers},
      body:body ? JSON.stringify(body) : bytes,
    })
    assert.equal(response.status,expected,response.status===expected ? path : path+' '+await response.clone().text()+' '+JSON.stringify(harness.getLogs().slice(-2)))
    return response
  }
}

test('인사이트 게시본·이력·복원과 참조 중인 파일을 보호한다', async t => {
  const context = await startAdminHarness({operations:true})
  t.after(context.close)
  const {env} = context
  const call = apiFor(context)
  await seedPublicEquipment(env)
  const root = '/api/admin/insights'
  const base = {title:'기존 공개본',categoryId:'technique',document:draftDocument(paragraph('공개본의 기존 본문'))}
  const {id} = await asJson(await call(root,201,{method:'POST',body:base}))
  const draft = root+'/'+id
  const live = '/api/insights/'+id
  const {id:image} = await asJson(await call(draft+'/files',201,{method:'POST',bytes:photo,mime:'image/png'}))
  const reference = await asJson(await call('/api/admin/references?title=검증용&name=fixture.pdf',201,{method:'POST',bytes:pdf,mime:'application/pdf'}))
  const note = {anchor:'test-note',referenceId:reference.id}
  const first = {...base,footnotes:[note],document:draftDocument(
    paragraph('이전 게시본과 영상',[{type:'link',attrs:{href:'https://www.youtube.com/watch?v=fixture'}}]),
    {type:'paragraph',content:[{type:'footnote',attrs:{anchorId:note.anchor}}]},
    {type:'image',attrs:{assetId:image,alt:'기존 게시 사진'}})}
  await call(draft,422,{method:'PUT',body:{...first,version:1,state:'published'}})
  await call('/api/admin/references/'+reference.id+'/approve',200,{method:'POST',body:{versionId:reference.versionId,publishedId:null}})
  await call(draft,200,{method:'PUT',body:{...first,version:1,state:'published'}})
  const published = await asJson(await call(live,200,{anonymous:true}))
  assert.equal(published.title,base.title)
  assert.equal(published.footnotes[0].referenceId,reference.id)
  assert.match(published.document,/www\.youtube\.com/)
  const revised = {...base,title:'새로운 수정본',document:draftDocument(paragraph('변경된 신규 본문'))}
  await call(draft,200,{method:'PUT',body:{...revised,version:2,state:'draft'}})
  assert.equal((await asJson(await call(live,200,{anonymous:true}))).title,base.title)
  await call(live+'/files/'+image,200,{anonymous:true})
  await call(draft,409,{method:'PUT',body:{version:2,state:'private'}})
  await call(draft,200,{method:'PUT',body:{...revised,version:3,state:'published'}})
  assert.equal((await asJson(await call(live,200,{anonymous:true}))).title,revised.title)
  await call(live+'/files/'+image,404,{anonymous:true})
  await call(draft+'/files/'+image,200)
  const history=await asJson(await call(draft+'/history',200))
  assert.deepEqual(history.items.map(({version})=>version),[4,2])
  await call(draft+'/history/2',200,{method:'POST',body:{version:4,confirmation:'restore'}})
  assert.equal((await asJson(await call(draft,200))).title,base.title)
  assert.equal((await asJson(await call(live,200,{anonymous:true}))).title,revised.title)
  await Promise.all([1,2].map(()=>call(live+'/view',204,{method:'POST',anonymous:true})))
  await call(live+'/view',204,{method:'POST'})
  assert.equal((await asJson(await call(live,200,{anonymous:true}))).views,1)
  await env.DB.prepare("UPDATE assets SET created_at='2000-01-01'").run()
  const referenceAsset = await env.DB.prepare('SELECT asset_id FROM reference_versions WHERE id=?').bind(reference.versionId).first('asset_id')
  for (const asset of ['cover','old-cover',image,referenceAsset]) {
    await call('/api/admin/file-cleanup/'+asset,409,{method:'POST',body:{confirmation:'백업 후 삭제'}})
  }
  await call(draft,200,{method:'PUT',body:{version:5,state:'private'}})
  await call(live,404,{anonymous:true})
})

test('동시 업로드 한도와 파일 백업 후 삭제·재시도를 검증한다', async t => {
  const other = new Uint8Array(encode({width:2,height:2,data:new Uint8Array(16).fill(127)}))
  const context = await startAdminHarness({uploadLimit:Math.max(photo.length,other.length)})
  t.after(context.close)
  const {env} = context
  const call = apiFor(context)
  const base = {title:'삭제 시험 글',categoryId:'field',document:draftDocument(paragraph('격리 환경에서만 검증합니다.'))}
  const {id}=await asJson(await call('/api/admin/insights',201,{method:'POST',body:base}))
  const params={method:'POST',body:{confirmation:'백업 후 삭제'}}
  const origin=new URL(context.url).origin
  const upload=(bytes)=>context.harness.fetch('/api/admin/insights/'+id+'/files',{method:'POST',body:bytes,headers:{
    Origin:origin,'Cf-Access-Jwt-Assertion':context.token(),'X-Rescue-CSRF':'1','Content-Type':'image/png',
  }})
  const payloads=[photo,other]
  const responses=await Promise.all(payloads.map(upload))
  assert.deepEqual(responses.map(x=>x.status).sort(),[201,413])
  const winningIndex=responses.findIndex(x=>x.ok)
  const {id:asset}=await responses[winningIndex].json()
  const winning=payloads[winningIndex]
  const reused=await upload(winning)
  assert.equal(reused.status,200)
  assert.equal((await reused.json()).id,asset)
  await call('/api/admin/file-cleanup/'+asset,401,{...params,anonymous:true})
  await call('/api/admin/file-cleanup/'+asset,403,{...params,headers:{'X-Rescue-CSRF':'0'}})
  await call('/api/admin/file-cleanup/'+asset,400,{method:'POST',body:{confirmation:'확인'}})
  await call('/api/admin/file-cleanup/'+asset,409,params)
  await env.DB.prepare("UPDATE assets SET created_at='2000-01-01' WHERE id=?").bind(asset).run()
  const original=await env.DB.prepare('SELECT object_key FROM assets WHERE id=?').bind(asset).first('object_key')
  assert.equal((await asJson(await call('/api/admin/file-cleanup?scope=unused',200))).items[0].id,asset)
  await call('/api/admin/file-cleanup/'+asset,200,params)
  assert.equal(await env.FILES.head(original),null)
  assert.deepEqual(Buffer.from(await (await call('/api/admin/file-cleanup/'+asset+'/backup?download',200)).arrayBuffer()),Buffer.from(winning))
  await call('/api/admin/file-cleanup/'+asset,200,params)
  const hash=createHash('sha256').update(photo).digest('hex')
  const backup='cleanup-backups/retry/test'
  await env.FILES.put('test/retry',photo,{sha256:hash})
  await env.DB.prepare(`INSERT INTO asset_removals(asset_id,object_key,backup_key,name,media_type,size_bytes,sha256,requested_by)
    VALUES ('retry','test/retry',?,'시험 사진','image/png',?,?,'test-admin')`).bind(backup,photo.length,hash).run()
  await call('/api/admin/file-cleanup/retry',503,params)
  assert.ok(await env.FILES.head('test/retry'))
  await env.FILES.put(backup,photo,{sha256:hash})
  await call('/api/admin/file-cleanup/retry',200,params)
  assert.equal(await env.FILES.head('test/retry'),null)
  const {id:backupId}=await asJson(await call('/api/admin/backup',201,{method:'POST'}))
  const snapshot=await asJson(await call('/api/admin/backup/'+backupId,200))
  assert.equal(snapshot.tables.asset_removals.length,2)
  assert.equal(snapshot.files.length,2)
})
