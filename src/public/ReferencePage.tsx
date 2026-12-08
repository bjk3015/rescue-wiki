import { referenceFile } from '../../shared/operations'
import { useState } from 'react'
import { pdfName } from '../../shared/pdf'
import { PdfActions, PdfDialog } from '../pdf/PdfDialog'
import { LoadNotice } from './EquipmentListings'
import { usePublicData } from './use-public-data'

export function ReferencePage({ id }: { id: string }) {
  const source = `/api/references/${encodeURIComponent(id)}`
  const result = usePublicData<{ version: string; title: string; source: string | null; description: string | null }>(source)
  const [open, setOpen] = useState(false)
  if (result.status !== 'ready') return <LoadNotice status={result.status} missing="공개 참고자료를 찾을 수 없습니다" />
  const { title, source: credit, description } = result.data
  const resource = { source: referenceFile(id,result.data.version), title, name: pdfName(title), reference: true }
  return <section className="card notice-page">
    <h1>{title}</h1>
    {credit && <p className="muted">{credit}</p>}
    {description && <p>{description}</p>}
    <PdfActions resource={resource} open={() => setOpen(true)} />
    {open && <PdfDialog resource={resource} close={() => setOpen(false)} />}
  </section>
}
