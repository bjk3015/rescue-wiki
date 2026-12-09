/* global document, window, fetch, URL, URLSearchParams, getComputedStyle */
import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { pdf, photo, seedPublicEquipment } from './fixtures/public-equipment.mjs'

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
    await call(api,401)
    const usage = await (await call('/api/admin/usage',200,{admin:true})).json()
    assert.equal(usage.r2.bytes,0)
    assert.equal(usage.analytics,null)
    const {id} = await (await call(api,201,{admin:true,method:'POST',body:draft})).json()
    await call(publicApi + '/' + id,404)
    const {id:asset} = await (await call(api + '/' + id + '/files',201,{admin:true,method:'POST',bytes:photo})).json()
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
    const page = await browser.newPage()
    await page.setCookie({name:'rescue-local-access',value:auth,url:origin})
    for (const dark of [false,true]) {
      await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:dark ? 'dark' : 'light'}])
      for (const width of [360,390,430,768,1280,1440,1920]) {
        await page.setViewport({width,height:950})
        for (const [path,selector,label] of [
          ['/','.category-grid','home'],['/admin','.usage-grid','dashboard'],
          ['/insights','#suggestion','insights'],['/admin/insights?id=' + id,'.content-editable','editor'],
        ]) {
          await page.goto(new URL(path,url).href)
          await page.waitForSelector(selector,{timeout:10000})
          const layout = await page.evaluate(() => ({
            documentWidth:document.documentElement.scrollWidth,viewport:window.innerWidth,
            columns:document.querySelector('.category-grid') ? getComputedStyle(document.querySelector('.category-grid')).gridTemplateColumns.split(' ').length : 0,
            siteWidth:document.querySelector('main').getBoundingClientRect().width,
          }))
          assert.ok(layout.documentWidth <= width,JSON.stringify({width,path,layout}))
          if (path === '/') {
            assert.equal(layout.columns,width >= 768 ? 4 : 2)
            if (width >= 1280) assert.ok(layout.siteWidth > 1080)
          }
          if (evidence && [390,1440].includes(width)) await page.screenshot({path:join(evidence,`${label}-${width}-${dark?'dark':'light'}.png`),fullPage:true})
        }
      }
    }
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
      await page.locator('.content-file-input button').click()
    }
    for (const type of ['image/jpeg','image/png','image/webp']) {
      await selectPhoto(type,2500)
      await page.waitForFunction(()=>document.body.innerText.includes('사진 업로드 및 연결 완료'))
    }
    assert.equal(await env.DB.prepare('SELECT count(*) AS n FROM insight_assets WHERE post_id=?').bind(id).first('n'),4)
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
  const context = await startAdminHarness({uploadLimit:photo.length})
  t.after(context.close)
  const {env} = context
  const call = apiFor(context)
  const base = {title:'삭제 시험 글',categoryId:'field',document:draftDocument(paragraph('격리 환경에서만 검증합니다.'))}
  const {id}=await asJson(await call('/api/admin/insights',201,{method:'POST',body:base}))
  const params={method:'POST',body:{confirmation:'백업 후 삭제'}}
  const origin=new URL(context.url).origin
  const upload=()=>context.harness.fetch('/api/admin/insights/'+id+'/files',{method:'POST',body:photo,headers:{
    Origin:origin,'Cf-Access-Jwt-Assertion':context.token(),'X-Rescue-CSRF':'1','Content-Type':'image/png',
  }})
  const responses=await Promise.all([upload(),upload()])
  assert.deepEqual(responses.map(x=>x.status).sort(),[201,413])
  const {id:asset}=await responses.find(x=>x.ok).json()
  await call('/api/admin/file-cleanup/'+asset,401,{...params,anonymous:true})
  await call('/api/admin/file-cleanup/'+asset,403,{...params,headers:{'X-Rescue-CSRF':'0'}})
  await call('/api/admin/file-cleanup/'+asset,400,{method:'POST',body:{confirmation:'확인'}})
  await call('/api/admin/file-cleanup/'+asset,409,params)
  await env.DB.prepare("UPDATE assets SET created_at='2000-01-01' WHERE id=?").bind(asset).run()
  const original=await env.DB.prepare('SELECT object_key FROM assets WHERE id=?').bind(asset).first('object_key')
  assert.equal((await asJson(await call('/api/admin/file-cleanup?scope=unused',200))).items[0].id,asset)
  await call('/api/admin/file-cleanup/'+asset,200,params)
  assert.equal(await env.FILES.head(original),null)
  assert.deepEqual(Buffer.from(await (await call('/api/admin/file-cleanup/'+asset+'/backup?download',200)).arrayBuffer()),photo)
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
