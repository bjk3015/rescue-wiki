/* global document, fetch, innerWidth, location */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import process from 'node:process'
import test from 'node:test'
import { URL } from 'node:url'
import puppeteer from 'puppeteer-core'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { seedPublicEquipment } from './fixtures/public-equipment.mjs'
import {derivePasswordProof,makePasswordSalt,passwordIterations} from '../src/admin/password-proof.ts'

test('관서 공용 비밀번호, 세션, 제한, Access 복구 및 화면', {timeout:150_000}, async t => {
  const {harness,env,token,url,close}=await startAdminHarness()
  t.after(close)
  await seedPublicEquipment(env)
  const origin=new URL(url).origin
  const jwt=token()
  const password=randomBytes(30).toString('base64url')
  const nextPassword=randomBytes(30).toString('base64url')
  const resetPassword=randomBytes(30).toString('base64url')
  const wrongPassword=randomBytes(30).toString('base64url')
  const proof=(value,salt)=>derivePasswordProof(value,salt,passwordIterations)
  const api=async (path,{method='GET',body,cookie,jwtToken,ip='203.0.113.10',csrf=true}={})=>harness.fetch(path,{
    method,redirect:'manual',headers:{...(cookie?{Cookie:cookie}:{}),...(jwtToken?{'Cf-Access-Jwt-Assertion':jwtToken}:{}),
      ...(method==='POST'?{'Content-Type':'application/json',...(csrf?{Origin:origin,'X-Rescue-CSRF':'1'}:{})}:{}),
      'CF-Connecting-IP':ip},body:body===undefined?undefined:JSON.stringify(body),
  })

  assert.equal((await api('/api/admin/session')).status,401)
  assert.equal((await api('/admin')).status,303)
  assert.deepEqual(await (await api('/api/staff-auth/stations')).json(),[])
  const initialSalt=makePasswordSalt()
  const initialProof=await proof(password,initialSalt)
  assert.equal((await api('/api/staff-auth/login',{method:'POST',body:{stationId:'station-jungbu',proof:initialProof},csrf:false})).status,403)

  const setup=await api('/api/admin/password',{method:'POST',jwtToken:jwt,body:{currentProof:'',newProof:initialProof,newSalt:initialSalt}})
  assert.equal(setup.status,200,await setup.clone().text())
  const configured=await (await api('/api/staff-auth/stations')).json()
  assert.deepEqual(configured.map(item=>item.id),['station-jungbu'])
  const credential=await env.DB.prepare('SELECT password_hash,password_salt,iterations FROM admin_station_credentials WHERE station_id=?')
    .bind('station-jungbu').first()
  assert.ok(credential.password_hash!==password && credential.password_salt!==password && credential.iterations>=600000)
  assert.notEqual(credential.password_hash,initialProof)
  assert.deepEqual(await (await api('/api/admin/password',{jwtToken:jwt})).json(),{salt:initialSalt,iterations:passwordIterations})
  const wrongProof=await proof(wrongPassword,initialSalt)

  for(let attempt=0;attempt<5;attempt++)
    assert.equal((await api('/api/staff-auth/login',{method:'POST',body:{stationId:'station-jungbu',proof:wrongProof}})).status,401)
  assert.equal((await api('/api/staff-auth/login',{method:'POST',body:{stationId:'station-jungbu',proof:initialProof}})).status,429)
  const concurrent=await Promise.all(Array.from({length:8},()=>api('/api/staff-auth/login',{
    method:'POST',body:{stationId:'station-jungbu',proof:wrongProof},ip:'203.0.113.14'})))
  assert.equal(concurrent.filter(item=>item.status===401).length,5)
  assert.equal(concurrent.filter(item=>item.status===429).length,3)

  const logged=await api('/api/staff-auth/login',{method:'POST',body:{stationId:'station-jungbu',proof:initialProof},ip:'203.0.113.11'})
  assert.equal(logged.status,200,await logged.clone().text())
  const setCookie=logged.headers.get('Set-Cookie')
  assert.match(setCookie,/^__Host-rescue-admin=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict/)
  const cookie=setCookie.split(';')[0]
  const session=await (await api('/api/admin/session',{cookie})).json()
  assert.equal(session.authMethod,'shared')
  assert.equal(session.stationId,'station-jungbu')
  assert.ok(!Object.hasOwn(session,'sessionHash'))
  assert.equal((await api('/api/admin/equipment',{cookie})).status,200)
  assert.equal((await api('/api/admin/equipment')).status,401)
  assert.equal((await api('/api/admin/files')).status,401)
  assert.equal((await api('/api/admin/equipment/test/files/draft-cover')).status,401)
  assert.equal((await api('/api/admin/equipment/test/files/draft-cover',{cookie})).status,200)
  const nextSalt=makePasswordSalt()
  const nextProof=await proof(nextPassword,nextSalt)
  assert.equal((await api('/api/admin/password',{method:'POST',cookie,body:{currentProof:initialProof,newProof:nextProof,newSalt:nextSalt},csrf:false})).status,403)

  const recovered=await api('/admin/access',{jwtToken:jwt})
  assert.equal(recovered.status,303)
  const accessCookie=recovered.headers.get('Set-Cookie').split(';')[0]
  assert.equal((await (await api('/api/admin/session',{cookie:accessCookie})).json()).authMethod,'access-session')

  const changed=await api('/api/admin/password',{method:'POST',cookie,body:{currentProof:initialProof,newProof:nextProof,newSalt:nextSalt}})
  assert.equal(changed.status,200,await changed.clone().text())
  assert.match(changed.headers.get('Set-Cookie'),/Max-Age=0/)
  assert.equal((await api('/api/admin/session',{cookie})).status,401)
  assert.equal((await api('/api/admin/session',{cookie:accessCookie})).status,200)
  assert.equal((await api('/api/staff-auth/login',{method:'POST',body:{stationId:'station-jungbu',proof:initialProof},ip:'203.0.113.12'})).status,401)
  const again=await api('/api/staff-auth/login',{method:'POST',body:{stationId:'station-jungbu',proof:nextProof},ip:'203.0.113.13'})
  assert.equal(again.status,200)
  const againCookie=again.headers.get('Set-Cookie').split(';')[0]
  const mixedLogout=await api('/api/admin/logout',{method:'POST',cookie:againCookie,jwtToken:jwt})
  assert.equal(mixedLogout.status,200)
  assert.equal((await mixedLogout.json()).location,'/cdn-cgi/access/logout')
  assert.equal((await api('/api/admin/session',{cookie:againCookie})).status,401)
  const resetSalt=makePasswordSalt()
  const resetProof=await proof(resetPassword,resetSalt)
  const reset=await api('/api/admin/password',{method:'POST',cookie:accessCookie,
    body:{currentProof:'',newProof:resetProof,newSalt:resetSalt}})
  assert.equal(reset.status,200)
  assert.equal((await api('/api/admin/session',{cookie:againCookie})).status,401)
  assert.equal((await api('/api/admin/session',{cookie:accessCookie})).status,200)
  const bye=await api('/api/admin/logout',{method:'POST',cookie:accessCookie})
  assert.equal(bye.status,200)
  assert.equal((await api('/api/admin/session',{cookie:accessCookie})).status,401)
  const sharedAgain=await api('/api/staff-auth/login',{method:'POST',body:{stationId:'station-jungbu',proof:resetProof},ip:'203.0.113.15'})
  assert.equal(sharedAgain.status,200)
  const sharedCookie=sharedAgain.headers.get('Set-Cookie').split(';')[0]
  assert.equal((await api('/api/admin/logout',{method:'POST',cookie:sharedCookie})).status,200)
  assert.equal((await api('/api/admin/session',{cookie:sharedCookie})).status,401)

  const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,
    args:['--no-sandbox','--disable-dev-shm-usage','--no-proxy-server']})
  t.after(()=>browser.close())
  for(const width of [390,1440]) for(const theme of ['light','dark']) {
    const page=await browser.newPage()
    try {
      await page.setViewport({width,height:850})
      await page.goto(origin+'/staff-login')
      await page.evaluate(value=>{document.documentElement.dataset.theme=value},theme)
      await page.waitForSelector('.staff-login select:not(:disabled)')
      assert.equal(await page.$eval('.staff-login h1',element=>element.textContent),'관리자 로그인')
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px ${theme} 가로 넘침`)
      assert.equal(await page.$eval('.staff-login input',element=>element.getBoundingClientRect().height>=44),true)
    } finally {await page.close()}
  }
  const loginPage=await browser.newPage()
  try {
    let sentProof=false
    loginPage.on('request',request=>{
      if(!request.url().endsWith('/api/staff-auth/login'))return
      const body=request.postData()??''
      assert.equal(body.includes(resetPassword),false,'원문 비밀번호가 Worker에 전송되면 안 된다')
      sentProof=Boolean(JSON.parse(body).proof)
    })
    await loginPage.goto(origin+'/staff-login')
    await loginPage.waitForSelector('.staff-login select:not(:disabled)')
    await loginPage.waitForSelector('.staff-login input[type=password]')
    await loginPage.type('.staff-login input[type=password]',resetPassword)
    await loginPage.waitForSelector('.staff-login button:not(:disabled)')
    const loginResponse=loginPage.waitForResponse(response=>response.url().endsWith('/api/staff-auth/login'),{timeout:30000})
    await loginPage.click('.staff-login button')
    const response=await loginResponse
    assert.equal(response.status(),200,'브라우저 공용 로그인 응답 상태')
    await loginPage.waitForFunction(()=>location.pathname==='/admin',{timeout:30000})
    const browserSession=await loginPage.evaluate(async()=>{
      const response=await fetch('/api/admin/session',{cache:'no-store'})
      return {status:response.status,data:response.ok?await response.json():null}
    })
    assert.equal(browserSession.status,200)
    assert.equal(browserSession.data.authMethod,'shared')
    assert.equal(sentProof,true)
  } finally {await loginPage.close()}
})
