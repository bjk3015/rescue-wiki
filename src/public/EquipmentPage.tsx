import { CorrectionForm, FavoriteButton, useRecordView, useSiteSettings } from './VisitorTools'
import { referenceFile } from '../../shared/operations'
import { PdfActions, PdfDialog, type PdfResource } from '../pdf/PdfDialog'
import { pdfName } from '../../shared/pdf'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { filePath, type EquipmentDetail } from '../../shared/public-equipment'
import { BackButton } from './BackButton'
import { EquipmentPhoto } from './EquipmentResults'
import { LoadNotice } from './EquipmentListings'
import { categoryPath } from './public-paths'
import { SafeDocument } from './SafeDocument'
import { usePublicData } from './use-public-data'

const sections = [
  ['specs', '장비 제원'],
  ['usage', '사용방법'],
  ['maintenance', '점검 및 정비방법'],
  ['precautions', '주의사항'],
  ['videos', '시연영상'],
  ['related', '관련 자료'],
] as const

function SectionContent({ section, item, assetPath, readPdf }: { section: typeof sections[number][0]; item: EquipmentDetail; assetPath: typeof filePath; readPdf: (resource: PdfResource) => void }) {
  const empty = <p className="muted">등록된 내용이 없습니다.</p>
  if (section === 'specs') return item.specs.length ? (
    <table className="spec-table">
      <thead><tr><th scope="col">항목</th><th scope="col">제원</th></tr></thead>
      <tbody>{item.specs.map((row, index) => (
        <tr key={index}><th scope="row">{row.label}</th><td>{row.value}</td></tr>
      ))}</tbody>
    </table>
  ) : empty
  if (section === 'videos') return item.videos.length ? (
    <ul className="document-items">{item.videos.map((video, index) => <li key={index}>
      <a href={video.url} target="_blank" rel="noreferrer">
        {video.title} <ExternalLink size={14} aria-label="새 탭에서 열기" />
      </a>
      {video.source && <p className="muted">{video.source}</p>}
      {video.description && <p>{video.description}</p>}
    </li>)}</ul>
  ) : empty

  const documents = item.documents.filter((document) => document.section === section
    && (document.document || document.fileId))
  return documents.length ? <ul className="document-items">{documents.map((document) => (
    <li key={document.id}>
      <h3>{document.title}</h3>
      {document.source && <p className="muted">{document.source}</p>}
      {document.description && <p>{document.description}</p>}
      {document.document && <SafeDocument document={document.document} imageIds={document.imageIds} assetPath={assetPath} footnotes={document.footnotes}
        openReference={(id, title) => {
          const note = document.footnotes.find(entry => entry.referenceId === id)
          readPdf({ title, name: pdfName(title), source: note?.version ? referenceFile(id,note.version) : `/api/references/${encodeURIComponent(id)}/pdf`, reference: true })
        }} />}
      {document.fileId && <PdfActions resource={resource(item, document.title, assetPath(document.fileId))}
        open={() => readPdf(resource(item, document.title, assetPath(document.fileId!)))} />}
    </li>
  ))}</ul> : empty
}

const resource = (item: EquipmentDetail, title: string, source: string) => ({ title, source, name: pdfName(item.name, item.model, title) })

function jumpToSection() {
  const id = window.location.hash.slice(1)
  if (!sections.some(([section]) => section === id)) return
  const target = document.getElementById(id)
  if (!(target instanceof HTMLDetailsElement)) return
  target.open = true
  target.scrollIntoView()
  target.querySelector('summary')?.focus({ preventScroll: true })
}

export function EquipmentArticle({ item, assetPath = filePath, backFallback }: { item: EquipmentDetail; assetPath?: typeof filePath; backFallback?: string }) {
  const [pdf, setPdf] = useState<PdfResource>()
  useEffect(() => {
    jumpToSection()
    window.addEventListener('hashchange', jumpToSection)
    return () => window.removeEventListener('hashchange', jumpToSection)
  }, [])

  const updated = new Date(item.updatedAt.replace(' ', 'T') + (/^\d{4}-\d{2}-\d{2}[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(item.updatedAt) ? 'Z' : ''))
  return (
    <article className="public-stack equipment-article">
      <BackButton fallback={backFallback ?? categoryPath(item.categoryPath)} />
      <header className="card equipment-basic">
        <h1>{item.name}</h1>
        <div className="equipment-basic-grid">
          <EquipmentPhoto id={item.coverId} assetPath={assetPath} />
          <dl className="basic-fields">
            <div><dt>제조사</dt><dd>{item.manufacturer ?? '미등록'}</dd></div>
            <div><dt>모델명</dt><dd>{item.model ?? '미등록'}</dd></div>
            {Boolean(item.departments?.length) && <div><dt>보유 부서</dt><dd>{item.departments!.map(unit=>unit.name).join(', ')}</dd></div>}
            <div><dt>분류번호</dt><dd><a href={categoryPath(item.categoryPath)}>{item.categoryCode}</a>
              <p className="muted">{item.categoryLabel}</p></dd></div>
            <div><dt>내용연수</dt><dd>{item.serviceLife === null ? '미등록' : `${item.serviceLife}년`}</dd></div>
            <div><dt>최종 수정일</dt><dd>{Number.isNaN(updated.getTime()) ? item.updatedAt
              : <time dateTime={updated.toISOString()}>{updated.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}</time>}</dd></div>
          </dl>
        </div>
        {item.combinedId && <PdfActions label="전체 장비정보 PDF 열람" resource={resource(item, '전체 장비정보', assetPath(item.combinedId))}
          open={() => setPdf(resource(item, '전체 장비정보', assetPath(item.combinedId!)))} />}
        {!item.combinedId && Boolean(item.hasPreviousPdf) && <p className="muted">기존 통합 PDF는 이 장비의 최신 정보와 다릅니다.</p>}
      </header>
      <nav className="card equipment-toc" aria-labelledby="toc-title">
        <h2 id="toc-title">목차</h2>
        <ol>{sections.map(([id, title]) => <li key={id}><a href={`#${id}`}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            if (window.location.hash !== `#${id}`) history.pushState(null, '', `#${id}`)
            jumpToSection()
          }}>{title}</a></li>)}</ol>
      </nav>
      <div className="public-stack equipment-reading">
      {sections.map(([id, title]) => (
        <details key={id} className="card equipment-section-panel" id={id} open>
          <summary><h2>{title}</h2><ChevronDown size={18} aria-hidden="true" /></summary>
          <div className="section-content"><SectionContent section={id} item={item} assetPath={assetPath} readPdf={setPdf} /></div>
        </details>
      ))}
      </div>
      {pdf && <PdfDialog resource={pdf} close={() => setPdf(undefined)} />}
    </article>
  )
}

export function EquipmentPage({ slug }: { slug: string }) {
  const result = usePublicData<EquipmentDetail>(`/api/equipment/${slug}`)
  const settings = useSiteSettings()
  const [report,setReport] = useState(false)
  useRecordView(slug,result.status === 'ready')
  return result.status === 'ready' ? <div className="public-stack"><div className="document-actions">
    <FavoriteButton slug={slug} />{settings.corrections && <button className="button button-quiet" aria-expanded={report} onClick={() => setReport(!report)}>오류 및 수정 요청</button>}
    </div>{report && settings.corrections && <CorrectionForm item={result.data} siteKey={settings.turnstileKey} />}<EquipmentArticle item={result.data} /></div>
    : <LoadNotice status={result.status} missing="장비를 찾을 수 없습니다" />
}
