/* global document, window, fetch, URL, URLSearchParams, getComputedStyle */
import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { photo } from './fixtures/public-equipment.mjs'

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
