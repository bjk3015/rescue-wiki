import { printOptions, printReadiness } from '../shared/print-options'
import { launch } from '@cloudflare/puppeteer'

export interface PrintInput { html: string; footer: string }
export type PrintPage = (input: PrintInput) => Promise<Uint8Array<ArrayBuffer>>
export type WithPrinter = <T>(browser: Fetcher | undefined, operation: (print: PrintPage) => Promise<T>, usage: (ms: number) => void) => Promise<T>

export const browserPrint: WithPrinter = async (binding, operation, usage) => {
  if (!binding) throw new Error('PDF 생성 서비스 설정을 확인하세요.')
  const started = Date.now()
  const browser = await launch(binding, { guardrails: { allowedDomains: [] } })
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const page = await browser.newPage()
    await page.setJavaScriptEnabled(false)
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      void (request.url().startsWith('data:') ? request.continue() : request.abort()).catch(() => {})
    })
    return await Promise.race([
      operation(async ({ html, footer }) => {
        await page.setContent(html, { waitUntil: 'load', timeout: 12_000 })
        const ready = await page.evaluate(printReadiness)
        if (!ready) throw new Error('인쇄 글꼴을 불러올 수 없습니다.')
        return new Uint8Array(await page.pdf({ ...printOptions, footerTemplate: footer }))
      }),
      new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('PDF 브라우저 처리 시간이 초과되었습니다.')), 50_000) }),
    ])
  } finally {
    clearTimeout(timeout)
    try { await browser.close() } finally { usage(Date.now() - started) }
  }
}
