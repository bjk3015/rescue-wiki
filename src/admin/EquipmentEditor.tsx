import { PublishingPanel } from './PublishingPanel'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { AdminCategory, AdminDetail, BasicEquipment } from '../../shared/admin-equipment'
import { EquipmentPhoto } from '../public/EquipmentResults'
import { youtubeSource, type EditableContent, type UploadKind } from '../../shared/content-document'
import { ContentSections, editorSections, type EditorSection } from './ContentSections'
import { FileInput } from './FileInput'
import { adminFetch, assetUrl, editUrl, equipmentApi, mutate } from './admin-client'

interface Fields {
  name: string
  manufacturer: string
  model: string
  categoryId: number
  serviceLife: string
  note: string
  aliases: string
}
const fieldsFrom = (item?: AdminDetail): Fields => ({
  name: item?.name ?? '', manufacturer: item?.manufacturer ?? '', model: item?.model ?? '',
  categoryId: item?.categoryId ?? 0, serviceLife: item?.serviceLife?.toString() ?? '',
  note: item?.note ?? '', aliases: item?.aliases.join('\n') ?? '',
})
const payload = (fields: Fields): BasicEquipment => ({
  ...fields, manufacturer: fields.manufacturer || null, model: fields.model || null, note: fields.note || null,
  serviceLife: fields.serviceLife ? Number(fields.serviceLife) : null,
  aliases: fields.aliases.split('\n').map((value) => value.trim()).filter(Boolean),
})

function valid(fields: Fields) {
  const aliases = payload(fields).aliases
  return Boolean(fields.name.trim() && fields.categoryId && aliases.length <= 40
    && aliases.every((alias) => alias.length <= 200)
    && (!fields.serviceLife || (Number.isSafeInteger(Number(fields.serviceLife)) && Number(fields.serviceLife) > 0)))
}

function CategoryPicker({ categories, value, onChange }: {
  categories: AdminCategory[]; value: number; onChange: (id: number) => void
}) {
  const trail: number[] = []
  let current = categories.find(({ id }) => id === value)
  while (current) {
    trail.unshift(current.id)
    const parent = current.parentId
    current = categories.find(({ id }) => id === parent)
  }
  const levels = [null, ...trail].filter((parent) => categories.some(({ parentId }) => parentId === parent))
  const labels = ['중분류', '소분류', '세분류', '세세분류']
  return <fieldset className="admin-wide">
    <legend>장비 분류</legend>
    <div className="admin-category">{levels.map((parent, level) => <label key={parent ?? 'root'}>
      {labels[level]}<select required={level === 0} value={trail[level] ?? ''} onChange={(event) => onChange(Number(event.target.value) || parent || 0)}>
        <option value="">선택</option>
        {categories.filter(({ parentId }) => parentId === parent).map((category) =>
          <option key={category.id} value={category.id}>{category.name}({category.code})</option>)}
      </select>
    </label>)}</div>
  </fieldset>
}

export function EquipmentEditor({ item, categories, expired, renew }: { item?: AdminDetail; categories: AdminCategory[]; expired?: boolean; renew?: () => Promise<void> }) {
  const [fields, setFields] = useState(() => fieldsFrom(item))
  const [content, setContent] = useState(() => item?.content)
  const [saved, setSaved] = useState(() => JSON.stringify({ fields: fieldsFrom(item), content: item?.content }))
  const [active, setActive] = useState<EditorSection>('basic')
  const [uploading, setUploading] = useState(false)
  const [latest, setLatest] = useState<AdminDetail>()
  const busy = useRef(false)
  const [revision, setRevision] = useState({ revisionId: item?.revisionId, editVersion: item?.editVersion })
  const [saving, setSaving] = useState(false)
  const registered = useRef(false)
  const [error, setError] = useState('')
  const [dirtyOnce, setDirtyOnce] = useState(false)
  const snapshot = JSON.stringify({ fields, content })
  const savedContent = (JSON.parse(saved) as { content?: EditableContent }).content
  const dirty = snapshot !== saved
  const canSave = valid(fields) && (!content || (content.specs.every((row) => row.label.trim())
    && content.documents.every((row) => row.title.trim() && (row.mode !== 'upload' || row.fileId))
    && content.videos.every((row) => row.title.trim() && (youtubeSource(row.url)
      || savedContent?.videos.some((video) => JSON.stringify(video) === JSON.stringify(row))))))
  const id = item?.id

  function changeContent(patch: Partial<EditableContent>) {
    setDirtyOnce(true)
    setContent((previous) => previous && { ...previous, ...patch, footnoteEdits: true })
  }

  useEffect(() => {
    if (!dirty && !saving && !uploading) return
    const warn = (event: BeforeUnloadEvent) => { if (!registered.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, saving, uploading])

  const save = useCallback(async () => {
    if (!id || !dirty || !canSave || busy.current || expired) return
    busy.current = true
    setSaving(true)
    setError('')
    setLatest(undefined)
    try {
      const next = await mutate<{ revisionId: string; editVersion: number }>(equipmentApi(id), 'PUT', {
        ...payload(fields), ...revision, content: JSON.stringify(content) !== JSON.stringify((JSON.parse(saved) as { content?: EditableContent }).content) ? content : undefined,
      })
      setRevision(next)
      setSaved(snapshot)
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }, [id, dirty, canSave, expired, fields, revision, content, saved, snapshot])

  useEffect(() => {
    if (!id || !dirty || !canSave || saving || uploading || error || expired) return
    const timeout = window.setTimeout(() => void save(), 650)
    return () => window.clearTimeout(timeout)
  }, [id, dirty, canSave, saving, uploading, error, expired, save])

  async function upload(kind: UploadKind, file: File) {
    if (!id || !revision.revisionId || revision.editVersion === undefined || busy.current || expired)
      throw new Error('진행 중인 저장이나 인증 상태를 확인하고 다시 시도하세요.')
    busy.current = true
    setUploading(true)
    try {
      const params = new URLSearchParams({ kind, name: file.name, revisionId: revision.revisionId, editVersion: String(revision.editVersion) })
      const asset = await adminFetch<{ id: string }>(equipmentApi(id) + '/files?' + params, {
        method: 'POST', body: file, headers: { 'Content-Type': file.type, 'X-Rescue-CSRF': '1' },
      })
      return asset.id
    } finally {
      busy.current = false
      setUploading(false)
    }
  }

  function preview(published: boolean) {
    if (!id || ((dirty || saving || uploading || error) && !window.confirm('저장되지 않은 변경이 있습니다. 마지막으로 저장된 버전을 새 탭에서 볼까요?'))) return
    window.open(editUrl(id) + '/preview' + (published ? '?version=published' : ''), '_blank', 'noopener,noreferrer')
  }

  async function fetchLatest() {
    if (!id) return
    try { setLatest(await adminFetch<AdminDetail>(equipmentApi(id))) }
    catch (reason) { setError((reason as Error).message) }
  }

  function update<K extends keyof Fields>(field: K, value: Fields[K]) {
    setDirtyOnce(true)
    setFields((previous) => ({ ...previous, [field]: value }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (item || saving || !canSave) return
    setSaving(true)
    setError('')
    try {
      const created = await mutate<{ id: string }>('/equipment', 'POST', payload(fields))
      registered.current = true
      window.location.replace(editUrl(created.id))
    } catch (reason) {
      setError((reason as Error).message)
      setSaving(false)
    }
  }

  const editingDisabled = uploading || Boolean(expired)
  const omitted = Number(new URLSearchParams(window.location.search).get('omitted'))
  const hasDraft = item && (item.draftId !== null || revision.revisionId !== item.revisionId)
  return <div className="admin-stack">
    <header className="admin-title"><div>
      <a href="/admin/equipment">장비 관리</a>
      <h1>{item ? '장비 수정' : '신규 장비 등록'}</h1>
      {item && <a href={editUrl(item.id) + '/history'}>수정이력</a>}
    </div></header>
    {item && omitted > 0 && <p role="status">복제 완료. 대표사진, 본문 사진 또는 업로드 PDF 연결 {omitted}건은 새 장비에서 제외되었습니다.</p>}
    {item && <section className="card admin-panel admin-versions" aria-label="장비 공개 상태">
      <EquipmentPhoto key={String(content?.coverId)} id={content?.coverId ?? null} assetPath={(asset) => assetUrl(item.id, asset)} />
      <div>
        <p><strong>현재 공개본</strong> {item.publishedName ?? '비공개'}</p>
        <p><strong>작업용 수정본</strong> {hasDraft ? '있음' : '첫 변경을 저장하면 생성됩니다.'}</p>
        <div className="admin-actions">
          {item.publicationId && <button type="button" className="button button-quiet" onClick={() => preview(true)}>공개본 미리보기</button>}
          <button type="button" className="button button-quiet" onClick={() => preview(false)}>{hasDraft ? '수정본' : '현재 데이터'} 미리보기</button>
        </div>
      </div>
    </section>}
    {item && <section className="card admin-panel content-save">
      <div className="admin-actions">
        <p role="status">{uploading ? '파일 업로드 중…' : saving ? '저장 중…' : error ? '저장 실패'
          : dirty && !canSave ? '저장 대기 · 필수 입력과 파일을 확인하세요.'
          : dirty ? '자동 임시저장 대기 중…' : dirtyOnce ? '저장 완료' : '변경사항은 자동 임시저장됩니다.'}</p>
        <button type="button" className="button button-primary" disabled={!dirty || !canSave || saving || editingDisabled}
          onClick={() => void save()}>{error ? '저장 다시 시도' : '지금 저장'}</button>
        {error && <button type="button" className="button button-quiet" disabled={Boolean(expired)}
          onClick={() => void fetchLatest()}>최신 버전 확인</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {latest && <div>
        <p>서버의 최신 버전은 {latest.editVersion}입니다. 장비명은 {latest.name}입니다.</p>
        <a href={editUrl(item.id) + '/preview'} target="_blank" rel="noreferrer">최신 저장본 미리보기</a>
        <button type="button" className="button button-quiet" onClick={() => {
          if (!window.confirm('현재 화면의 입력으로 서버의 최신 수정본을 덮어쓸까요?')) return
          setRevision({ revisionId: latest.revisionId, editVersion: latest.editVersion })
          setSaved(JSON.stringify({ fields: fieldsFrom(latest), content: latest.content }))
          setLatest(undefined)
          setError('')
        }}>현재 입력으로 재시도</button>
      </div>}
      {expired && <p role="alert">인증이 만료되었습니다. 입력은 이 탭에 남아 있습니다. 탭을 닫거나 새로고침하면 미저장 입력을 복구할 수 없습니다.
        {' '}<a href="/admin" target="_blank" rel="noreferrer">새 탭에서 다시 로그인</a>
        {' '}<button type="button" className="button button-quiet" onClick={() => void renew?.().then(() => setError(''), (reason: Error) => setError(reason.message))}>인증 다시 확인</button>
      </p>}
    </section>}
    {item && <nav className="card admin-panel content-nav" aria-label="편집 구역">
      {Object.entries(editorSections).map(([key, label]) => <button key={key} type="button" className="button button-quiet"
        aria-pressed={active === key} onClick={() => setActive(key as EditorSection)}>{label}</button>)}
    </nav>}
    <form className="card admin-panel admin-form" hidden={active !== 'basic'} onSubmit={submit}>
      <h2 className="admin-wide">기본정보</h2>
      <label className="admin-wide">공식 장비명<input value={fields.name} maxLength={200} required onChange={(event) => update('name', event.target.value)} /></label>
      <label>제조사<input value={fields.manufacturer} maxLength={200} onChange={(event) => update('manufacturer', event.target.value)} /></label>
      <label>모델명<input value={fields.model} maxLength={200} onChange={(event) => update('model', event.target.value)} /></label>
      <CategoryPicker categories={categories} value={fields.categoryId} onChange={(value) => update('categoryId', value)} />
      <label>내용연수 (년)<input type="number" min={1} step={1} value={fields.serviceLife} onChange={(event) => update('serviceLife', event.target.value)} /></label>
      <label className="admin-wide">검색용 별칭 <span className="muted">한 줄에 하나씩, 최대 40개</span>
        <textarea rows={3} value={fields.aliases} onChange={(event) => update('aliases', event.target.value)} />
      </label>
      <label className="admin-wide">수정 메모<textarea rows={3} maxLength={2000} value={fields.note} onChange={(event) => update('note', event.target.value)} /></label>
      {item && <div className="admin-wide content-row">
        <h3>대표사진</h3>
        <FileInput kind="cover" disabled={editingDisabled} onUpload={async (file) => changeContent({ coverId: await upload('cover', file) })} />
        {content?.coverId && <><img className="admin-cover-preview" src={assetUrl(item.id, content.coverId)} alt="연결된 대표사진" /><button type="button" className="button button-quiet"
          onClick={() => changeContent({ coverId: null })}>대표사진 연결 해제</button></>}
      </div>}
      {!item && <div className="admin-wide admin-actions">
        <button className="button button-primary" disabled={saving || !canSave}>등록 및 임시저장</button>
        {error && <p role="alert">{error}</p>}
      </div>}
    </form>
    {item && content && <div inert={uploading}><ContentSections id={item.id} active={active} content={content}
      change={changeContent} upload={upload} disabled={editingDisabled} /></div>}
    {item && <PublishingPanel key={`${revision.revisionId}:${revision.editVersion}:${dirty}`} id={item.id} slug={item.slug}
      revisionId={revision.revisionId} editVersion={revision.editVersion} publicationId={item.publicationId}
      disabled={dirty || saving || uploading || Boolean(expired) || Boolean(error)} draft={Boolean(hasDraft)}
      name={fields.name} model={fields.model || null} />}
  </div>
}
