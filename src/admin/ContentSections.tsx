import { PdfActions, PdfDialog, type PdfResource } from '../pdf/PdfDialog'
import { pdfName } from '../../shared/pdf'
import { lazy, Suspense, useState } from 'react'
import type { AdminDetail, AdminEquipment } from '../../shared/admin-equipment'
import {
  contentLabels, emptyDocument, youtubeSource, type ContentSection, type EditableContent, type EditableDocument, type UploadKind,
} from '../../shared/content-document'
import { adminFetch, assetUrl, equipmentApi } from './admin-client'
import { FileInput } from './FileInput'

const DocumentEditor = lazy(() => import('./DocumentEditor').then(({ DocumentEditor }) => ({ default: DocumentEditor })))

export const editorSections = {
  basic: '기본정보', specs: '장비 제원', usage: contentLabels.usage, maintenance: contentLabels.maintenance,
  precautions: contentLabels.precautions, videos: '시연영상', related: contentLabels.related,
}
export type EditorSection = keyof typeof editorSections

const quiet = 'button button-quiet'
const blankMetadata = { title: '', source: null, description: null }

function move<T>(rows: T[], index: number, next: number) {
  const copy = [...rows]
  const [row] = copy.splice(index, 1)
  copy.splice(next, 0, row)
  return copy
}

function RowActions({ label, index, length, change, remove }: {
  label: string; index: number; length: number; change: (index: number) => void; remove: () => void
}) {
  return <div className="content-controls" aria-label={label}>
    <button type="button" className={quiet} disabled={index === 0} onClick={() => change(index - 1)} aria-label={label + ' 위로'}>위로</button>
    <button type="button" className={quiet} disabled={index === length - 1} onClick={() => change(index + 1)} aria-label={label + ' 아래로'}>아래로</button>
    <button type="button" className={quiet} onClick={remove} aria-label={label + ' 삭제'}>삭제</button>
  </div>
}

function Metadata({ value, update }: {
  value: { title: string; source: string | null; description: string | null }
  update: (change: Partial<typeof value>) => void
}) {
  return <div className="content-fields">
    <label>제목<input required maxLength={200} value={value.title} onChange={(e) => update({ title: e.target.value })} /></label>
    <label>출처<input maxLength={500} value={value.source ?? ''} onChange={(e) => update({ source: e.target.value || null })} /></label>
    <label className="admin-wide">설명<textarea rows={2} maxLength={3000} value={value.description ?? ''}
      onChange={(e) => update({ description: e.target.value || null })} /></label>
  </div>
}

function Specs({ id, rows, change }: { id: string; rows: EditableContent['specs']; change: (rows: EditableContent['specs']) => void }) {
  const [query, setQuery] = useState('')
  const [choices, setChoices] = useState<AdminEquipment[]>([])
  const [source, setSource] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function search() {
    setBusy(true)
    setMessage('')
    try {
      const data = await adminFetch<{ items: AdminEquipment[] }>('/equipment?' + new URLSearchParams({ q: query }))
      const items = data.items.filter((item) => item.id !== id)
      setChoices(items)
      setSource(items[0]?.id ?? '')
      if (!items.length) setMessage('검색 결과가 없습니다.')
    } catch (error) { setMessage((error as Error).message) } finally { setBusy(false) }
  }
  async function copy() {
    setBusy(true)
    try {
      const item = await adminFetch<AdminDetail>(equipmentApi(source))
      if (!item.content.specs.length) return setMessage('선택한 장비에 제원표가 없습니다.')
      if (rows.length && !window.confirm('작성 중인 제원표를 선택한 장비의 제원표로 교체할까요?')) return
      change(item.content.specs)
      setMessage('제원표를 복사했습니다.')
    } catch (error) { setMessage((error as Error).message) } finally { setBusy(false) }
  }
  return <>
    <div className="content-controls content-insert">
      <label>원본 장비 검색<input value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <button type="button" className={quiet} disabled={busy} onClick={() => void search()}>장비 찾기</button>
      {choices.length > 0 && <><label>원본 장비<select value={source} onChange={(e) => setSource(e.target.value)}>
        {choices.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.model ?? item.categoryLabel}</option>)}
      </select></label><button type="button" className={quiet} disabled={busy || !source} onClick={() => void copy()}>제원표 복사</button></>}
    </div>
    {message && <p role="status">{message}</p>}
    <ol className="content-list">{rows.map((row, index) => <li key={index} className="content-row">
      <div className="content-fields">
        <label>제원 항목명<input required maxLength={200} value={row.label}
          onChange={(e) => change(rows.map((item, i) => i === index ? { ...item, label: e.target.value } : item))} /></label>
        <label>제원값 및 단위<input maxLength={1000} value={row.value}
          onChange={(e) => change(rows.map((item, i) => i === index ? { ...item, value: e.target.value } : item))} /></label>
      </div>
      <RowActions label={`제원 ${index + 1}행`} index={index} length={rows.length}
        change={(position) => change(move(rows, index, position))}
        remove={() => change(rows.filter((_, i) => i !== index))} />
    </li>)}</ol>
    <button type="button" className={quiet} disabled={rows.length >= 100}
      onClick={() => change([...rows, { label: '', value: '' }])}>제원 행 추가</button>
  </>
}

function VideoList({ rows, change }: { rows: EditableContent['videos']; change: (rows: EditableContent['videos']) => void }) {
  return <>
    <ol className="content-list">{rows.map((row, index) => {
      const url = youtubeSource(row.url)
      const update = (patch: Partial<typeof row>) => change(rows.map((item, i) => i === index ? { ...item, ...patch } : item))
      return <li key={index} className="content-row">
        <Metadata value={row} update={update} />
        <label>유튜브 URL<input required type="url" maxLength={2048} value={row.url} aria-invalid={Boolean(row.url && !url)}
          onChange={(e) => update({ url: e.target.value })} /></label>
        {row.url && !url && <p role="alert">유튜브 원본 영상 주소를 입력하세요.</p>}
        {url && <a href={url} target="_blank" rel="noreferrer">원본 영상 열기</a>}
        <RowActions label={`영상 ${index + 1}`} index={index} length={rows.length} change={(position) => change(move(rows, index, position))}
          remove={() => change(rows.filter((_, i) => i !== index))} />
      </li>
    })}</ol>
    <button type="button" className={quiet} disabled={rows.length >= 50}
      onClick={() => change([...rows, { ...blankMetadata, url: '' }])}>영상 추가</button>
  </>
}

type Upload = (kind: UploadKind, file: File) => Promise<string>

function DocumentRow({ id, row, update, upload, disabled }: {
  id: string; row: EditableDocument; update: (patch: Partial<EditableDocument>) => void; upload: Upload; disabled: boolean
}) {
  const [pdf, setPdf] = useState<PdfResource>()
  const [target, setTarget] = useState<EditableDocument['mode']>()
  const mode = target ?? row.mode
  const related = row.section === 'related'
  function switchMode(next: EditableDocument['mode']) {
    if (next === row.mode) return setTarget(undefined)
    if ((row.fileId || row.document) && !window.confirm('제작 방식을 변경하면 현재 문서 또는 PDF 연결이 사라집니다. 계속할까요?')) return
    if (next === 'upload') setTarget('upload')
    else {
      setTarget(undefined)
      update({ mode: 'web', fileId: null, document: emptyDocument, schemaVersion: 1, footnotes: [] })
    }
  }
  return <>
    <Metadata value={row} update={update} />
    {!related && <label>제작 방식<select value={mode} onChange={(e) => switchMode(e.target.value as EditableDocument['mode'])}>
      <option value="web">웹 문서 작성</option><option value="upload">PDF 직접 업로드</option>
    </select></label>}
    {mode === 'web' ? <Suspense fallback={<p role="status">문서 편집기를 불러오는 중…</p>}><DocumentEditor id={id} value={row.document} disabled={disabled || row.schemaVersion !== 1}
      upload={upload} footnotes={row.footnotes ?? []} onChange={(document, footnotes) => update({ document, footnotes })} /></Suspense> : <>
      {target && <p className="muted">PDF를 업로드하면 제작 방식이 변경됩니다.</p>}
      {row.fileId && <PdfActions label="PDF 미리보기" resource={{ source: assetUrl(id, row.fileId), title: row.title, name: pdfName(row.title) }}
        open={() => setPdf({ source: assetUrl(id, row.fileId!), title: row.title, name: pdfName(row.title) })} />}
      {pdf && <PdfDialog resource={pdf} close={() => setPdf(undefined)} />}
      <FileInput kind="uploaded_pdf" disabled={disabled} onUpload={async (file) => {
        const fileId = await upload('uploaded_pdf', file)
        update({ mode: 'upload', fileId, document: null, schemaVersion: null, footnotes: [] })
        setTarget(undefined)
      }} />
    </>}
  </>
}

export function ContentSections({ id, active, content, change, upload, disabled }: {
  id: string; active: EditorSection; content: EditableContent; change: (patch: Partial<EditableContent>) => void
  upload: Upload; disabled: boolean
}) {
  function changeSection(section: ContentSection, items: EditableDocument[]) {
    change({ documents: [...content.documents.filter((item) => item.section !== section), ...items]
      .sort((a, b) => a.section.localeCompare(b.section)) })
  }
  return <>
    <section hidden={active !== 'specs'} className="card admin-panel content-section"><h2>장비 제원</h2>
      <Specs id={id} rows={content.specs} change={(specs) => change({ specs })} />
    </section>
    <section hidden={active !== 'videos'} className="card admin-panel content-section"><h2>시연영상</h2>
      <VideoList rows={content.videos} change={(videos) => change({ videos })} />
    </section>
    {Object.entries(contentLabels).map(([key, label]) => {
      const section = key as ContentSection
      const items = content.documents.filter((item) => item.section === section)
      return <section hidden={active !== section} key={key} className="card admin-panel content-section">
        <h2>{label}</h2>
        <ol className="content-list">{items.map((row, index) => <li className="content-row" key={row.key}>
          <DocumentRow id={id} row={row} upload={upload} disabled={disabled} update={(patch) => changeSection(section,
            items.map((item) => item.key === row.key ? { ...item, ...patch } : item))} />
          <RowActions label={`${label} ${index + 1}`} index={index} length={items.length}
            change={(position) => changeSection(section, move(items, index, position))}
            remove={() => {
              if (window.confirm('이 자료의 연결을 작업용 수정본에서 삭제할까요?')) changeSection(section, items.filter((item) => item.key !== row.key))
            }} />
        </li>)}</ol>
        <button type="button" className={quiet} disabled={content.documents.length >= 40} onClick={() => {
          const web = section !== 'related'
          changeSection(section, [...items, {
            ...blankMetadata, title: web ? label : '', key: crypto.randomUUID(), section,
            mode: web ? 'web' : 'upload', document: web ? emptyDocument : null, schemaVersion: web ? 1 : null, fileId: null,
          }])
        }}>{section === 'related' ? '관련 PDF 추가' : '문서 추가'}</button>
      </section>
    })}
  </>
}
