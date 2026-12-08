import { integerIn, safeAlign, safeColor, safeLink } from '../shared/content-document'

const object = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))
export const only = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key))
export const identifier = (value: unknown): value is string => typeof value === 'string' && /^[\w:-]{1,180}$/.test(value)
const blocks = ['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'codeBlock', 'horizontalRule', 'table', 'image']
const inline = ['text', 'hardBreak', 'footnote']
const children: Record<string, string[]> = {
  doc: blocks, paragraph: inline, heading: inline, blockquote: blocks, codeBlock: ['text'],
  bulletList: ['listItem'], orderedList: ['listItem'], listItem: blocks,
  table: ['tableRow'], tableRow: ['tableCell', 'tableHeader'], tableCell: blocks, tableHeader: blocks,
}

const plainMarks = ['bold', 'italic', 'underline', 'strike', 'code']

function validMark(value: unknown) {
  if (!object(value) || !only(value, ['type', 'attrs'])) return false
  const attrs = value.attrs ?? {}
  if (!object(attrs)) return false
  if (typeof value.type === 'string' && plainMarks.includes(value.type)) return only(attrs, [])
  switch (value.type) {
    case 'link':
      return only(attrs, ['href', 'target', 'rel', 'class', 'title']) && Boolean(safeLink(attrs.href))
        && (attrs.target == null || attrs.target === '_blank')
        && (attrs.rel == null || attrs.rel === 'noopener noreferrer nofollow' || attrs.rel === 'noopener noreferrer')
        && attrs.class == null && attrs.title == null
    case 'textStyle': return only(attrs, ['color']) && (attrs.color == null || safeColor(attrs.color))
    case 'highlight': return only(attrs, ['color']) && (attrs.color == null || safeColor(attrs.color))
    default: return false
  }
}

export function inspectDocument(document: unknown) {
  const imageIds = new Set<string>()
  const anchors = new Set<string>()
  let count = 0
  function visit(value: unknown, allowed: string[], depth: number): boolean {
    if (++count > 3500 || depth > 24 || !object(value) || typeof value.type !== 'string'
      || !allowed.includes(value.type) || !only(value, ['type', 'attrs', 'content', 'text', 'marks'])) return false
    const attrs = value.attrs ?? {}
    if (!object(attrs)) return false
    if (value.type === 'text') return only(attrs, []) && value.content === undefined
      && typeof value.text === 'string' && value.text.length > 0
      && (value.marks === undefined || (Array.isArray(value.marks) && value.marks.length <= 8 && value.marks.every(validMark)))
    if (value.text !== undefined || value.marks !== undefined) return false
    switch (value.type) {
      case 'image':
        if (!only(attrs, ['assetId', 'alt']) || !identifier(attrs.assetId)
          || typeof attrs.alt !== 'string' || attrs.alt.length > 500) return false
        imageIds.add(attrs.assetId)
        break
      case 'footnote': {
        if (!only(attrs, ['anchorId', 'anchor_id'])) return false
        if (!identifier(attrs.anchorId ?? attrs.anchor_id)) return false
        const anchor = (attrs.anchorId ?? attrs.anchor_id) as string
        if (anchors.has(anchor)) return false
        anchors.add(anchor)
        break
      }
      case 'paragraph':
      case 'heading':
        if (!only(attrs, value.type === 'heading' ? ['level', 'textAlign', 'indent'] : ['textAlign', 'indent'])
          || (value.type === 'heading' && !integerIn(attrs.level, 1, 6))
          || (attrs.textAlign != null && !safeAlign(attrs.textAlign))
          || (attrs.indent != null && !integerIn(attrs.indent, 0, 6))) return false
        break
      case 'codeBlock':
        if (!only(attrs, ['language']) || (attrs.language != null
          && (typeof attrs.language !== 'string' || !/^[\w+#.-]{1,40}$/.test(attrs.language)))) return false
        break
      case 'orderedList':
        if (!only(attrs, ['start', 'type']) || (attrs.start != null && !integerIn(attrs.start, 1, 9999))
          || (attrs.type != null && (typeof attrs.type !== 'string' || !['1', 'a', 'A', 'i', 'I'].includes(attrs.type)))) return false
        break
      case 'tableCell':
      case 'tableHeader':
        if (!only(attrs, ['colspan', 'rowspan', 'colwidth', 'align'])
          || ['colspan', 'rowspan'].some((key) => attrs[key] != null && !integerIn(attrs[key], 1, 20))
          || (attrs.align != null && !safeAlign(attrs.align))
          || (attrs.colwidth != null && (!Array.isArray(attrs.colwidth) || attrs.colwidth.length > 20
            || !attrs.colwidth.every((width) => integerIn(width, 0, 2000))))) return false
        break
      default:
        if (!only(attrs, [])) return false
    }
    const permitted = Object.hasOwn(children, value.type) ? children[value.type] : undefined
    if (!permitted) return value.content === undefined
    const nodes = value.content ?? []
    return Array.isArray(nodes) && (inline.some((type) => permitted.includes(type)) || value.type === 'codeBlock'
      || (nodes.length > 0 && (value.type !== 'listItem' || nodes[0]?.type === 'paragraph')))
      && nodes.every((node) => visit(node, permitted, depth + 1))
  }
  return visit(document, ['doc'], 0) && JSON.stringify(document).length <= 100_000 ? { imageIds, anchors } : null
}
