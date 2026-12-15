import { MeasurementList, MeasurementDetail } from './MeasurementPage'
import { CalibrationOverview } from './CalibrationOverview'
import { InsightsPage } from './InsightsPage'
import { FavoritesPage } from './VisitorTools'
import { ReferencePage } from './ReferencePage'
import { ArrowLeft } from 'lucide-react'
import { CategoryResults, SearchResults } from './EquipmentListings'
import { EquipmentPage } from './EquipmentPage'
import { searchPath } from './public-paths'

export function PublicPage({ path, query }: { path: string; query: string }) {
  if (path === '/measurements') return <MeasurementList />
  if (path === '/measurements/calibration' || path === '/measurements/calibration/devices') return <CalibrationOverview mode="devices" />
  if (path === '/measurements/calibration/projects') return <CalibrationOverview mode="projects" />
  const calibrationDevice=/^\/measurements\/calibration\/devices\/([\w-]+)$/.exec(path)
  if (calibrationDevice) return <CalibrationOverview mode="devices" id={calibrationDevice[1]} />
  const calibrationProject=/^\/measurements\/calibration\/projects\/([\w-]+)$/.exec(path)
  if (calibrationProject) return <CalibrationOverview mode="projects" id={calibrationProject[1]} />
  const measurement = /^\/measurements\/models\/([a-z0-9-]+)$/.exec(path)
  if (measurement) return <MeasurementDetail slug={measurement[1]} />
  const insight = /^\/insights(?:\/([a-z0-9-]+))?$/.exec(path)
  if (insight) return <InsightsPage id={insight[1]} />
  if (path === '/favorites') return <FavoritesPage />
  if (path === searchPath) return <SearchResults query={query} />
  const category = /^\/categories\/(\d+(?:-\d+){0,3})$/.exec(path)
  if (category) return <CategoryResults path={category[1]} />
  const reference = /^\/references\/([\w:-]+)$/.exec(path.replace(/%3A/gi, ':'))
  if (reference) return <ReferencePage id={reference[1]} />
  const equipment = /^\/equipment\/([a-z0-9-]+)$/.exec(path)
  if (equipment) return <EquipmentPage slug={equipment[1]} />

  let title = '페이지를 찾을 수 없습니다'
  let description = '홈에서 구조장비 분류를 확인할 수 있습니다.'

  if (path === '/favorites') {
    title = '즐겨찾기'
    description = '장비 즐겨찾기 기능은 준비 중입니다.'
  } else if (path === '/corrections') {
    title = '오류 및 수정 요청'
    description = '공개 장비 상세에서 오류 및 수정 요청을 제출할 수 있습니다.'
  }

  return (
    <section className="card notice-page">
      <h1>{title}</h1>
      <p className="muted">{description}</p>
      <a href="/" className="button button-quiet"><ArrowLeft size={18} aria-hidden="true" /> 홈으로</a>
    </section>
  )
}
