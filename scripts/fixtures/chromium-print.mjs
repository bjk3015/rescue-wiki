import process from 'node:process'
import console from 'node:console'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Buffer } from 'node:buffer'
import puppeteer from 'puppeteer-core'
import { printOptions, printReadiness } from '../../shared/print-options.ts'

export async function startChromiumPrint() {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--no-proxy-server'],
  })
  const context = await browser.createBrowserContext()
  let beforePrint
  const server = createServer(async (request, response) => {
    if (request.method !== 'POST') { response.writeHead(405).end(); return }
    let page
    try {
      const body = []
      let size = 0
      for await (const chunk of request) {
        size += chunk.length
        if (size > 22 * 1024 ** 2) { response.writeHead(413).end(); return }
        body.push(chunk)
      }
      const { html, footer } = JSON.parse(Buffer.concat(body).toString())
      await beforePrint?.()
      page = await context.newPage()
      await page.setJavaScriptEnabled(false)
      await page.setRequestInterception(true)
      page.on('request', (event) => void (event.url().startsWith('data:') ? event.continue() : event.abort()).catch(() => {}))
      await page.setContent(html, { waitUntil: 'load', timeout: 12_000 })
      if (!await page.evaluate(printReadiness)) throw new Error('Print font unavailable')
      const data = await page.pdf({ ...printOptions, footerTemplate: footer })
      response.writeHead(200, { 'Content-Type': 'application/pdf' }).end(Buffer.from(data))
    } catch (error) {
      if (!error?.fixtureFailure) console.error('Local Chromium print failed', error)
      response.writeHead(500).end()
    } finally { await page?.close() }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    browser, url: `http://127.0.0.1:${server.address().port}`,
    control(callback) { beforePrint = callback },
    async close() { server.closeAllConnections(); server.close(); await browser.close() },
  }
}
