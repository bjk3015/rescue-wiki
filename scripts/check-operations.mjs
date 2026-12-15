/* global document, structuredClone */
import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { URL } from 'node:url'
import { defaultSettings, seoulDay } from '../shared/operations.ts'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { startChromiumPrint } from './fixtures/chromium-print.mjs'
import { seedPublicEquipment } from './fixtures/public-equipment.mjs'
import { restoreBackup } from './restore-backup.mjs'
import { decode } from 'fast-png'
import jsQR from 'jsqr'
import { PDFDocument, PageSizes } from 'pdf-lib'

test('운영 편의 기능과 격리 백업 복원', {timeout:140000}, async t => {
  const {harness,env,token,url,close} = await startAdminHarness({operations:true})
  t.after(close)
  await seedPublicEquipment(env)
  const jwt = token()
  const origin = new URL(url).origin
  const auth = {'Cf-Access-Jwt-Assertion':jwt}
  const changeHeaders = {'content-type':'application/json',Origin:origin,'X-Rescue-CSRF':'1'}
  const call = async (path,status=200,options={}) => {
    const response = await harness.fetch(path,{...options,headers:{...(path.startsWith('/api/admin') ? auth : {}),...options.headers}})
    assert.equal(response.status,status,response.status === status ? path : await response.clone().text()+' '+JSON.stringify(harness.getLogs().slice(-2)))
    return response
  }
  const post = (path,body,status=200,method='POST') => call(path,status,{method,headers:changeHeaders,body:body ? JSON.stringify(body) : undefined})
  const get = async (path) => (await call(path)).json()
  const equipment = '/api/equipment/fixture-equipment'
  const revision = await get(equipment)
  assert.equal(revision.revisionId,'current')
  assert.equal(seoulDay(Date.parse('2026-12-07T14:59:59Z')),'2026-12-07')
  assert.equal(seoulDay(Date.parse('2026-12-07T15:00:00Z')),'2026-12-08')
  await Promise.all([post(equipment+'/view',null,204),post(equipment+'/view',{nonce:randomUUID()},204)])
  await post('/api/equipment/fixture-private/view',null,204)
  await call(equipment+'/view',403,{method:'POST',headers:{Origin:'https://other.example'}})
  await call(equipment+'/view',204,{method:'POST',headers:{Origin:origin,...auth}})
  await call('/api/admin/equipment/test/preview')
  await call('/api/files/related',206,{headers:{Range:'bytes=0-7'}})
  assert.equal((await get('/api/admin/statistics')).totals.today,1)

  const report = {revisionId:revision.revisionId,kind:'error',section:'specs',message:'검증용 정보 오류 요청입니다.',token:'isolated-challenge'}
  await post(equipment+'/corrections',{...report,token:'invalid'},422)
  await post(equipment+'/corrections',{...report,message:'<b>테스트 문장입니다.</b>'},400)
  await post(equipment+'/corrections',report,201)
  await post(equipment+'/corrections',report,409)
  await post('/api/equipment/fixture-private/corrections',report,404)
  const requests = await get('/api/admin/requests')
  assert.equal(requests[0].reported_revision_id,'current')
  await post(equipment+'/corrections',{...report,token:'invalid'},422)
  await post(equipment+'/corrections',{...report,token:'invalid'},422)
  await post(equipment+'/corrections',report,429)
  assert.equal((await get('/api/admin/operations-metrics')).pending,1)
  await post('/api/admin/requests/'+requests[0].id,{status:'reviewing',resolution:'검토 중입니다.',note:'검증 기록',expectedStatus:'open'},200,'PUT')
  assert.equal((await get('/api/admin/requests'))[0].handled_by,'test-admin')
  await post('/api/admin/settings',{...defaultSettings,labelSize:100},400,'PUT')
  await post('/api/admin/settings',{...defaultSettings,title:'구조위키 운영 검증'},200,'PUT')
  assert.equal((await get('/api/settings')).title,'구조위키 운영 검증')
  assert.equal((await harness.fetch('/api/admin/settings')).status,401)
  assert.equal((await harness.fetch('/api/admin/backup')).status,401)
  assert.match(await (await call('/api/admin/statistics?csv=1')).text(),/장비.*분류/)
  assert.equal((await get('/api/admin/qr')).find(row=>row.id==='test').url,'https://rescue-wiki.example/equipment/fixture-equipment')

  await call('/api/admin/equipment/test/history/old')
  await call('/api/admin/equipment/test/files/old-cover?revision=old')
  await call('/api/admin/equipment/secondary/files/old-cover?revision=old',404)
  await post('/api/admin/equipment/test/history/old',null,409)
  await post('/api/admin/equipment/secondary/history/secondary',null,201)
  assert.equal((await get('/api/admin/equipment/secondary/history')).length,2)
  assert.equal((await get('/api/equipment/fixture-secondary')).revisionId,'secondary')

  await env.DB.prepare("UPDATE equipment_revisions SET departments_public=1 WHERE id='draft'").run()
  await env.DB.prepare("INSERT INTO equipment_revision_departments VALUES ('draft','dept-rescue')").run()
  await post('/api/admin/backup',null,201)
  const backup = (await get('/api/admin/backup'))[0]
  const archive = await (await call('/api/admin/backup/'+backup.id)).json()
  assert.deepEqual(archive.tables.equipment_revision_departments,[{revision_id:'draft',department_id:'dept-rescue'}])
  const temp = await mkdtemp(join(tmpdir(),'rescue-backup-test-'))
  t.after(() => rm(temp,{recursive:true,force:true}))
  const file = join(temp,'snapshot.json')
  await writeFile(file,JSON.stringify(archive))
  assert.equal((await restoreBackup(file)).target,'격리된 임시 D1·R2')
  assert.equal((await restoreBackup(file,true)).verified,true)
  const legacyTen=structuredClone(archive)
  legacyTen.schema=10
  for (const table of ['measurement_projects','measurement_project_targets','measurement_calibration_events','measurement_certificates','measurement_event_certificates','measurement_project_files','measurement_import_receipts','equipment_revision_departments']) delete legacyTen.tables[table]
  legacyTen.tables.equipment_revisions=legacyTen.tables.equipment_revisions.map(row=>Object.fromEntries(Object.entries(row).filter(([key])=>key!=='departments_public')))
  await writeFile(file,JSON.stringify(legacyTen))
  assert.equal((await restoreBackup(file,true)).verified,true)
  const legacyNine=structuredClone(legacyTen)
  legacyNine.schema=9
  for (const table of ['measurement_org_units','measurement_lookup_values','measurement_devices','measurement_schedules','measurement_device_events','measurement_audit_log']) delete legacyNine.tables[table]
  await writeFile(file,JSON.stringify(legacyNine))
  assert.equal((await restoreBackup(file,true)).verified,true)
  const legacySeven=structuredClone(legacyNine)
  legacySeven.schema=7
  for (const table of Object.keys(legacySeven.tables).filter(table => table.startsWith('measurement_'))) delete legacySeven.tables[table]
  for (const asset of legacySeven.tables.assets) delete asset.validation_version
  for (const job of legacySeven.tables.pdf_generation_jobs) {
    delete job.input_hash
    delete job.combined_asset_id
    delete job.combined_pages
  }
  await writeFile(file,JSON.stringify(legacySeven))
  assert.equal((await restoreBackup(file,true)).verified,true)
  const legacySix = structuredClone(legacySeven)
  legacySix.schema=6
  for (const table of ['asset_removals','insight_publications','insight_revisions']) delete legacySix.tables[table]
  legacySix.tables.insight_posts.push({id:'legacy-post',category_id:'field',title:'이전 인사이트',
    document:JSON.stringify({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'기존 게시 내용'}]}]}),
    plain_text:'기존 게시 내용',state:'published',pinned:0,views:4,version:3,
    created_at:'2026-12-01 00:00:00',updated_at:'2026-12-01 00:00:00',published_at:'2026-12-01 00:00:00'})
  await writeFile(file,JSON.stringify(legacySix))
  assert.equal((await restoreBackup(file,true)).verified,true)
  const legacyFive=structuredClone(legacySix)
  legacyFive.schema=5
  for (const table of Object.keys(legacyFive.tables).filter(table=>table.startsWith('insight_'))) delete legacyFive.tables[table]
  for (const job of legacyFive.tables.pdf_generation_jobs) delete job.layout_version
  await writeFile(file,JSON.stringify(legacyFive))
  assert.equal((await restoreBackup(file,true)).verified,true)
  await writeFile(file,JSON.stringify({...archive,schema:1}))
  await assert.rejects(restoreBackup(file),/버전/)
  await writeFile(file,JSON.stringify({...archive,files:archive.files.slice(1)}))
  await assert.rejects(restoreBackup(file),/누락/)
  archive.files[0].sha256 = 'wrong'
  await writeFile(file,JSON.stringify(archive))
  await assert.rejects(restoreBackup(file),/체크섬/)

  const printing = await startChromiumPrint()
  t.after(() => printing.close())
  const folder = process.env.OPERATIONS_SCREENSHOTS
  if (folder) await mkdir(folder,{recursive:true})
  const targets = [
    ['requests','/admin/requests','details summary'],['qr','/admin/qr','.qr-results img'],['statistics','/admin/statistics','meter'],
    ['dashboard','/admin','.admin-metrics'],['history','/admin/equipment/test/history?revision=old','.equipment-article'],
    ['trash','/admin/trash','a[href*="history?revision"]'],['backup','/admin/backup','a[href^="/api/admin/backup/"]'],
    ['settings','/admin/settings','input[value="구조위키 운영 검증"]'],
  ]
  for (const width of [1440, 768, 360, 390]) {
    const mobile = width < 768
    const context = await printing.browser.createBrowserContext()
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    await page.setViewport({width,height:mobile ? 844 : 1050,isMobile:mobile,hasTouch:mobile})
    await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:mobile ? 'dark' : 'light'}])
    await page.setCookie({name:'rescue-local-access',value:jwt,url:origin,httpOnly:true,sameSite:'Strict'})
    await page.setRequestInterception(true)
    page.on('request',request => {
      if (request.url().startsWith('https://challenges.cloudflare.com/')) {
        void request.respond({contentType:'application/javascript',body:`window.turnstile={render(el,opt){opt.callback('isolated-challenge');return 'test-widget'},reset(){},remove(){}}`}).catch(()=>{})
      } else if (request.url().startsWith(origin) || request.url().startsWith('data:')) void request.continue().catch(()=>{})
      else void request.abort().catch(()=>{})
    })
    const shot = async name => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth+2),name+' 가로 넘침 '+width)
      if (folder && [390,1440].includes(width)) await page.screenshot({path:join(folder,`ops-${name}-${mobile?'mobile':'desktop'}.png`),fullPage:mobile})
    }
    for (const [name, route, selector] of [
      ['main','/','input[type=search]'],
      ['category','/categories/01-099','.equipment-results li'],
      ['search','/search?q=demo+alias','.equipment-results li'],
    ]) {
      await page.goto(origin + route)
      await page.waitForSelector(selector)
      await shot(name)
    }
    await page.goto(origin+'/equipment/fixture-equipment')
    await shot('equipment')
    await page.locator('::-p-aria(즐겨찾기 등록)').click()
    await page.goto(origin+'/favorites')
    await page.waitForSelector('.equipment-results li')
    await shot('favorites')
    await page.reload()
    await page.waitForSelector('.equipment-results li')
    await page.goto(origin+'/equipment/fixture-equipment')
    await page.locator('::-p-xpath(//button[normalize-space(.)="오류 및 수정 요청"])').click()
    await page.waitForSelector('.operations-form textarea')
    await page.locator('.operations-form textarea').fill('구조위키 운영 편의 화면 검증용 요청 내용입니다.')
    await shot('correction')
    for (const [name,route,selector] of targets) {
      await page.goto(origin+route)
      await page.waitForSelector(selector)
      if (name === 'requests') await page.click(selector)
      if (name === 'qr') {
        const image = await page.$(selector)
        const {width,height,channels,data} = decode(await image.screenshot())
        const rgba = new Uint8ClampedArray(width*height*4)
        for (let pixel=0;pixel<width*height;pixel++) {
          rgba.set(data.subarray(pixel*channels,pixel*channels+3),pixel*4)
          rgba[pixel*4+3]=255
        }
        assert.match(jsQR(rgba,width,height)?.data ?? '',/^https:\/\/rescue-wiki\.example\/equipment\//)
      }
      await shot(name)
      if (name === 'qr') {
        await page.click('.qr-results input[type=checkbox]')
        await page.evaluate(() => document.body.classList.add('print-qr'))
        const label = await PDFDocument.load(await page.pdf({format:'A4',preferCSSPageSize:true}))
        assert.equal(label.getPageCount(),1)
        assert.ok(Math.abs(label.getPage(0).getWidth()-PageSizes.A4[0])<1)
        await page.emulateMediaType('print')
        await shot('qr-print')
        await page.emulateMediaType('screen')
      }
    }
    if (width === 390) {
      const draft = await get('/api/admin/equipment/test')
      await post('/api/admin/equipment/test/unpublish',{revisionId:draft.revisionId,editVersion:draft.editVersion})
      await page.goto(origin+'/favorites')
      await page.waitForFunction(() => document.body.textContent.includes('현재 열람할 수 없는 장비 1'))
      assert.equal(await page.$('.equipment-results li'),null)
      await page.click('.notice-page button[aria-pressed=true]')
      await page.waitForFunction(() => !document.body.textContent.includes('현재 열람할 수 없는 장비 1'))
    }
    await context.close()
  }
  await post('/api/admin/trash/trash',null)
  await call('/api/equipment/fixture-trash',404)
  assert.equal((await get('/api/admin/equipment/trash')).slug,'fixture-trash')
})

test('운영 게시에는 확정된 HTTPS 서비스 주소가 필요하다', async t => {
  const {harness,token,url,close} = await startAdminHarness({production:true})
  t.after(close)
  const response = await harness.fetch('/api/admin/equipment/sample/publish',{
    method:'POST',headers:{'Content-Type':'application/json','Cf-Access-Jwt-Assertion':token(),
      Origin:new URL(url).origin,'X-Rescue-CSRF':'1'},
    body:JSON.stringify({revisionId:'fixture',editVersion:1,publicationId:null,reviewId:'fixture'}),
  })
  assert.equal(response.status,409)
  assert.match((await response.json()).error,/HTTPS/)
})
