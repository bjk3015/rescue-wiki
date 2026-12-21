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
      console.log(name,pages.length,pages.map(x=>x.trim().length))
    } finally { await page.close() }
  }
} finally {await browser.close()}
