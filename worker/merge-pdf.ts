import { degrees, PDFDocument, PageSizes, rgb, StandardFonts } from 'pdf-lib'
import { checkedPdf, maxPdfPages } from './pdf-validation'

export const maxGeneratedBytes = 24 * 1024 ** 2
const [width, height] = PageSizes.A4

export type PdfPart = { bytes: Uint8Array; printed: true } | { load: () => Promise<Uint8Array>; key: string; printed?: false }

export async function combinePdf(parts: PdfPart[], attachmentTitles?: Uint8Array) {
  if (parts.length === 1 && parts[0].printed) {
    const source = await checkedPdf(parts[0].bytes)
    return {bytes:await numberPages(source), pages:source.getPageCount()}
  }
  const combined = await PDFDocument.create()
  const titles = attachmentTitles ? await checkedPdf(attachmentTitles) : null
  const attachmentCount = parts.filter(part => !part.printed).length
  if (attachmentCount !== (titles?.getPageCount() ?? 0)) throw new Error('첨부 PDF 제목 쪽수를 확인하세요.')
  let titleIndex = 0
  const printedPages = new Set<number>()
  const occurrences = new Map<string,number>()
  for (const part of parts) if (!part.printed) occurrences.set(part.key,(occurrences.get(part.key) ?? 0)+1)
  const repeated = new Map<string,PDFDocument>()
  for (const part of parts) {
    const source = part.printed ? await checkedPdf(part.bytes) : repeated.get(part.key) ?? await checkedPdf(await part.load())
    if (!part.printed) {
      const remaining = (occurrences.get(part.key) ?? 1)-1
      if (remaining>0) repeated.set(part.key,source)
      else repeated.delete(part.key)
      occurrences.set(part.key,remaining)
    }
    if (combined.getPageCount() + source.getPageCount() > maxPdfPages) throw new Error(`통합 PDF는 ${maxPdfPages}쪽까지 생성할 수 있습니다.`)
    if (part.printed) {
      const pages = await combined.copyPages(source, source.getPageIndices())
      for (const page of pages) {
        printedPages.add(combined.getPageCount())
        combined.addPage(page)
      }
      continue
    }
    for (const [sourceIndex,sourcePage] of source.getPages().entries()) {
      const box = sourcePage.getCropBox()
      const rotation = ((sourcePage.getRotation().angle % 360) + 360) % 360
      if (rotation % 90 || ![box.x, box.y, box.width, box.height].every(Number.isFinite)
        || box.width <= 0 || box.height <= 0 || Math.max(box.width, box.height) > 20_000) throw new Error('원본 PDF의 페이지 크기를 확인하세요.')
      const sideways = rotation === 90 || rotation === 270
      const displayWidth = sideways ? box.height : box.width
      const displayHeight = sideways ? box.width : box.height
      // The first page sits below its printed title; later pages keep their previous dimensions.
      const titled = sourceIndex === 0
      const availableWidth = titled ? width - 85 : width - 24
      const availableHeight = titled ? height - 250 : height - 32
      const scale = Math.min(1, availableWidth / displayWidth, availableHeight / displayHeight)
      const drawnWidth = displayWidth * scale
      const drawnHeight = displayHeight * scale
      const x = (width - drawnWidth) / 2
      const y = titled ? 65 + (availableHeight - drawnHeight) / 2 : (height - drawnHeight) / 2 + 4
      // Empty uploaded pages need no embedded content stream.
      const page = titled ? combined.addPage((await combined.copyPages(titles!,[titleIndex++]))[0]) : combined.addPage(PageSizes.A4)
      if (titled) printedPages.add(combined.getPageCount()-1)
      if (!sourcePage.node.Contents()) continue
      const embedded = await combined.embedPage(sourcePage, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height })
      page.drawPage(embedded, { x: x + (rotation >= 180 ? drawnWidth : 0),
        y: y + (rotation === 90 || rotation === 180 ? drawnHeight : 0), rotate: degrees(-rotation), xScale: scale, yScale: scale })
    }
  }
  return {bytes:await numberPages(combined, printedPages), pages:combined.getPageCount()}
}

export async function numberPages(document: PDFDocument, printedPages?: Set<number>) {
  const font = await document.embedFont(StandardFonts.Helvetica)
  const total = document.getPageCount()
  document.getPages().forEach((page, index) => {
    const number = `${index + 1} / ${total}`
    const right = page.getWidth() - 42.5
    const y = !printedPages || printedPages.has(index) ? 33 : 12
    page.drawText(number, { x: right - font.widthOfTextAtSize(number, 7.5), y, size: 7.5, font, color: rgb(0.2, 0.33, 0.31) })
  })
  const result = await document.save()
  if (result.length > maxGeneratedBytes) throw new Error('생성된 PDF가 24 MiB를 초과했습니다.')
  return result
}
