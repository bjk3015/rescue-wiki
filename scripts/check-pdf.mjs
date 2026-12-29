/* global document, window, MutationObserver, structuredClone */
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { URL, URLSearchParams } from 'node:url'
import { PDFDocument, PageSizes } from 'pdf-lib'
import { decode } from 'fast-png'
import jsQR from 'jsqr'
import { startAdminHarness } from './fixtures/admin-harness.mjs'
import { startChromiumPrint } from './fixtures/chromium-print.mjs'
import { photo, pdf } from './fixtures/public-equipment.mjs'

const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const cell = (type, text) => ({ type, content: [paragraph(text)] })
const reportDir = process.env.PDF_SCREENSHOTS
const output = (base, file) => join(base, `pdf-step38-${file}`)
const aria = (name) => `::-p-aria(${name})`

function documentFixture(imageId) {
  return { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '한글 문서 출력 검증' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '한글 글꼴 및 강조를 확인합니다.', marks: [
      { type: 'bold' }, { type: 'textStyle', attrs: { color: '#008275' } }, { type: 'highlight', attrs: { color: '#fff0a0' } },
    ] }, { type: 'footnote', attrs: { anchorId: 'first-anchor' } }] },
    ...(imageId ? [{ type: 'image', attrs: { assetId: imageId, alt: '본문 사진 예시' } }] : []),
    { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('예시 목록 첫 항목')] }, { type: 'listItem', content: [paragraph('예시 목록 둘째 항목')] }] },
    { type: 'table', content: [{ type: 'tableRow', content: [cell('tableHeader', '표의 항목'), cell('tableHeader', '검증 값')] },
      ...Array.from({ length: 27 }, (_, index) => ({ type: 'tableRow', content: [cell('tableCell', `표 행 ${index + 1}`), cell('tableCell', '인쇄 페이지 분할 확인')] }))] },
    ...Array.from({ length: 14 }, (_, index) => paragraph(`한글 검색 예시 ${index + 1}. PDF에서 긴 문서를 페이지 단위로 확인합니다.`)),
    { type: 'paragraph', content: [{ type: 'text', text: '공통 참고자료 예시' }, { type: 'footnote', attrs: { anchorId: 'second-anchor' } }] },
  ] }
}

async function inspectOutput(bytes, name, temporary, slug, combined = false) {
  const path = output(temporary, `${name}.pdf`)
  await writeFile(path, bytes)
  const doc = await PDFDocument.load(bytes)
  assert.ok(doc.getPageCount() > 1)
  for (const page of doc.getPages()) {
    assert.ok(Math.abs(page.getWidth() - PageSizes.A4[0]) < 1)
    assert.ok(Math.abs(page.getHeight() - PageSizes.A4[1]) < 1)
  }
  const text = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' })
  for (const required of ['구조위키 · 구조정보 공유 플랫폼', '한글 문서 출력 검증', '표 행 27', '본문 사진 예시', '검증용 QR 주소', '공통 참고자료 검증', slug]) {
    assert.ok(text.replace(/\s+/g, ' ').includes(required), `PDF 내용 누락 ${required}`)
  }
  assert.match(text, /1\s*\/\s*\d+/)
  if (combined) {
    for (const required of ['장비 기본정보', '장비 제원', '영상 검증', '관련 PDF 검증', '가로형 첨부 검증', '출처 및 참고자료']) assert.ok(text.includes(required), required)
    const pages = text.split('\f')
    assert.ok(pages[0].includes('장비 기본정보') && pages[0].includes('장비 제원') && pages[0].includes('검증 항목'), '기본정보와 제원은 첫 쪽에 함께 있어야 합니다.')
    assert.ok(!pages[0].includes('사용방법'), '사용방법은 새 쪽에서 시작해야 합니다.')
    const sectionPages = ['사용방법', '점검 및 정비방법', '주의사항'].map(title => pages.findIndex(page => page.includes(title)))
    assert.ok(sectionPages[0] > 0 && sectionPages[1] > sectionPages[0] && sectionPages[2] > sectionPages[1], '구역별 새 쪽 순서')
    assert.ok(sectionPages.every(index => pages[index].trim().length > 20), '구역별 빈 쪽 방지')
    const originalPage = pages.findIndex(page => page.includes('관련 PDF 검증') && page.includes('관련 자료'))
    assert.ok(originalPage >= 0, '첫 첨부 PDF 제목 페이지를 찾을 수 없습니다.')
    const originalStem = output(temporary, 'attachment-first')
    execFileSync('pdftoppm', ['-f', String(originalPage + 1), '-l', String(originalPage + 1), '-r', '72', '-singlefile', '-png', path, originalStem])
    const raster = decode(await readFile(originalStem + '.png'))
    let ink = 0
    for (let y = Math.floor(raster.height * .28); y < Math.floor(raster.height * .75); y++)
      for (let x = Math.floor(raster.width * .15); x < Math.floor(raster.width * .85); x++) {
        const pixel = (y * raster.width + x) * raster.channels
        if (raster.data[pixel] < 180 && raster.data[pixel + 1] < 180 && raster.data[pixel + 2] < 180) ink++
      }
    assert.ok(ink > 10, '첫 첨부 PDF의 영상 내용이 제목 아래에 있어야 합니다.')
    const first = pages.find(page => page.includes('가로형 첨부 검증') && page.includes('LANDSCAPE FIRST'))
    assert.ok(first, '가로형 PDF 첫 쪽과 제목이 같은 페이지에 있어야 합니다.')
    assert.ok(pages.some(page => page.includes('LANDSCAPE SECOND') && !page.includes('가로형 첨부 검증')),
      '두 번째 첨부 페이지는 제목 없이 이어져야 합니다.')
  }
  const stem = output(temporary, name)
  execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '156', '-singlefile', '-png', path, stem])
  const bitmap = decode(await readFile(stem + '.png'))
  const cropWidth = Math.floor(bitmap.width * 0.2)
  const cropHeight = Math.floor(bitmap.height * 0.1)
  const rgba = new Uint8ClampedArray(cropWidth * cropHeight * 4)
  for (let y = 0; y < cropHeight; y++) {
    for (let x = 0; x < cropWidth; x++) {
      const source = ((bitmap.height - cropHeight + y) * bitmap.width + x) * bitmap.channels
      const target = (y * cropWidth + x) * 4
      rgba.set(bitmap.data.subarray(source, source + 3), target)
      rgba[target + 3] = 255
    }
  }
  assert.equal(jsQR(rgba, cropWidth, cropHeight)?.data, `https://rescue-wiki.example/equipment/${slug}`)
  if (reportDir) {
    await copyFile(path, output(reportDir, `${name}.pdf`))
    await copyFile(stem + '.png', output(reportDir, `${name}.png`))
  }
}

test('실제 Chromium PDF 출력, 자료 버전, 게시 충돌 및 PC·모바일 뷰어', { timeout: 160_000 }, async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), 'rescue-pdf-'))
  t.after(() => rm(temporary, { recursive: true, force: true }))
  if (reportDir) await mkdir(reportDir, { recursive: true })
  const print = await startChromiumPrint()
  t.after(() => print.close())
  const { harness, env, token, url, close } = await startAdminHarness({ printUrl: print.url })
  t.after(close)
  const origin = new URL(url).origin
  const root = '/api/admin'
  const jwt = token()
  const api = async (path, status = 200, { body, method = 'GET', headers = {}, auth = true } = {}) => {
    const change = method !== 'GET' && method !== 'HEAD'
    const response = await harness.fetch(path, { method, body: body && !(body instanceof Uint8Array) ? JSON.stringify(body) : body,
      headers: { ...(auth ? { 'Cf-Access-Jwt-Assertion': jwt } : {}),
        ...(change ? { Origin: origin, 'X-Rescue-CSRF': '1', 'Content-Type': 'application/json' } : {}), ...headers } })
    assert.equal(response.status, status, `${method} ${path}: ${response.status === status ? '' : await response.clone().text() + JSON.stringify(harness.getLogs().slice(-3))}`)
    return response
  }
  const change = (path, status, body, method = 'POST') => api(path, status, { method, body }).then((response) => response.json())
  const get = (path) => api(path).then((response) => response.json())
  const latest = (id) => get(`${root}/equipment/${id}`)
  const upload = async (base, entry, name, kind, body, mime) => {
    const params = new URLSearchParams({ revisionId: entry.revisionId, editVersion: entry.editVersion, kind, name })
    return (await (await api(base + '/files?' + params, 201, { method: 'POST', headers: { 'Content-Type': mime }, body })).json()).id
  }
  const replaceReference = async (id, title, body, base) => {
    const path = `${root}/references${id ? `/${id}` : ''}`
    const fields = { title, source: '격리된 검증용 자료', description: '장비 운용 정보가 없는 샘플 PDF', note: '버전 검증', name: '검증.pdf', base }
    return api(path, 201, { method: id ? 'PUT' : 'POST', body,
      headers: { 'Content-Type': 'application/pdf', 'X-Rescue-Reference': encodeURIComponent(JSON.stringify(fields)) } }).then((response) => response.json())
  }
  const reference = await replaceReference(null, '공통 참고자료 검증', pdf)
  const refAdmin = `${root}/references/${reference.id}`
  const refPublic = `/api/references/${reference.id}`
  await api(refPublic + '/pdf', 404, { auth: false, headers: { Range: 'bytes=0-15' } })
  await change(refAdmin + '/approve', 200, { versionId: reference.versionId, publishedId: null })
  assert.equal((await get(refPublic)).title, '공통 참고자료 검증')

  const unsafe = await PDFDocument.create()
  unsafe.addPage()
  unsafe.addJavaScript('scripting-flag', 'void 0')
  await api(`${root}/references?title=validation&name=probe.pdf`, 422, { method: 'POST', body: await unsafe.save(), headers: { 'Content-Type': 'application/pdf' } })
  const oversized = await PDFDocument.create()
  for (let index = 0; index < 161; index++) oversized.addPage()
  await api(`${root}/references?title=validation&name=probe.pdf`, 422, { method: 'POST', body: await oversized.save(), headers: { 'Content-Type': 'application/pdf' } })

  const basic = { name: 'PDF 검증용 장비', manufacturer: '테스트 제작사', model: '검증 모델', categoryId: 1, serviceLife: 5, note: null, aliases: [] }
  const created = await change(root + '/equipment', 201, basic)
  const base = `${root}/equipment/${created.id}`
  const initial = await latest(created.id)
  const cover = await upload(base, initial, '검증용 대표.png', 'cover', photo, 'image/png')
  const inline = await upload(base, initial, '검증용 본문.png', 'inline_image', photo, 'image/png')
  const original = await upload(base, initial, '원본 검증.pdf', 'uploaded_pdf', pdf, 'application/pdf')
  const landscape = await PDFDocument.create()
  landscape.addPage([PageSizes.A4[1],PageSizes.A4[0]]).drawText('LANDSCAPE FIRST',{x:100,y:300,size:20})
  landscape.addPage([PageSizes.A4[1],PageSizes.A4[0]]).drawText('LANDSCAPE SECOND',{x:100,y:300,size:20})
  const landscapeBytes = await landscape.save()
  const landscapeFile = await upload(base, initial, '가로형 검증.pdf', 'uploaded_pdf', landscapeBytes, 'application/pdf')
  const notes = ['first-anchor', 'second-anchor'].map((anchor) => ({ anchor, referenceId: reference.id }))
  const usage = { key: 'print-usage', section: 'usage', title: '개별 PDF 검증', source: '출처 검증', description: null, mode: 'web',
    document: documentFixture(inline), schemaVersion: 1, fileId: null, footnotes: notes }
  const maintenance = { ...usage, key: 'print-maintenance', section: 'maintenance', title: '점검 검증', source: null,
    document: { type: 'doc', content: [paragraph('점검 및 정비방법은 새 쪽에서 시작합니다.')] }, footnotes: [] }
  const precautions = { ...usage, key: 'print-precautions', section: 'precautions', title: '주의 검증', source: null,
    document: { type: 'doc', content: [paragraph('주의사항은 새 쪽에서 시작합니다.')] }, footnotes: [] }
  const related = { key: 'print-related', section: 'related', title: '관련 PDF 검증', source: '원본 자료', description: null,
    mode: 'upload', document: null, schemaVersion: null, fileId: original, footnotes: [] }
  const relatedLandscape = { ...related, key: 'print-related-landscape', title: '가로형 첨부 검증', fileId: landscapeFile }
  const content = { coverId: cover, specs: [{ label: '검증 항목', value: '예시 값' }], documents: [usage, maintenance, precautions, related, relatedLandscape],
    videos: [{ title: '영상 검증', source: 'YouTube', description: '원본 링크 예시', url: 'https://www.youtube.com/watch?v=example_123' }] }
  const draft = { ...initial, ...await change(base, 200, { ...basic, ...initial, content }, 'PUT') }
  const expected = { revisionId: draft.revisionId, editVersion: draft.editVersion, publicationId: null }
  await api(`/api/files/${original}`, 404, { auth: false, headers: { Range: 'bytes=0-7' } })
  await api(base + '/publish', 401, { method: 'POST', body: expected, auth: false })
  const range = await api(base + '/files/' + original, 206, { headers: { Range: 'bytes=0-7' } })
  assert.equal(range.headers.get('content-range'), `bytes 0-7/${pdf.length}`)
  assert.equal(range.headers.get('accept-ranges'), 'bytes')
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), pdf.subarray(0, 8))
  assert.equal((await api(base + '/files/' + original, 416, { headers: { Range: 'bytes=99999-' } })).headers.get('content-range'), `bytes */${pdf.length}`)
  assert.deepEqual(Buffer.from(await (await api(base + '/files/' + original)).arrayBuffer()), pdf)
  assert.deepEqual(Buffer.from(await (await api(base + '/files/' + landscapeFile)).arrayBuffer()), Buffer.from(landscapeBytes))
  await api(base + '/files/' + original, 401, { headers: { Range: 'bytes=-8' }, auth: false })

  const ui = await print.browser.newPage()
  ui.setDefaultTimeout(10_000)
  await ui.setViewport({ width: 1440, height: 1040 })
  await ui.setCookie({ name: 'rescue-local-access', value: jwt, url: origin, httpOnly: true, sameSite: 'Strict' })
  const shot = async (page, name) => { if (reportDir) await page.screenshot({ path: output(reportDir, name + '.png') }) }
  await ui.goto(`${origin}/admin/materials`)
  await ui.locator(aria('수정 및 이력')).click()
  await ui.waitForSelector('[aria-label="참고자료 상세"] .document-actions')
  await shot(ui, 'reference-management')
  await ui.goto(`${origin}/admin/equipment/${created.id}`)
  await ui.locator(aria('사용방법')).click()
  await ui.locator(aria('각주 삽입·편집')).click()
  await ui.waitForSelector('.content-editable sup[data-footnote="2"]')
  await ui.locator(aria('공통 참고자료 검색')).fill('공통')
  await ui.waitForSelector(`select option[value="${reference.id}"]`)
  await shot(ui, 'footnote-editor')

  const cooldown = () => env.DB.prepare("UPDATE pdf_generation_jobs SET started_at=started_at-22000 WHERE state<>'running'").run()
  let release
  let entered
  const printerEntered = new Promise((resolve) => { entered = resolve })
  const blocked = new Promise((resolve) => { release = resolve })
  print.control(async () => { entered(); await blocked })
  const first = change(base + '/pdf', 200, expected)
  // Poll the persisted job so a Worker error is reported without waiting for the print hook.
  await Promise.race([printerEntered, first.then(() => { throw new Error('Print job ended before Chromium started') })])
  try {
    const running = await change(base + '/pdf', 200, expected)
    assert.equal(running.state, 'running')
    await ui.goto(`${origin}/admin/equipment/${created.id}`)
    await ui.waitForFunction(() => document.querySelector('.publishing-panel')?.textContent.includes('생성하고 검증하는 중'))
    await ui.$eval('.publishing-panel', (node) => node.scrollIntoView({ block: 'center' }))
    await shot(ui, 'generation')
  } finally { release() }
  const review = await first
  print.control(undefined)
  assert.equal(review.state, 'ready')
  assert.equal(review.files.length, 1)
  const combined = review.files.find((file) => file.combined)
  for (const file of review.files) {
    const bytes = new Uint8Array(await (await api(base + '/files/' + file.id)).arrayBuffer())
    const db = await env.DB.prepare('SELECT page_count, job_id FROM pdf_generated_files WHERE asset_id=?').bind(file.id).first()
    assert.equal(db.job_id, review.id)
    assert.equal(db.page_count, file.pages)
    await inspectOutput(bytes, file.combined ? 'combined' : 'individual', temporary, created.slug, Boolean(file.combined))
    await api(`/api/files/${file.id}`, 404, { auth: false, headers: { Range: 'bytes=0-7' } })
  }
  assert.equal((await change(base + '/pdf', 200, expected)).id, review.id)
  const versionSql = env.DB.prepare('UPDATE pdf_generation_jobs SET layout_version=? WHERE id=?')
  assert.equal(await env.DB.prepare('SELECT layout_version FROM pdf_generation_jobs WHERE id=?').bind(review.id).first('layout_version'),5)
  await versionSql.bind(1,review.id).run()
  try {
    assert.equal((await get(base + '/pdf')).state,'stale')
    await api(base + '/files/' + combined.id)
  } finally {
    await versionSql.bind(5,review.id).run()
  }
  await get(base + '/preview?review=' + review.id)
  await ui.waitForSelector('.publishing-panel')
  await ui.$eval('.publishing-panel', (node) => node.scrollIntoView({ block: 'center' }))
  await shot(ui, 'publishing-review')
  // A regenerated or missing attachment must invalidate even a same-version preview token.
  await env.DB.prepare("UPDATE pdf_generation_jobs SET combined_asset_id=NULL WHERE id=?").bind(review.id).run()
  try {
    await api(base + '/preview?review=' + review.id, 409)
  } finally {
    await env.DB.prepare("UPDATE pdf_generation_jobs SET combined_asset_id=? WHERE id=?").bind(combined.id,review.id).run()
  }
  const submit = { ...expected, reviewId: review.id }
  const competing = await Promise.all([200, 200].map(() => harness.fetch(base + '/publish', { method: 'POST',
    headers: { Origin: origin, 'X-Rescue-CSRF': '1', 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': jwt }, body: JSON.stringify(submit) })))
  assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409])
  const publicDetail = '/api/equipment/' + created.slug
  assert.equal((await get(publicDetail)).combinedId, combined.id)
  const publicPartial = await api(`/api/files/${original}`, 206, { headers: { Range: 'bytes=-11' }, auth: false })
  assert.deepEqual(Buffer.from(await publicPartial.arrayBuffer()), pdf.subarray(-11))
  assert.deepEqual(Buffer.from(await (await api(`/api/files/${original}`)).arrayBuffer()), pdf)

  async function viewer(page, mobile) {
    await page.goto(`${origin}/equipment/${created.slug}`)
    await page.waitForSelector('.equipment-article')
    if (!mobile) await shot(page, 'published-detail')
    await page.locator(aria('전체 장비정보 PDF 열람')).click()
    await page.waitForSelector('.pdf-sheet:not([hidden]) canvas')
    const areaHeight = await page.$eval('.pdf-scroll', (area) => area.clientHeight)
    await page.locator(aria('다음 페이지')).click()
    await page.waitForSelector('.pdf-sheet:not([hidden]) canvas[aria-label="2쪽 PDF"]')
    assert.equal(await page.$eval('.pdf-scroll', (area) => area.clientHeight), areaHeight)
    assert.equal(await page.$eval('.pdf-scroll', (area) => area.getAttribute('aria-busy')), 'false')
    await page.locator(aria('이전 페이지')).click()
    await page.locator(aria('페이지 번호')).fill('3')
    await page.keyboard.press('Enter')
    await page.waitForSelector('.pdf-sheet:not([hidden]) canvas[aria-label="3쪽 PDF"]')
    const width = await page.$eval('canvas', (element) => element.getBoundingClientRect().width)
    await page.locator(aria('확대')).click()
    await page.waitForFunction((original) => document.querySelector('canvas')?.getBoundingClientRect().width > original, {}, width)
    await page.locator(aria('축소')).click()
    await page.locator(aria('화면 너비 맞춤')).click()
    await page.locator(aria('PDF 텍스트 검색')).fill('한글 문서 출력 검증')
    await page.locator(aria('텍스트 찾기')).click()
    await page.waitForFunction(() => document.querySelector('.pdf-feedback')?.textContent.includes('일치 페이지'))
    await page.locator(aria('전체화면')).click()
    await page.waitForFunction(() => document.fullscreenElement || document.querySelector('.pdf-expanded'))
    await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); else document.querySelector('.pdf-expanded')?.classList.remove('pdf-expanded') })
    assert.match(await page.$eval('.pdf-toolbar a[download]', (anchor) => anchor.href), /download&filename=/)
    await shot(page, mobile ? 'viewer-mobile' : 'viewer-desktop')
    if (!mobile) {
      await page.evaluate(() => {
        const observer = new MutationObserver(() => {
          const frame = document.querySelector('.pdf-print-frame')
          if (frame?.contentWindow) frame.contentWindow.print = () => { document.body.dataset.pdfPrinted = String(frame.contentDocument.images.length) }
        })
        observer.observe(document.body, { childList: true })
      })
      await page.locator(aria('인쇄')).click()
      await page.waitForFunction(() => Number(document.body.dataset.pdfPrinted) > 1)
    }
    await page.locator(aria('PDF 미리보기 닫기')).click()
    await page.waitForSelector('.pdf-dialog', { hidden: true })
    await page.locator('#related .document-actions button').click()
    await page.waitForSelector('.pdf-sheet:not([hidden]) canvas[aria-label="1쪽 PDF"]')
    assert.equal(await page.$eval('#pdf-dialog-title', (heading) => heading.textContent), related.title)
    await page.locator(aria('PDF 미리보기 닫기')).click()
    await page.$eval('.footnote-button', (button) => button.scrollIntoView({ block: 'center' }))
    const state = await page.$eval('.footnote-button', (button) => {
      const rect = button.getBoundingClientRect()
      return { rect: rect.toJSON(), open: button.closest('details').open,
        visible: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.outerHTML.slice(0, 150) }
    })
    assert.ok(state.rect.width && state.rect.height && state.visible?.includes('footnote-button'), JSON.stringify(state))
    const x = state.rect.x + state.rect.width / 2
    const y = state.rect.y + state.rect.height / 2
    if (mobile) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await page.waitForSelector('.pdf-reference .pdf-sheet:not([hidden]) canvas')
    if (mobile) assert.ok(await page.$eval('.pdf-reference', (element) => Math.abs(element.getBoundingClientRect().bottom - window.innerHeight) < 2))
    await shot(page, mobile ? 'footnote-mobile' : 'footnote-desktop')
    await page.locator(aria('PDF 미리보기 닫기')).click()
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('footnote-button')), true)
  }
  await viewer(ui, false)
  const mobile = await print.browser.newPage()
  mobile.setDefaultTimeout(10_000)
  await mobile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
  await mobile.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
  await viewer(mobile, true)

  const second = await change(root + '/equipment', 201, { ...basic, name: '공통 자료 연결 장비' })
  const secondBase = `${root}/equipment/${second.id}`
  const secondInitial = await latest(second.id)
  const secondDraft = await change(secondBase, 200, { ...secondInitial, content: { ...content, coverId: null, videos: [], documents: [{ ...usage, document: documentFixture(null) }] } }, 'PUT')
  const secondExpected = { ...secondDraft, publicationId: null }
  await cooldown()
  const secondReview = await change(secondBase + '/pdf', 200, secondExpected)
  await change(secondBase + '/publish', 200, { ...secondExpected, reviewId: secondReview.id })
  assert.equal((await get(refAdmin)).equipment.length, 2)
  await assert.rejects(env.DB.prepare('DELETE FROM reference_publications WHERE reference_id=?').bind(reference.id).run(), /reference is used by published equipment/)

  await mobile.locator('.footnote-button').click()
  await mobile.waitForSelector('.pdf-reference .pdf-sheet:not([hidden]) canvas')
  const replacementPdf = await PDFDocument.create()
  replacementPdf.addPage([842, 595]).drawText('Replacement reference fixture', { x: 80, y: 400 })
  const replacement = await replacementPdf.save()
  const updated = await replaceReference(reference.id, '교체한 참고자료', replacement, reference.versionId)
  assert.deepEqual(Buffer.from(await (await api(refPublic + '/pdf')).arrayBuffer()), pdf)
  await change(refAdmin + '/approve', 200, { versionId: updated.versionId, publishedId: reference.versionId })
  assert.deepEqual(Buffer.from(await (await api(refPublic + '/pdf')).arrayBuffer()), Buffer.from(replacement))
  await api(refPublic + '/pdf?version=' + reference.versionId, 404, {auth:false, headers:{Range:'bytes=0-7'}})
  const pinned = await api(refPublic + '/pdf?version=' + updated.versionId, 206, {auth:false, headers:{Range:'bytes=0-7'}})
  assert.deepEqual(Buffer.from(await pinned.arrayBuffer()), Buffer.from(replacement.subarray(0,8)))
  await mobile.evaluate(() => document.dispatchEvent(new window.Event('visibilitychange')))
  await mobile.waitForFunction(() => document.querySelector('.pdf-reference [role=alert]')?.textContent.includes('버전이 변경되었습니다'))
  await mobile.locator(aria('PDF 미리보기 닫기')).click()
  assert.equal((await get(refAdmin)).versions.length, 2)
  assert.equal((await get(publicDetail)).documents.find((entry) => entry.section === 'usage').footnotes[0].referenceId, reference.id)

  const sealed = await latest(created.id)
  const reopened = await change(base, 200, { ...sealed, name: 'PDF 검증용 장비 수정본' }, 'PUT')
  const revision = { ...reopened, publicationId: sealed.publicationId }
  assert.notEqual(revision.revisionId, sealed.revisionId)
  await cooldown()
  print.control(() => { throw Object.assign(new Error('fixture print failure'), { fixtureFailure: true }) })
  await change(base + '/pdf', 422, revision)
  assert.equal((await get(publicDetail)).combinedId, null)
  assert.equal(Boolean((await get(publicDetail)).hasPreviousPdf),true)
  print.control(undefined)
  await cooldown()
  const beforeLong = Date.now()
  const retry = await change(base + '/pdf', 200, revision)
  const longElapsed = Date.now()-beforeLong
  const longTiming = await env.DB.prepare('SELECT browser_ms,finished_at-started_at AS elapsed FROM pdf_generation_jobs WHERE id=?').bind(retry.id).first()
  assert.equal(retry.state, 'ready')
  const working = await latest(created.id)
  const reversed = structuredClone(working.content)
  const web = reversed.documents.find((item) => item.section === 'usage' && item.mode === 'web')
  web.document.content.reverse()
  reversed.footnoteEdits = true
  const edited = await change(base, 200, { ...working, content: reversed }, 'PUT')
  await change(base + '/publish', 409, { ...revision, reviewId: retry.id })
  await api(base + '/preview?review=' + retry.id, 409)
  const preview = await get(base + '/preview')
  assert.equal(preview.documents.find((item) => item.section === 'usage' && item.document).footnotes.length, 2)
  await ui.goto(`${origin}/admin/equipment/${created.id}/preview`)
  assert.equal(await (await ui.waitForSelector('.footnote-button')).evaluate((button) => button.parentElement.parentElement.textContent), '공통 참고자료 예시[1]')
  await cooldown()
  let resume
  let notify
  const waitToPrint = new Promise((resolve) => { notify = resolve })
  const waitToResume = new Promise((resolve) => { resume = resolve })
  print.control(async () => { notify(); await waitToResume })
  const staleJob = change(base + '/pdf', 422, { ...edited, publicationId: sealed.publicationId })
  await Promise.race([waitToPrint, staleJob.then(() => { throw new Error('Stale test ended before Chromium started') })])
  const current = await latest(created.id)
  try { await change(base, 200, { ...current, name: '검토 이후 수정' }, 'PUT') } finally { resume() }
  await staleJob
  print.control(undefined)
  assert.equal((await get(publicDetail)).combinedId, null)
  await cooldown()
  const final = await latest(created.id)
  const finalReview = await change(base + '/pdf', 200, { ...final, publicationId: sealed.publicationId })
  await ui.goto(`${origin}/admin/equipment/${created.id}`)
  await ui.waitForSelector('.publishing-panel')
  await ui.bringToFront()
  ui.once('dialog', dialog=>void dialog.accept())
  await ui.locator(aria('저장 및 게시')).click()
  await ui.waitForFunction(() => document.body.textContent.includes('장비정보를 게시했습니다.'))
  assert.equal((await get(publicDetail)).combinedId, finalReview.files.find((file) => file.combined).id)
  assert.equal((await get(publicDetail)).slug, created.slug)
  assert.equal((await get(publicDetail)).name, '검토 이후 수정')
  await api(`/api/files/${combined.id}`, 404, { auth: false })
  await change(base + '/unpublish', 200, await latest(created.id))
  await api(publicDetail, 404, { auth: false })
  await api(`/api/files/${original}`, 404, { auth: false, headers: { Range: 'bytes=0-1' } })

  const short = await change(root + '/equipment',201,{...basic,name:'짧은 연속 출력 검증'})
  const shortBase = root + '/equipment/' + short.id
  const currentShort = await latest(short.id)
  const shortDocuments = ['usage','maintenance','precautions'].map(section => ({...usage,key:'short-' + section,section,
    title:section,source:null,document:{type:'doc',content:[paragraph('페이지를 나누지 않는 짧은 본문')]},footnotes:[]}))
  const shortDraft = await change(shortBase,200,{...currentShort,content:{coverId:null,specs:[],videos:[],documents:shortDocuments}},'PUT')
  await cooldown()
  print.control(() => { throw Object.assign(new Error('fixture print failure'), { fixtureFailure: true }) })
  await change(shortBase + '/pdf',422,{...shortDraft,publicationId:null})
  await ui.goto(origin + '/admin/equipment/' + short.id)
  await ui.waitForFunction(() => document.querySelector('.publishing-panel [role="alert"]')?.textContent.includes('장비정보는 별도로 게시'))
  await change(shortBase + '/publish',200,{...shortDraft,publicationId:null})
  print.control(undefined)
  await cooldown()
  const before = Date.now()
  const shortPublic = '/api/equipment/' + short.slug
  assert.equal((await get(shortPublic)).combinedId,null)
  const shortReview = await change(shortBase + '/pdf',200,{...shortDraft,publicationId:shortDraft.revisionId})
  assert.equal((await get(shortPublic)).combinedId,shortReview.files[0].id)
  const generatedList = await get('/api/admin/files?scope=generated&equipment='+short.id)
  assert.equal(generatedList.items.filter(file=>file.id===shortReview.files[0].id).length,1)
  assert.equal(generatedList.total,1)
  assert.equal(generatedList.totalBytes,generatedList.items[0].size)
  await ui.goto(origin + '/admin/equipment/' + short.id)
  await ui.locator(aria('제조사')).fill('수동 저장 전 변경')
  await ui.waitForFunction(() => document.querySelector('.content-save')?.textContent.includes('저장하지 않은 변경사항'))
  await wait(850)
  assert.equal((await latest(short.id)).editVersion,shortDraft.editVersion)
  let warning
  ui.once('dialog', dialog=>{ warning=dialog.type(); void dialog.dismiss() })
  await ui.click('a[href="/admin/equipment"]')
  await ui.waitForFunction(() => document.querySelector('.content-save') !== null)
  assert.equal(warning,'beforeunload')
  assert.equal(await ui.$eval('input[value="수동 저장 전 변경"]', input=>input.value),'수동 저장 전 변경')
  await ui.locator(aria('제조사')).fill(basic.manufacturer ?? '')
  await ui.waitForFunction(() => !document.querySelector('.content-save')?.textContent.includes('저장하지 않은 변경사항'))
  const metadataOnly = await change(shortBase,200,{...(await latest(short.id)),note:'인쇄에 들어가지 않는 수정 메모'},'PUT')
  const reused = await change(shortBase + '/pdf',200,{...metadataOnly,publicationId:shortDraft.revisionId})
  assert.equal(reused.files[0].id,shortReview.files[0].id)
  assert.equal(await env.DB.prepare('SELECT browser_ms FROM pdf_generation_jobs WHERE id=?').bind(reused.id).first('browser_ms'),0)
  const shortElapsed = Date.now()-before
  const shortFile = shortReview.files.find(entry => entry.combined)
  assert.equal(shortFile.pages,4)
  const shortBytes = new Uint8Array(await (await api(shortBase + '/files/' + shortFile.id)).arrayBuffer())
  const shortPath = output(temporary,'short-sections.pdf')
  await writeFile(shortPath,shortBytes)
  const shortPages = execFileSync('pdftotext',['-layout',shortPath,'-'],{encoding:'utf8'}).split('\f').filter(page=>page.trim())
  assert.ok(shortPages[0].includes('장비 기본정보') && shortPages[0].includes('장비 제원'))
  for (const [index,title] of ['사용방법','점검 및 정비방법','주의사항'].entries())
    assert.ok(shortPages[index+1].includes(title) && shortPages[index+1].includes('페이지를 나누지 않는 짧은 본문'))
  if (reportDir) await writeFile(output(reportDir,'short-continuous.pdf'),shortBytes)
  const shortTiming = await env.DB.prepare('SELECT browser_ms,finished_at-started_at AS elapsed FROM pdf_generation_jobs WHERE id=?').bind(shortReview.id).first()
  t.diagnostic(JSON.stringify({
    short:{pages:shortFile.pages,requestMs:shortElapsed,...shortTiming},
    long:{pages:combined.pages,requestMs:longElapsed,...longTiming},
  }))
})
