import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { URL } from 'node:url'
import process from 'node:process'
import console from 'node:console'
import puppeteer from 'puppeteer-core'
const layoutSource = await readFile(new URL('../worker/print-layout.ts', import.meta.url), 'utf8')
const printCss = layoutSource.match(/export const printCss = `([\s\S]*?)`/)[1]
import { printOptions, printReadiness } from '../shared/print-options.ts'

const output = process.env.PDF_PAGINATION_OUTPUT
const font = (await readFile('dist/client/pdf-assets/print.woff2')).toString('base64')
const browser = await puppeteer.launch({ executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium', headless:true,
  args:['--no-sandbox','--disable-dev-shm-usage','--no-proxy-server'] })
try {
  if (output) await mkdir(output,{recursive:true})
  const cases = {
    short: `<section class="print-item"><h3>짧은 항목 제목</h3><p>짧은 본문 확인</p></section>`,
    mixed: Array.from({length:6},(_,i)=>`<section class="print-item"><h3>항목 ${i+1} 제목</h3>${Array.from({length:i===2?20:5},(_,j)=>`<p>항목 ${i+1} 문단 ${j+1} 확인. 긴 문단과 짧은 문단이 순서대로 이어집니다.</p>`).join('')}</section>`).join(''),
    table: `<section class="print-item"><h3>긴 표 제목</h3><table><thead><tr><th>번호</th><th>내용</th></tr></thead><tbody>${Array.from({length:52},(_,i)=>`<tr><td>행 ${i+1}</td><td>행 ${i+1} 내용 확인</td></tr>`).join('')}</tbody></table></section>`,
    portrait: `<section class="print-item"><h3>세로사진 제목</h3><figure><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='800'%3E%3Crect width='200' height='800' fill='%23008275'/%3E%3C/svg%3E"><figcaption>세로사진 설명</figcaption></figure><p>사진 뒤 본문 확인</p></section>`,
    sectioned: `<section class="equipment-first-page"><h2>장비 기본정보</h2><figure class="cover"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='800'%3E%3Crect width='200' height='800' fill='%23008275'/%3E%3C/svg%3E"><figcaption>세로 대표사진</figcaption></figure><p>분류 시험장비</p><h2>장비 제원</h2><table><tbody>${Array.from({length:18},(_,i)=>`<tr><th>제원 ${i+1}</th><td>값 ${i+1}</td></tr>`).join('')}</tbody></table></section>${['사용방법','점검 및 정비방법','주의사항'].map(title=>`<section class="pdf-section"><h2>${title}</h2><section class="print-item"><h3>${title} 항목</h3><p>${title} 본문</p></section></section>`).join('')}`,
  }
  for (const [name,body] of Object.entries(cases)) {
    const page=await browser.newPage()
    try {
      await page.setContent(`<html lang="ko"><style>@font-face{font-family:Pretendard;src:url(data:font/woff2;base64,${font}) format('woff2')}${printCss}</style><body><header><h1>페이지 나눔 시험</h1></header>${body}</body></html>`)
      assert.equal(await page.evaluate(printReadiness),true)
      const pdf=await page.pdf({...printOptions,footerTemplate:'<span></span>'})
      const path=join(output||'/tmp',`pagination-${name}.pdf`)
      await writeFile(path,pdf)
      const pages=execFileSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'}).split('\f').filter(x=>x.trim())
      assert.ok(pages.length>=1 && pages.every(x=>x.trim().length>8),`${name}: 빈 페이지`)
      if(name==='mixed') for(let i=1;i<=6;i++) assert.equal(pages.join('\n').split(`항목 ${i} 제목`).length-1,1)
      if(name==='table') for(let i=1;i<=52;i++) assert.equal(pages.join('\n').split(new RegExp(`행\\s*${i}\\s+내용 확인`)).length-1,1)
      if(name==='portrait') assert.ok(pages.join('\n').includes('세로사진 설명') && pages.join('\n').includes('사진 뒤 본문 확인'))
      if(name==='sectioned') {
        assert.equal(pages.length,4,'기본정보와 세 구역이 각각 한 쪽이어야 합니다.')
        assert.ok(pages[0].includes('장비 기본정보') && pages[0].includes('장비 제원') && pages[0].includes('제원 18'))
        for(const [index,title] of ['사용방법','점검 및 정비방법','주의사항'].entries())
          assert.ok(pages[index+1].includes(title) && pages[index+1].includes(`${title} 본문`))
        const cover=await page.$eval('.cover img',image=>({fit:image.ownerDocument.defaultView.getComputedStyle(image).objectFit,
          position:image.ownerDocument.defaultView.getComputedStyle(image).objectPosition,naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight}))
        assert.equal(cover.fit,'contain')
        assert.equal(cover.position,'50% 50%')
        assert.ok(cover.naturalHeight>cover.naturalWidth,'세로 대표사진 시험')
      }
      console.log(name,pages.length,pages.map(x=>x.trim().length))
    } finally { await page.close() }
  }
} finally {await browser.close()}
