import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { AdminCategory, AdminDetail, BasicEquipment } from '../../shared/admin-equipment'
import { EquipmentPhoto } from '../public/EquipmentResults'
import { assetUrl, editUrl, equipmentApi, mutate } from './admin-client'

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

export function EquipmentEditor({ item, categories }: { item?: AdminDetail; categories: AdminCategory[] }) {
  const [fields, setFields] = useState(() => fieldsFrom(item))
  const [saved, setSaved] = useState(() => fieldsFrom(item))
  const [revision, setRevision] = useState({ revisionId: item?.revisionId, editVersion: item?.editVersion })
  const [saving, setSaving] = useState(false)
  const registered = useRef(false)
  const [error, setError] = useState('')
  const [dirtyOnce, setDirtyOnce] = useState(false)
  const dirty = JSON.stringify(fields) !== JSON.stringify(saved)
  const canSave = valid(fields)
  const id = item?.id

  useEffect(() => {
    if (!dirty && !saving) return
    const warn = (event: BeforeUnloadEvent) => { if (!registered.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, saving])

  useEffect(() => {
    if (!id || !dirty || !canSave || saving || error) return
    const timeout = window.setTimeout(() => {
      setSaving(true)
      mutate<{ revisionId: string; editVersion: number }>(equipmentApi(id), 'PUT', { ...payload(fields), ...revision })
        .then((next) => {
          setRevision(next)
          setSaved(fields)
        }, (reason: Error) => setError(reason.message))
        .finally(() => setSaving(false))
    }, 550)
    return () => window.clearTimeout(timeout)
  }, [id, dirty, canSave, saving, error, fields, revision])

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

  const hasDraft = item && (item.draftId !== null || revision.revisionId !== item.revisionId)
  return <div className="admin-stack">
    <header className="admin-title"><div>
      <a href="/admin/equipment">장비 관리</a>
      <h1>{item ? '장비 수정' : '신규 장비 등록'}</h1>
    </div></header>
    {item && <section className="card admin-panel admin-versions" aria-label="장비 공개 상태">
      <EquipmentPhoto key={String(item.coverId)} id={item.coverId} assetPath={(asset) => assetUrl(item.id, asset)} />
      <div>
        <p><strong>현재 공개본</strong> {item.publishedName ?? '비공개'}</p>
        <p><strong>작업용 수정본</strong> {hasDraft ? '있음' : '첫 변경을 저장하면 생성됩니다.'}</p>
        <div className="admin-actions">
          {item.publicationId && <a className="button button-quiet" href={editUrl(item.id) + '/preview?version=published'}>공개본 미리보기</a>}
          <a className="button button-quiet" href={editUrl(item.id) + '/preview'}>{hasDraft ? '수정본' : '현재 데이터'} 미리보기</a>
        </div>
      </div>
    </section>}
    <form className="card admin-panel admin-form" onSubmit={submit}>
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
      <p className="admin-wide muted">대표사진은 자료 관리 단계에서 등록할 수 있습니다.</p>
      <div className="admin-wide admin-actions">
        <p role="status">{saving ? '저장 중…' : error ? '저장 실패'
          : dirty && !canSave ? '장비명, 분류, 내용연수 및 별칭 입력을 확인하세요.'
          : item && dirty ? '자동 임시저장 대기 중…' : item && dirtyOnce ? '저장 완료'
          : item ? '변경사항은 자동 임시저장됩니다.' : '비공개 상태로 등록합니다.'}</p>
        {!item && <button className="button button-primary" disabled={saving || !canSave}>등록 및 임시저장</button>}
        {item && error && <>
          <button className="button button-quiet" type="button" onClick={() => setError('')}>저장 다시 시도</button>
          <button className="button button-quiet" type="button" onClick={() => window.location.reload()}>최신 데이터 불러오기</button>
        </>}
      </div>
      {error && <p role="alert" className="admin-wide">{error}</p>}
    </form>
    {item && <section className="card admin-panel">
      <h2>게시 상태</h2>
      <p className="muted">{item.publishable && !dirtyOnce ? 'PDF 생성 및 검토 기능이 연결되면 게시할 수 있습니다.'
        : '게시하려면 승인된 통합 PDF와 연결 자료가 필요합니다.'}</p>
      <button type="button" className="button button-primary" disabled>게시</button>
    </section>}
  </div>
}
