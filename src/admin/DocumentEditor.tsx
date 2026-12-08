import { Extension, Node, type Editor } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import { Fragment } from '@tiptap/pm/model'
import { NodeSelection, Selection } from '@tiptap/pm/state'
import { useEffect, useRef, useState } from 'react'
import { emptyDocument, safeLink, type ContentNode, type UploadKind } from '../../shared/content-document'
import { assetUrl } from './admin-client'
import { FileInput } from './FileInput'

const Footnote = Node.create({
  name: 'footnote', inline: true, group: 'inline', atom: true, selectable: false,
  addAttributes: () => ({ anchorId: { default: null }, anchor_id: { default: null } }),
  renderHTML: () => ['sup', { contenteditable: 'false' }, '각주'],
})

const Indent = Extension.create({
  name: 'indent',
  addGlobalAttributes: () => [{
    types: ['paragraph', 'heading'],
    attributes: { indent: {
      default: 0,
      renderHTML: ({ indent }) => Number.isInteger(indent) && indent > 0 && indent <= 6
        ? { style: `padding-inline-start:${indent * 1.25}em` } : {},
    } },
  }],
})

function imageExtension(id: string) {
  return Node.create({
    name: 'image', group: 'block', atom: true, draggable: true,
    addAttributes: () => ({ assetId: { default: null }, alt: { default: '' } }),
    renderHTML: ({ node }) => ['img', { src: assetUrl(id, String(node.attrs.assetId)), alt: node.attrs.alt }],
  })
}

function moveBlock(editor: Editor, direction: number) {
  const { doc, selection } = editor.state
  const index = selection.$from.index(0)
  const target = index + direction
  if (target < 0 || target >= doc.childCount) return
  const nodes = [...doc.children]
  const [current] = nodes.splice(index, 1)
  nodes.splice(target, 0, current)
  const start = nodes.slice(0, target).reduce((sum, node) => sum + node.nodeSize, 0)
  editor.chain().focus().command(({ tr }) => {
    tr.replaceWith(0, doc.content.size, Fragment.fromArray(nodes))
    tr.setSelection(current.isAtom && NodeSelection.isSelectable(current)
      ? NodeSelection.create(tr.doc, start) : Selection.near(tr.doc.resolve(start + 1)))
    return true
  }).run()
}

export function DocumentEditor({ id, value, onChange, upload, disabled }: {
  id: string; value: ContentNode | null; onChange: (document: ContentNode) => void
  upload: (kind: UploadKind, file: File) => Promise<string>; disabled: boolean
}) {
  const [message, setMessage] = useState('')
  const [alt, setAlt] = useState('')
  const [link, setLink] = useState('')
  const [invalid, setInvalid] = useState(false)
  const callback = useRef(onChange)
  useEffect(() => { callback.current = onChange }, [onChange])
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: false, linkOnPaste: false } }),
      TextStyle, Color, Highlight.configure({ multicolor: true }), TextAlign.configure({ types: ['heading', 'paragraph'] }),
      TableKit.configure({ table: { resizable: false } }), Footnote, Indent, imageExtension(id),
    ],
    content: value ?? emptyDocument,
    // A failed schema check leaves the stored original available for preview.
    enableContentCheck: true,
    onContentError: () => setInvalid(true),
    onUpdate: ({ editor }) => callback.current(editor.getJSON() as ContentNode),
    editorProps: { attributes: { class: 'safe-document content-editable', 'aria-label': '문서 본문', role: 'textbox', 'aria-multiline': 'true' } },
  })
  useEffect(() => {
    editor?.setEditable(!disabled && !invalid, false)
  }, [editor, disabled, invalid])
  if (invalid) return <p role="alert">이 편집기에서 지원되지 않는 기존 문서입니다. 원본은 미리보기에서 확인할 수 있습니다.</p>
  if (!editor) return null
  const chain = () => editor.chain().focus()
  const indentation = (delta: number) => {
    if (editor.isActive('listItem')) {
      if (delta > 0) chain().sinkListItem('listItem').run()
      else chain().liftListItem('listItem').run()
      return
    }
    const type = editor.isActive('heading') ? 'heading' : 'paragraph'
    chain().updateAttributes(type, { indent: Math.max(0, Math.min(6, (Number(editor.getAttributes(type).indent) || 0) + delta)) }).run()
  }
  const controls: [string, () => unknown][] = [
    ['본문', () => chain().setParagraph().run()],
    ['제목', () => chain().toggleHeading({ level: 1 }).run()],
    ['소제목', () => chain().toggleHeading({ level: 2 }).run()],
    ['굵게', () => chain().toggleBold().run()],
    ['기울임', () => chain().toggleItalic().run()],
    ['밑줄', () => chain().toggleUnderline().run()],
    ['취소선', () => chain().toggleStrike().run()],
    ['왼쪽 정렬', () => chain().setTextAlign('left').run()],
    ['가운데 정렬', () => chain().setTextAlign('center').run()],
    ['오른쪽 정렬', () => chain().setTextAlign('right').run()],
    ['양쪽 정렬', () => chain().setTextAlign('justify').run()],
    ['글머리 기호', () => chain().toggleBulletList().run()],
    ['번호 목록', () => chain().toggleOrderedList().run()],
    ['들여쓰기', () => indentation(1)], ['내어쓰기', () => indentation(-1)],
    ['표 추가', () => chain().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()],
    ['표 행 추가', () => chain().addRowAfter().run()], ['표 행 삭제', () => chain().deleteRow().run()],
    ['표 열 추가', () => chain().addColumnAfter().run()], ['표 열 삭제', () => chain().deleteColumn().run()],
    ['셀 병합·분할', () => chain().mergeOrSplit().run()], ['표 삭제', () => chain().deleteTable().run()],
    ['실행 취소', () => chain().undo().run()], ['다시 실행', () => chain().redo().run()],
    ['블록 위로', () => moveBlock(editor, -1)], ['블록 아래로', () => moveBlock(editor, 1)],
    ['링크 삭제', () => chain().extendMarkRange('link').unsetLink().run()],
    ['사진 삭제', () => { if (editor.isActive('image')) chain().deleteSelection().run() }],
  ]
  return <div className="content-document-editor">
    <fieldset disabled={disabled} className="content-toolbar">
      <legend>문서 서식</legend>
      <div className="content-controls">{controls.map(([label, action]) => <button key={label} type="button"
        className="button button-quiet" onMouseDown={(event) => event.preventDefault()} onClick={action}>{label}</button>)}</div>
      <div className="content-controls">
        <label>글자색 <input type="color" defaultValue="#008275" onChange={(e) => chain().setColor(e.target.value).run()} /></label>
        <label>강조색 <input type="color" defaultValue="#ffe58f" onChange={(e) => chain().setHighlight({ color: e.target.value }).run()} /></label>
        <button type="button" className="button button-quiet" onClick={() => chain().unsetColor().unsetHighlight().run()}>색상 초기화</button>
      </div>
      <div className="content-controls content-insert">
        <label>외부 링크<input type="url" value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://" /></label>
        <button type="button" className="button button-quiet" onClick={() => {
          const href = safeLink(link)
          if (!href) return setMessage('http 또는 https 주소를 입력하세요.')
          if (editor.state.selection.empty) chain().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
          else chain().extendMarkRange('link').setLink({ href }).run()
          setMessage('')
        }}>링크 적용</button>
      </div>
      <div className="content-controls content-insert">
        <label>사진 대체 텍스트<input value={alt} maxLength={500} onChange={(e) => setAlt(e.target.value)} /></label>
        <button type="button" className="button button-quiet" onClick={() => {
          if (editor.isActive('image')) chain().updateAttributes('image', { alt }).run()
        }}>선택 사진에 적용</button>
        <FileInput kind="inline_image" onUpload={async (file) => {
          const assetId = await upload('inline_image', file)
          const { $from } = editor.state.selection
          const afterBlock = $from.depth > 0 ? $from.after(1) : $from.pos
          chain().insertContentAt(afterBlock, { type: 'image', attrs: { assetId, alt } }).run()
        }} />
      </div>
      {message && <p role="alert">{message}</p>}
    </fieldset>
    <EditorContent editor={editor} />
  </div>
}
