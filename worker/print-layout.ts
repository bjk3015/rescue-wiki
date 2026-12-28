import { contentLabels, integerIn, safeAlign, safeColor, safeLink, type ContentNode } from '../shared/content-document'
import { equipmentAddress, equipmentQrSvg } from '../shared/equipment-qr'
import type { AdminEquipment } from '../shared/admin-equipment'

export const escapeHtml = (value: string | number | null) => String(value ?? '').replace(/[&<>"']/g,
  char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

export const printCss = `
  @page { size: A4 portrait; }
  * { box-sizing: border-box; }
  html { font: 11pt/1.55 Pretendard, sans-serif; color: #152624; overflow-wrap: anywhere; }
  body { margin: 0; width: 180mm; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  header { border-bottom: 2px solid #008275; padding: 0 0 5mm; margin-bottom: 7mm; break-inside: avoid; }
  .brand { display: flex; align-items: center; gap: 3mm; color: #006e64; font-size: 10pt; }
  .logo { width: 11mm; height: 11mm; object-fit: contain; border-radius: 50%; }
  h1 { font-size: 22pt; margin: 4mm 0 1mm; } h2 { font-size: 16pt; color: #006e64; }
  h3 { font-size: 13pt; } h2, h3, h4, h5, h6 { break-after: avoid; }
  p, li { orphans: 2; widows: 2; } p { margin: 0 0 2.5mm; white-space: pre-wrap; }
  .print-item { break-inside: auto; }
  .print-item.keep-together, .pdf-section.keep-together, li.keep-together { break-inside: avoid; }
  .print-item > h3:first-child { break-after: avoid; }
  .equipment-first-page { display: flow-root; break-inside: avoid; break-after: page; }
  .equipment-first-page > h2:first-child { margin-top: 0; }
  .equipment-first-page table { font-size: 9.5pt; line-height: 1.35; }
  .equipment-first-page th, .equipment-first-page td { padding: 1.2mm 2mm; }
  .pdf-section:not(.pdf-following-section) { break-before: page; }
  .pdf-section > h2:first-child { margin-top: 0; }
  a { color: #006e64; text-decoration: underline; } small { color: #3b5450; }
  figure { margin: 4mm 0; break-inside: avoid; } figure img { display: block; max-width: 100%; max-height: 170mm; object-fit: contain; }
  .cover { height: 54mm; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .cover img { width: 100%; height: calc(100% - 5mm); max-height: 49mm; object-fit: contain; object-position: center center; }
  .cover figcaption { text-align: center; }
  figcaption { color: #3b5450; font-size: 9pt; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; break-inside: auto; margin: 3mm 0; }
  thead { display: table-header-group; } tr { break-inside: avoid; }
  tr.print-splittable { break-inside: auto; }
  th, td { border: 1px solid #aebeba; padding: 2mm; vertical-align: top; }
  th { background: #edf5f3; text-align: left; } td p:last-child, th p:last-child { margin-bottom: 0; }
  pre { white-space: pre-wrap; } blockquote { margin-inline: 0; padding-left: 4mm; border-left: 2px solid #008275; }
  .metadata { margin-bottom: 3mm; color: #324f4a; } .test { color: #745218; }
  .source { break-inside: avoid; } .source a { font-size: 9pt; }
`
export function base64(bytes: Uint8Array) {
  const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64
  if (native) return native.call(bytes)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 16_384) binary += String.fromCharCode(...bytes.subarray(index, index + 16_384))
  return btoa(binary)
}

export function printContext(item: AdminEquipment, service: string | undefined, font: string, staging: boolean, logo = '') {
  const address = equipmentAddress(service, item.slug)
  const test = address.test || staging
  const qr = encodeURIComponent(equipmentQrSvg(address.url))
  const saved = new Date(item.updatedAt.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(item.updatedAt) ? '' : 'Z'))
  const date = Number.isNaN(saved.getTime()) ? item.updatedAt.slice(0, 10) : saved.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
  const footer = `<div style="box-sizing:border-box;width:100%; padding:0 15mm; display:flex;align-items:center;gap:3mm;font:8px sans-serif;color:#324f4a">
    <img width="64" height="64" src="data:image/svg+xml,${qr}"><div>${escapeHtml(date)}${test ? ' · TEST URL' : ''}<br>${escapeHtml(address.url)}</div>
    </div>`
  const template = (label: string, body: string) => `<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'">
    <title>${escapeHtml(`${item.name} · ${label}`)}</title>
    <style>@font-face{font-family:Pretendard;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:45 920}${printCss}</style>
    <body><header><div class="brand">${logo ? `<img class="logo" src="data:image/png;base64,${logo}" alt="">` : ''} 구조위키 · 구조정보 공유 플랫폼</div>
    <h1>${escapeHtml(item.name)}</h1><p>${escapeHtml([item.manufacturer, item.model].filter(Boolean).join(' · '))}</p>
    <p class="metadata">${escapeHtml(label)} · 수정일 ${escapeHtml(date)}</p>
    ${test ? '<p class="test">검증용 QR 주소</p>' : ''}</header>${body}</body></html>`
  const attachmentTemplate = (sheets: string) => `<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'">
    <style>@font-face{font-family:Pretendard;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:45 920}${printCss}
    .attachment-sheet { height: 259mm; break-after: page; }
    .attachment-sheet:last-child { break-after: auto; }
    .attachment-sheet header { margin-bottom: 4mm; padding-bottom: 3mm; }
    .attachment-sheet h2 { margin: 0 0 2mm; overflow-wrap: anywhere; }
    </style><body>${sheets}</body></html>`
  const attachmentBrand = `<div class="brand">${logo ? `<img class="logo" src="data:image/png;base64,${logo}" alt="">` : ''} 구조위키 · 구조정보 공유 플랫폼</div>`
  return { ...address, template, footer, attachmentTemplate, attachmentBrand }
}

interface PrintReference { title: string; url: string }
const blockTags: Record<string, string> = {
  paragraph: 'p', bulletList: 'ul', orderedList: 'ol', listItem: 'li', blockquote: 'blockquote', codeBlock: 'pre',
  table: 'table', tableRow: 'tr', tableCell: 'td', tableHeader: 'th',
}
const markTags: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' }

export function printImage(source: string, caption: string, cover = false) {
  return `<figure${cover ? ' class="cover"' : ''}><img src="${escapeHtml(source)}" alt="${escapeHtml(caption)}">
    ${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`
}

export function printDocument(document: ContentNode, images: Map<string, string>, references: Map<string, PrintReference>) {
  const footnotes: PrintReference[] = []
  function render(node: ContentNode): string {
    const attrs = node.attrs ?? {}
    if (node.type === 'text') return (node.marks ?? []).reduce((text, mark) => {
      const href = safeLink(mark.attrs?.href)
      const color = mark.attrs?.color
      if (mark.type === 'link' && href) return `<a href="${escapeHtml(href)}">${text}</a>`
      if (mark.type === 'textStyle' && safeColor(color)) return `<span style="color:${color}">${text}</span>`
      if (mark.type === 'highlight') return `<mark style="background:${safeColor(color) ? color : '#ffe58f'}">${text}</mark>`
      const tag = markTags[mark.type]
      return tag ? `<${tag}>${text}</${tag}>` : text
    }, escapeHtml(node.text ?? ''))
    if (node.type === 'image') {
      const source = images.get(String(attrs.assetId))
      if (!source) throw new Error('본문에 연결된 사진을 확인하세요.')
      return printImage(source, String(attrs.alt ?? ''))
    }
    if (node.type === 'footnote') {
      const entry = references.get(String(attrs.anchorId ?? attrs.anchor_id))
      if (!entry) throw new Error('본문 각주의 공개 참고자료를 확인하세요.')
      return `<sup><a href="${escapeHtml(entry.url)}">[${footnotes.push(entry)}]</a></sup>`
    }
    if (node.type === 'hardBreak') return '<br>'
    if (node.type === 'horizontalRule') return '<hr>'
    const body = node.content?.map(render).join('') ?? ''
    if (node.type === 'doc') return body
    const tag = node.type === 'heading' && integerIn(attrs.level, 1, 6) ? `h${Math.max(3, attrs.level)}` : blockTags[node.type]
    const style = [safeAlign(attrs.textAlign ?? attrs.align) ? `text-align:${attrs.textAlign ?? attrs.align}` : '',
      integerIn(attrs.indent, 1, 6) ? `padding-inline-start:${attrs.indent * 1.25}em` : ''].filter(Boolean).join(';')
    const spans = ['rowspan', 'colspan'].map((key) => integerIn(attrs[key], 1, 20) ? ` ${key}="${attrs[key]}"` : '').join('')
    if (node.type === 'table') {
      const first = node.content?.[0]
      if (first?.content?.every((cell) => cell.type === 'tableHeader'))
        return `<table><thead>${render(first)}</thead><tbody>${node.content?.slice(1).map(render).join('')}</tbody></table>`
      return `<table><tbody>${body}</tbody></table>`
    }
    const start = integerIn(attrs.start, 1, 9999) ? ` start="${attrs.start}"` : ''
    const listType = typeof attrs.type === 'string' && /^[1aAiI]$/.test(attrs.type) ? ` type="${attrs.type}"` : ''
    return tag ? `<${tag}${style ? ` style="${style}"` : ''}${spans}${start}${listType}>${body}</${tag}>` : body
  }
  const body = render(document)
  return body + (footnotes.length ? `<h3>각주</h3><ol>${footnotes.map((entry) => `<li class="source">${linkedSource(entry)}</li>`).join('')}</ol>` : '')
}

export function linkedSource(entry: PrintReference) {
  return `<strong>${escapeHtml(entry.title)}</strong><br><a href="${escapeHtml(entry.url)}">${escapeHtml(entry.url)}</a>`
}

export const sectionOrder = Object.keys(contentLabels)
