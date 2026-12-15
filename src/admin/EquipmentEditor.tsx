import { PublishingPanel } from './PublishingPanel'
import { useUnsavedWarning } from './useUnsavedWarning'
import { useRef, useState, type FormEvent } from 'react'
import type { AdminCategory, AdminDetail, BasicEquipment } from '../../shared/admin-equipment'
import { EquipmentPhoto } from '../public/EquipmentResults'
import { youtubeSource, type EditableContent, type UploadKind } from '../../shared/content-document'
import { ContentSections, editorSections, type EditorSection } from './ContentSections'
import { FileInput } from './FileInput'
import { adminFetch, assetUrl, editUrl, equipmentApi, mutate, useAdminData } from './admin-client'

interface Fields {
  name: string
  manufacturer: string
  model: string
  categoryId: number
  serviceLife: string
  note: string
  aliases: string
  departmentIds: string[]
  departmentsPublic: boolean
}
const fieldsFrom = (item?: AdminDetail): Fields => ({
  name: item?.name ?? '', manufacturer: item?.manufacturer ?? '', model: item?.model ?? '',
  categoryId: item?.categoryId ?? 0, serviceLife: item?.serviceLife?.toString() ?? '',
  note: item?.note ?? '', aliases: item?.aliases.join('\n') ?? '',
  departmentIds:item?.departmentIds ?? [], departmentsPublic:item?.departmentsPublic ?? false,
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
  const departments = useAdminData<{id:string;name:string;stationName:string;active:number}[]>('/equipment-departments')
  const [fields, setFields] = useState(() => fieldsFrom(item))
  const [content, setContent] = useState(() => item?.content)
  const [saved, setSaved] = useState(() => JSON.stringify({ fields: fieldsFrom(item), content: item?.content }))
  const [active, setActive] = useState<EditorSection>('basic')
  const [uploading, setUploading] = useState(false)
  const [latest, setLatest] = useState<AdminDetail>()
  const busy = useRef(false)
  const [revision, setRevision] = useState({ revisionId: item?.revisionId, editVersion: item?.editVersion })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedOnce, setSavedOnce] = useState(false)
  const [uploaded, setUploaded] = useState(false)
  const [publishing,setPublishing] = useState(false)
  const [publishStatus,setPublishStatus] = useState('')
  const [publication, setPublication] = useState({ id: item?.publicationId ?? null, name: item?.publishedName })
  const snapshot = JSON.stringify({ fields, content })
  const savedContent = (JSON.parse(saved) as { content?: EditableContent }).content
  const dirty = snapshot !== saved
  const canSave = valid(fields) && (!content || (content.specs.every((row) => row.label.trim())
    && content.documents.every((row) => row.title.trim() && (row.mode !== 'upload' || row.fileId))
    && content.videos.every((row) => row.title.trim() && (youtubeSource(row.url)
      || savedContent?.videos.some((video) => JSON.stringify(video) === JSON.stringify(row))))))
  const id = item?.id

  function changeContent(patch: Partial<EditableContent>) {
    setContent((previous) => previous && { ...previous, ...patch, footnoteEdits: true })
  }

  const allowNavigation = useUnsavedWarning(dirty || saving || uploading)

  async function save() {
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
      setSavedOnce(true)
      setUploaded(false)
      return next
    } catch (reason) {
      setError((reason as Error).message)
      return null
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  async function saveAndPublish() {
    if (!id || !canSave || uploading || expired || !window.confirm('사용자 화면과 공개할 연결 자료를 확인했습니까? 저장한 뒤 장비정보를 게시합니다.')) return
    setPublishing(true);setPublishStatus('')
    try {
      const next = dirty ? await save() : revision
      if (!next?.revisionId) return
      const expected = {revisionId:next.revisionId,editVersion:next.editVersion,publicationId:publication.id}
      await mutate(equipmentApi(id)+'/publish','POST',expected)
      setPublication({id:next.revisionId,name:fields.name})
      setPublishStatus('장비정보를 게시했습니다. 통합 PDF 상태를 확인 중입니다.')
      try {
        const review = await adminFetch<{revisionId:string;editVersion:number;state:string}|null>(equipmentApi(id)+'/pdf')
        if (review?.revisionId!==next.revisionId || review.editVersion!==next.editVersion || review.state!=='ready') {
          await mutate(equipmentApi(id)+'/pdf','POST',{...expected,publicationId:next.revisionId})
          setPublishStatus('장비정보를 게시했습니다. 통합 PDF 갱신을 시작했습니다. 아래에서 완료 상태를 확인하세요.')
        } else setPublishStatus('장비정보를 게시했습니다. 동일한 통합 PDF를 재사용했습니다.')
      } catch (reason) {setPublishStatus(`장비정보는 게시됐습니다. 통합 PDF 갱신은 실패했습니다: ${(reason as Error).message} 아래에서 PDF만 다시 시도하세요.`)}
    } catch (reason) {setError((reason as Error).message)}
    finally {setPublishing(false)}
  }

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
      setUploaded(true)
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
    setFields((previous) => ({ ...previous, [field]: value }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (item) { await save(); return }
    if (saving || !canSave) return
    setSaving(true)
    setError('')
    try {
      const created = await mutate<{ id: string }>('/equipment', 'POST', payload(fields))
      allowNavigation.current = true
      window.location.replace(editUrl(created.id))
    } catch (reason) {
      setError((reason as Error).message)
      setSaving(false)
    }
  }

  const editingDisabled = uploading || Boolean(expired)
  const omitted = Number(new URLSearchParams(window.location.search).get('omitted'))
  const hasDraft = Boolean(item && revision.revisionId !== publication.id &&
    (item.draftId || revision.revisionId !== item.revisionId))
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
        <p><strong>현재 공개본</strong> {publication.name ?? '비공개'}</p>
        <p><strong>작업용 수정본</strong> {hasDraft ? '있음' : '첫 변경을 저장하면 생성됩니다.'}</p>
        <div className="admin-actions">
          {publication.id && <button type="button" className="button button-quiet" onClick={() => preview(true)}>공개본 미리보기</button>}
          <button type="button" className="button button-quiet" onClick={() => preview(false)}>{hasDraft ? '수정본' : '현재 데이터'} 미리보기</button>
        </div>
      </div>
    </section>}
    {item && <section className="card admin-panel content-save">
      <div className="admin-actions">
        <p role="status">{uploading ? '파일 업로드 중…' : saving ? '저장 중…' : error ? '저장 실패'
          : dirty && !canSave ? '저장 대기 · 필수 입력과 파일을 확인하세요.'
          : dirty ? uploaded ? '파일 업로드 완료 · 연결을 저장하세요.' : '저장하지 않은 변경사항이 있습니다.'
          : savedOnce ? '저장 완료' : '변경사항은 저장 버튼을 눌러 반영합니다.'}</p>
        <button type="button" className="button button-primary" disabled={!dirty || !canSave || saving || editingDisabled}
          onClick={() => void save()}>{error ? '저장 다시 시도' : '임시저장'}</button>
        <button type="button" className="button button-primary" disabled={!canSave || saving || publishing || editingDisabled} onClick={() => void saveAndPublish()}>{publishing?'저장 및 게시 중…':'저장 및 게시'}</button>
        {error && <button type="button" className="button button-quiet" disabled={Boolean(expired)}
          onClick={() => void fetchLatest()}>최신 버전 확인</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {publishStatus && <p role="status">{publishStatus}</p>}
      {latest && <div>
        <p>서버의 최신 버전은 {latest.editVersion}입니다. 장비명은 {latest.name}입니다.</p>
        <a href={editUrl(item.id) + '/preview'} target="_blank" rel="noreferrer">최신 저장본 미리보기</a>
        <button type="button" className="button button-quiet" onClick={() => {
          if (!window.confirm('현재 화면의 입력으로 서버의 최신 수정본을 덮어쓸까요?')) return
          setRevision({ revisionId: latest.revisionId, editVersion: latest.editVersion })
          setPublication({ id: latest.publicationId, name: latest.publishedName })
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
      <fieldset className="admin-wide"><legend>보유 부서</legend>
        <p className="muted">같은 장비정보에 여러 구조대·안전센터를 연결할 수 있습니다. 공개 여부는 게시된 버전에만 적용됩니다.</p>
        {departments?.error && <p role="alert">부서 목록을 불러오지 못했습니다: {departments.error}</p>}
        <div className="equipment-department-options">{departments?.data?.filter((unit) => unit.active || fields.departmentIds.includes(unit.id)).map((unit) =>
          <label key={unit.id}><input type="checkbox" checked={fields.departmentIds.includes(unit.id)} onChange={(event) =>
            update('departmentIds',event.target.checked?[...fields.departmentIds,unit.id]:fields.departmentIds.filter((id)=>id!==unit.id))} />
            {unit.stationName} · {unit.name}{unit.active ? '' : ' (비활성)'}</label>)}</div>
        <label className="equipment-department-public"><input type="checkbox" checked={fields.departmentsPublic}
          onChange={(event)=>update('departmentsPublic',event.target.checked)} />보유 부서 정보를 사용자에게 공개</label>
        <p className="muted">공개하지 않으면 부서별 목록에 이 장비가 표시되지 않습니다. 전체 부서 목록에서는 기존처럼 표시됩니다.</p>
      </fieldset>
      <label>내용연수 (년)<input type="number" min={1} step={1} value={fields.serviceLife} onChange={(event) => update('serviceLife', event.target.value)} /></label>
      <label className="admin-wide">검색용 별칭 <span className="muted">한 줄에 하나씩, 최대 40개</span>
        <textarea rows={3} value={fields.aliases} onChange={(event) => update('aliases', event.target.value)} />
      </label>
      <label className="admin-wide">수정 메모<textarea rows={3} maxLength={2000} value={fields.note} onChange={(event) => update('note', event.target.value)} /></label>
      {item && <div className="admin-wide content-row">
        <h3>대표사진</h3>
        <FileInput kind="cover" disabled={editingDisabled} onUpload={async (file) => changeContent({ coverId: await upload('cover', file) })} />
        {content?.coverId && <><EquipmentPhoto id={content.coverId} assetPath={(asset) => assetUrl(item.id, asset)} /><button type="button" className="button button-quiet"
          onClick={() => changeContent({ coverId: null })}>대표사진 연결 해제</button></>}
      </div>}
      {!item && <div className="admin-wide admin-actions">
        <button className="button button-primary" disabled={saving || !canSave}>등록 및 저장</button>
        {error && <p role="alert">{error}</p>}
      </div>}
    </form>
    {item && content && <div inert={uploading}><ContentSections id={item.id} active={active} content={content}
      change={changeContent} upload={upload} disabled={editingDisabled} /></div>}
    {item && <PublishingPanel key={`${revision.revisionId}:${revision.editVersion}:${dirty}`} id={item.id} slug={item.slug}
      revisionId={revision.revisionId} editVersion={revision.editVersion} publicationId={publication.id}
      onPublish={() => setPublication({id: revision.revisionId!, name:fields.name})}
      disabled={dirty || saving || uploading || Boolean(expired) || Boolean(error)} draft={Boolean(hasDraft)}
      name={fields.name} model={fields.model || null} hidePublish />}
  </div>
}
