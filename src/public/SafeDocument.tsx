import { Fragment, type ReactNode } from 'react'
import { integerIn, safeAlign, safeColor, safeLink, orderedFootnotes, type ContentNode } from '../../shared/content-document'
import type { DocumentItem } from '../../shared/public-equipment'
import { filePath } from '../../shared/public-equipment'

interface DocNode {
  type?: unknown
  text?: unknown
  content?: unknown
  attrs?: Record<string, unknown>
  marks?: { type?: unknown; attrs?: Record<string, unknown> }[]
}

function renderNode(value: unknown, imageIds: Set<string>, assetPath: typeof filePath, notes: Map<string, ReactNode>, depth = 0): ReactNode {
  if (!value || typeof value !== 'object' || depth > 32) return null
  const node = value as DocNode
  if (node.type === 'text' && typeof node.text === 'string') {
    return (Array.isArray(node.marks) ? node.marks : []).reduce<ReactNode>((text, mark) => {
      switch (mark?.type) {
        case 'bold': return <strong>{text}</strong>
        case 'italic': return <em>{text}</em>
        case 'underline': return <u>{text}</u>
        case 'strike': return <s>{text}</s>
        case 'textStyle': return safeColor(mark.attrs?.color) ? <span style={{ color: mark.attrs.color }}>{text}</span> : text
        case 'highlight': return <mark style={{ backgroundColor: safeColor(mark.attrs?.color) ? mark.attrs.color : undefined }}>{text}</mark>
        case 'code': return <code>{text}</code>
        case 'link': {
          const href = safeLink(mark.attrs?.href)
          return href ? <a href={href} rel="noreferrer">{text}</a> : text
        }
        default: return text
      }
    }, node.text)
  }
  const children = Array.isArray(node.content) ? node.content.map((child, index) =>
    <Fragment key={index}>{renderNode(child, imageIds, assetPath, notes, depth + 1)}</Fragment>) : null
  const { textAlign, indent, colspan, rowspan } = node.attrs ?? {}
  const style = { textAlign: safeAlign(textAlign) ? textAlign : undefined,
    paddingInlineStart: integerIn(indent, 1, 6) ? `${indent * 1.25}em` : undefined }
  const cell = { colSpan: integerIn(colspan, 1, 20) ? colspan : undefined,
    rowSpan: integerIn(rowspan, 1, 20) ? rowspan : undefined }
  switch (node.type) {
    case 'doc': return children
    case 'footnote': return notes.get(String(node.attrs?.anchorId ?? node.attrs?.anchor_id))
    case 'paragraph': return <p style={style}>{children}</p>
    case 'heading': return node.attrs?.level === 1 ? <h4 style={style}>{children}</h4> : node.attrs?.level === 2 ? <h5 style={style}>{children}</h5> : <h6 style={style}>{children}</h6>
    case 'bulletList': return <ul>{children}</ul>
    case 'orderedList': return <ol start={integerIn(node.attrs?.start, 1, 9999) ? node.attrs.start : undefined}>{children}</ol>
    case 'listItem': return <li>{children}</li>
    case 'blockquote': return <blockquote>{children}</blockquote>
    case 'codeBlock': return <pre><code>{children}</code></pre>
    case 'hardBreak': return <br />
    case 'horizontalRule': return <hr />
    case 'table': return <div className="document-table"><table><tbody>{children}</tbody></table></div>
    case 'tableRow': return <tr>{children}</tr>
    case 'tableCell': return <td {...cell}>{children}</td>
    case 'tableHeader': return <th {...cell}>{children}</th>
    case 'image': {
      const id = node.attrs?.assetId
      return typeof id === 'string' && imageIds.has(id)
        ? <img src={assetPath(id)} alt={typeof node.attrs?.alt === 'string' ? node.attrs.alt : '본문 사진'} />
        : null
    }
    default: return null
  }
}

export function SafeDocument({ document, imageIds, assetPath = filePath, footnotes = [], openReference }: {
  document: string; imageIds: string[]; assetPath?: typeof filePath; footnotes?: DocumentItem['footnotes'];
  openReference?: (id: string, title: string) => void;
}) {
  try {
    const root: ContentNode = JSON.parse(document)
    const numbers = new Map(orderedFootnotes(root).map((anchor, index) => [anchor, index + 1]))
    const notes = new Map(footnotes.map(({ anchor, title, referenceId }) => [anchor, <sup>
      <button type="button" className="footnote-button" aria-label={`각주 ${numbers.get(anchor)} ${title}`}
        onClick={() => openReference?.(referenceId, title)}>[{numbers.get(anchor)}]</button></sup>]))
    return <div className="safe-document">{renderNode(root, new Set(imageIds), assetPath, notes)}</div>
  } catch {
    return <p className="muted">문서를 표시할 수 없습니다.</p>
  }
}
