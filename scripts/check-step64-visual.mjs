/* global document, getComputedStyle */
import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import {Buffer} from 'node:buffer'
import {createHash} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {URL} from 'node:url'
import puppeteer from 'puppeteer-core'
import {encode,decode} from 'fast-png'
import {startAdminHarness} from './fixtures/admin-harness.mjs'
import {seedPublicEquipment} from './fixtures/public-equipment.mjs'

test('세로사진 전체와 메인 카드·관리자 입력 간격을 실제 화면 픽셀로 확인한다',async()=>{
 const {url,env,token,close}=await startAdminHarness()
 const width=180,height=540,data=new Uint8Array(width*height*4)
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*width+x)*4;data[at]=y<108?240:35;data[at+1]=y>=108&&y<432?170:35;data[at+2]=y>=432?230:35;data[at+3]=255}
 const portrait=Buffer.from(encode({width,height,data}))
 const browser=await puppeteer.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-proxy-server']})
 try{
  await seedPublicEquipment(env)
  const key='fixtures/private/cover',hash=createHash('sha256').update(portrait).digest('hex')
  await env.FILES.put(key,portrait)
  await env.DB.prepare('UPDATE assets SET size_bytes=?,sha256=? WHERE id=?').bind(portrait.length,hash,'cover').run()
  const page=await browser.newPage()
  await page.setCookie({name:'rescue-local-access',value:token(),url:url.origin})
  const output=process.env.STEP64_SCREENSHOTS
  if(output)await mkdir(output,{recursive:true})
  for(const screen of [390,1440])for(const dark of [false,true]){
   await page.setViewport({width:screen,height:900,deviceScaleFactor:1})
   await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:dark?'dark':'light'}])
   await page.goto(new URL('/',url).href)
   await page.waitForSelector('.insight-banner')
   const cards=await page.evaluate(()=>{const category=getComputedStyle(document.querySelector('.category-card')),insight=getComputedStyle(document.querySelector('.insight-banner'));return {radius:[category.borderTopLeftRadius,insight.borderTopLeftRadius],right:[category.borderRightWidth,insight.borderRightWidth],bottom:[category.borderBottomWidth,insight.borderBottomWidth],padding:[category.paddingTop,insight.paddingTop]}})
   assert.deepEqual(cards.radius.slice(1),cards.radius.slice(0,1));assert.equal(cards.right[0],cards.right[1]);assert.equal(cards.bottom[0],cards.bottom[1]);assert.equal(cards.padding[0],cards.padding[1])
   for(const [path,selector] of [['/search?q=검증용','.equipment-link .equipment-photo:has(img)'],['/equipment/fixture-equipment','.equipment-basic .equipment-photo']]){
    await page.goto(new URL(path,url).href)
    const frame=await page.waitForSelector(selector)
    if(output)await frame.screenshot({path:join(output,`frame-${path.includes('search')?'list':'detail'}-${screen}-${dark?'dark':'light'}.png`)})
    const pixels=decode(await frame.screenshot())
    const channels=pixels.data.length/(pixels.width*pixels.height)
    const sample=y=>{const at=(y*pixels.width+Math.floor(pixels.width/2))*channels;return [...pixels.data.slice(at,at+3)]}
    const top=sample(Math.max(3,Math.floor(pixels.height*.06))),bottom=sample(Math.min(pixels.height-4,Math.floor(pixels.height*.94)))
    assert.ok(top[0]>top[2]+100,`세로사진 윗부분이 잘렸습니다: ${screen}/${dark}/${path}/${top}/${JSON.stringify(await page.$eval(selector,element=>{const img=element.querySelector('img'),button=element.querySelector('button');return {outer:element.getBoundingClientRect().toJSON(),button:button?.getBoundingClientRect().toJSON(),img:img?.getBoundingClientRect().toJSON(),fit:getComputedStyle(img).objectFit,complete:img.complete,natural:[img.naturalWidth,img.naturalHeight]}}))}`)
    assert.ok(bottom[2]>bottom[0]+100,`세로사진 아랫부분이 잘렸습니다: ${screen}/${dark}/${path}/${bottom}`)
    const size=await page.$eval(selector,element=>{const image=element.querySelector('img'),box=element.getBoundingClientRect();return {ratio:box.width/box.height,natural:[image.naturalWidth,image.naturalHeight],fit:getComputedStyle(image).objectFit}})
    assert.ok(size.ratio>1.6&&size.ratio<1.9,JSON.stringify(size));assert.deepEqual(size.natural,[180,540]);assert.equal(size.fit,'contain')
    if(output)await page.screenshot({path:join(output,`${path.includes('search')?'list':'detail'}-${screen}-${dark?'dark':'light'}.png`),fullPage:true})
   }
   await page.goto(new URL('/admin/measurements/projects',url).href)
   await page.waitForSelector('.device-form-grid label')
   const gap=await page.$eval('.device-form-grid label',element=>({display:getComputedStyle(element).display,gap:parseFloat(getComputedStyle(element).rowGap)}))
   assert.equal(gap.display,'grid');assert.ok(gap.gap>=10,JSON.stringify(gap))
   if(output)await page.screenshot({path:join(output,`admin-${screen}-${dark?'dark':'light'}.png`),fullPage:true})
  }
 }finally{await browser.close();await close()}
})
