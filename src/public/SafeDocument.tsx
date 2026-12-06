import { Fragment, type ReactNode } from 'react'
import { filePath } from '../../shared/public-equipment'

interface DocNode {
  type?: unknown
  text?: unknown
  content?: unknown
  attrs?: { assetId?: unknown; alt?: unknown; level?: unknown; href?: unknown }
  marks?: { type?: unknown; attrs?: { href?: unknown } }[]
}

function safeLink(value: unknown) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null
  try {
    return new URL(value).href
  } catch {
    return null
  }
}

function renderNode(value: unknown, imageIds: Set<string>, assetPath: typeof filePath, depth = 0): ReactNode {
  if (!value || typeof value !== 'object' || depth > 32) return null
  const node = value as DocNode
  if (node.type === 'text' && typeof node.text === 'string') {
    return (Array.isArray(node.marks) ? node.marks : []).reduce<ReactNode>((text, mark) => {
      switch (mark?.type) {
        case 'bold': return <strong>{text}</strong>
        case 'italic': return <em>{text}</em>
        case 'underline': return <u>{text}</u>
        case 'strike': return <s>{text}</s>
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
    <Fragment key={index}>{renderNode(child, imageIds, assetPath, depth + 1)}</Fragment>) : null
  switch (node.type) {
    case 'doc': return children
    case 'paragraph': return <p>{children}</p>
    case 'heading': return node.attrs?.level === 1 ? <h4>{children}</h4> : <h5>{children}</h5>
    case 'bulletList': return <ul>{children}</ul>
    case 'orderedList': return <ol>{children}</ol>
    case 'listItem': return <li>{children}</li>
    case 'blockquote': return <blockquote>{children}</blockquote>
    case 'codeBlock': return <pre><code>{children}</code></pre>
    case 'hardBreak': return <br />
    case 'horizontalRule': return <hr />
    case 'table': return <div className="document-table"><table><tbody>{children}</tbody></table></div>
    case 'tableRow': return <tr>{children}</tr>
    case 'tableCell': return <td>{children}</td>
    case 'tableHeader': return <th>{children}</th>
    case 'image': {
      const id = node.attrs?.assetId
      return typeof id === 'string' && imageIds.has(id)
        ? <img src={assetPath(id)} alt={typeof node.attrs?.alt === 'string' ? node.attrs.alt : '본문 사진'} />
        : null
    }
    default: return null
  }
}

export function SafeDocument({ document, imageIds, assetPath = filePath }: { document: string; imageIds: string[]; assetPath?: typeof filePath }) {
  try {
    return <div className="safe-document">{renderNode(JSON.parse(document), new Set(imageIds), assetPath)}</div>
  } catch {
    return <p className="muted">문서를 표시할 수 없습니다.</p>
  }
}
