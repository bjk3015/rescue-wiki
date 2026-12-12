import { FavoriteButton, useSiteSettings } from './VisitorTools'
import { useEffect, useState } from 'react'
import { Grid2X2, List, ImageOff } from 'lucide-react'
import { filePath, type EquipmentSummary } from '../../shared/public-equipment'
import { EmptyState } from '../components/EmptyState'
import { equipmentPath } from './public-paths'

const preference = 'rescue-wiki-equipment-view'
const views = [
  { value: 'cards', label: '카드형', Icon: Grid2X2 },
  { value: 'list', label: '목록형', Icon: List },
] as const

export function EquipmentPhoto({ id, assetPath = filePath }: { id: string | null; assetPath?: typeof filePath }) {
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(false)
  useEffect(() => {
    if (!zoom) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setZoom(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [zoom])
  return (
    <>
      <div className="equipment-photo">
        {id && !failed
          ? <button type="button" className="photo-zoom-trigger" onClick={() => setZoom(true)} aria-label="대표사진 확대 열람"><img src={assetPath(id)} alt="대표사진" onError={() => setFailed(true)} /></button>
          : <span><ImageOff size={24} aria-hidden="true" /> 대표사진 없음</span>}
      </div>
      {zoom && id && <div className="photo-zoom-overlay" role="presentation" onClick={() => setZoom(false)}><div role="dialog" aria-modal="true" aria-label="대표사진 확대 열람" onClick={event => event.stopPropagation()}><button type="button" className="button button-quiet" onClick={() => setZoom(false)}>닫기</button><img src={assetPath(id)} alt="확대된 대표사진" /></div></div>}
    </>
  )
}

export function EquipmentResults({ equipment, emptyTitle, emptyDescription }: {
  equipment: EquipmentSummary[]
  emptyTitle: string
  emptyDescription: string
}) {
  const settings = useSiteSettings()
  const [preferred, setView] = useState<'cards' | 'list' | null>(() => {
    try {
      return localStorage.getItem(preference) === 'list' ? 'list' : localStorage.getItem(preference) === 'cards' ? 'cards' : null
    } catch {
      return null
    }
  })
  const view = preferred ?? settings.view
  const select = (value: 'cards' | 'list') => {
    setView(value)
    try {
      localStorage.setItem(preference, value)
    } catch {
      // 브라우저 저장소가 제한되어도 현재 화면에서는 전환할 수 있다.
    }
  }
  return (
    <>
      <div className="equipment-toolbar">
        <p role="status" className="muted">{equipment.length.toLocaleString('ko-KR')}건</p>
        <div className="view-switch" role="group" aria-label="보기 방식">
          {views.map(({ value, label, Icon }) => (
            <button key={value} className="button button-quiet" aria-pressed={view === value}
              onClick={() => select(value)}><Icon size={16} aria-hidden="true" />{label}</button>
          ))}
        </div>
      </div>
      {equipment.length === 0
        ? <EmptyState title={emptyTitle} description={emptyDescription} />
        : <ul className={`equipment-results equipment-${view}`}>
          {equipment.map((item) => (
            <li key={item.slug}>
              <div className="card equipment-link">
                <EquipmentPhoto id={item.coverId} />
                <div className="equipment-meta">
                  <h3><a href={equipmentPath(item.slug)}>{item.name}</a></h3>
                  <dl>
                    <div><dt>제조사</dt><dd>{item.manufacturer ?? '미등록'}</dd></div>
                    <div><dt>모델명</dt><dd>{item.model ?? '미등록'}</dd></div>
                    <div><dt>분류</dt><dd>{item.categoryLabel}</dd></div>
                  </dl>
                </div>
              </div>
              <FavoriteButton slug={item.slug} />
            </li>
          ))}
        </ul>}
    </>
  )
}
