import { safeLink } from '../shared/content-document'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, ParseSpeeds } from 'pdf-lib'

export const maxUploadPdfBytes = 25 * 1024 ** 2
export const maxPdfPages = 160
const inactiveActions = new Set(['URI', 'GoTo'])
const activeActions = new Set(['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'GoToR', 'GoToE', 'Rendition', 'Movie', 'Sound', 'Hide', 'Named', 'SetOCGState', 'GoTo3DView', 'ResetForm', 'Thread', 'Trans'])
const forbiddenKeys = new Set(['JavaScript', 'JS', 'AA', 'OpenAction', 'EmbeddedFiles', 'EF', 'AF', 'XFA', 'RichMediaContent', 'RichMediaSettings', 'Collection', '3DD', '3DA'])
const forbiddenTypes = new Set(['FileAttachment', 'RichMedia', '3D', 'Movie', 'Sound', 'Screen', 'EmbeddedFile', 'Filespec', 'Rendition', 'Launch'])
const [actionKey,typeKey,subtypeKey,nextKey,uriKey] = ['S','Type','Subtype','Next','URI'].map(PDFName.of)

export async function checkedPdf(bytes: Uint8Array) {
  const decoder = new TextDecoder()
  if (!bytes.length || bytes.length > maxUploadPdfBytes || !/^%PDF-[12]\.\d/.test(decoder.decode(bytes.subarray(0, 10)))
    || !/%%EOF\s*$/.test(decoder.decode(bytes.subarray(-1024)))) throw new Error('PDF 파일 크기 또는 형식을 확인하세요.')
  const doc = await PDFDocument.load(bytes, { throwOnInvalidObject: true, parseSpeed: ParseSpeeds.Fast, updateMetadata: false })
  const pages = doc.getPageCount()
  if (!pages || pages > maxPdfPages) throw new Error(`PDF는 ${maxPdfPages}쪽까지 사용할 수 있습니다.`)
  const objects = doc.context.enumerateIndirectObjects()
  const visited = new Set<unknown>()
  const names = new WeakMap<PDFName,string>()
  function name(value: unknown) {
    if (!(value instanceof PDFName)) return ''
    const cached = names.get(value)
    if (cached !== undefined) return cached
    const decoded = value.decodeText()
    names.set(value,decoded)
    return decoded
  }
  function inspect(value: unknown, depth = 0) {
    if (visited.has(value)) return
    if (depth > 64 || visited.size > 100_000) throw new Error('PDF 구조가 너무 복잡합니다.')
    if (!(value instanceof PDFDict || value instanceof PDFArray || value instanceof PDFRawStream)) return
    visited.add(value)
    if (value instanceof PDFArray) {
      value.asArray().forEach((item) => inspect(item, depth + 1))
      return
    }
    const dict = value instanceof PDFRawStream ? value.dict : value
    const action = name(dict.get(actionKey))
    const type = name(dict.get(typeKey))
    const subtype = name(dict.get(subtypeKey))
    if (forbiddenTypes.has(type) || forbiddenTypes.has(subtype)
      || (type === 'Action' && !inactiveActions.has(action))
      || activeActions.has(action)) throw new Error('능동 동작 또는 첨부 파일이 포함된 PDF입니다.')
    if (inactiveActions.has(action) && dict.has(nextKey)) throw new Error('연속 동작이 포함된 PDF입니다.')
    if (action === 'URI') {
      const uri = doc.context.lookup(dict.get(uriKey))
      if (!(uri instanceof PDFString || uri instanceof PDFHexString) || !safeLink(uri.decodeText()))
        throw new Error('PDF 링크는 HTTP 또는 HTTPS 주소만 지원합니다.')
    }
    for (const [key, item] of dict.entries()) {
      const keyName = name(key)
      if (forbiddenKeys.has(keyName)) throw new Error('능동 동작 또는 첨부 파일이 포함된 PDF입니다.')
      if (keyName === 'A' && (type === 'Annot' || subtype === 'Link' || subtype === 'Widget')) {
        const target = doc.context.lookup(item)
        if (!(target instanceof PDFDict) || !inactiveActions.has(name(target.get(actionKey))))
          throw new Error('지원하지 않는 PDF 동작이 포함되어 있습니다.')
      }
      inspect(item, depth + 1)
    }
  }
  for (const [,object] of objects) inspect(object)
  return doc
}
