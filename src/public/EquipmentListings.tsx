import { BackButton } from './BackButton'
import { EmptyState } from '../components/EmptyState'
import type { CategoryListing, EquipmentList } from '../../shared/public-equipment'
import { EquipmentResults } from './EquipmentResults'
import { categoryPath } from './public-paths'
import { SearchForm } from './SearchForm'
import { usePublicData } from './use-public-data'
import { DepartmentSelect, useEquipmentDepartment } from './DepartmentSelect'

export function LoadNotice({ status, missing = '페이지를 찾을 수 없습니다', loading = '불러오는 중…' }: {
  status: 'loading' | 'error' | 'missing'
  missing?: string
  loading?: string
}) {
  if (status === 'loading') return <p role="status" className="muted">{loading}</p>
  const isMissing = status === 'missing'
  return <div role="status"><EmptyState
    title={isMissing ? missing : '조회에 실패했습니다'}
    description={isMissing ? '홈에서 다른 장비나 분류를 찾아보세요.' : '잠시 후 페이지를 새로고침해 주세요.'}
  /></div>
}

export function HomeEquipment() {
  const department=useEquipmentDepartment()
  const result = usePublicData<EquipmentList>('/api/equipment'+(department?'?'+new URLSearchParams({department}):''))
  return result.status === 'ready'
    ? <EquipmentResults equipment={result.data.equipment} emptyTitle="등록된 공개 장비가 없습니다"
        emptyDescription="장비가 공개되면 이곳에서 확인할 수 있습니다." />
    : <LoadNotice status={result.status} />
}

export function SearchResults({ query }: { query: string }) {
  const department=useEquipmentDepartment()
  const result = usePublicData<EquipmentList>(`/api/equipment?${new URLSearchParams({ q: query, ...(department?{department}:{}) })}`)
  return (
    <section className="public-stack">
      <BackButton />
      <div className="card hero"><h1>통합 검색</h1><SearchForm query={query} /></div>
      <DepartmentSelect />
      {query ? <>
        <h2>‘{query}’ 검색 결과</h2>
        {result.status === 'ready'
          ? <EquipmentResults equipment={result.data.equipment} emptyTitle="검색 결과가 없습니다"
              emptyDescription="장비명, 별칭, 제조사, 모델명 또는 분류번호를 확인해 주세요." />
          : <LoadNotice status={result.status} loading="검색 중…" />}
      </> : <EmptyState title="검색어를 입력해 주세요" description="장비명, 별칭, 제조사, 모델명 또는 분류번호로 찾을 수 있습니다." />}
    </section>
  )
}

export function CategoryResults({ path }: { path: string }) {
  const department=useEquipmentDepartment()
  const result = usePublicData<CategoryListing>(`/api/categories/${path}${department?'?'+new URLSearchParams({department}):''}`)
  if (result.status !== 'ready') return <LoadNotice status={result.status} missing="분류를 찾을 수 없습니다" />
  const { trail, children, equipment } = result.data
  const current = trail[trail.length - 1]
  return (
    <section className="public-stack">
      <BackButton fallback="/" />
      <nav aria-label="분류 경로">
        <ol className="category-trail">
          <li><a href="/">구조장비(03)</a></li>
          {trail.map((item) => (
            <li key={item.path}>{item.path === path
              ? <span aria-current="page">{item.name}({item.code})</span>
              : <a href={categoryPath(item.path)}>{item.name}({item.code})</a>}
            </li>
          ))}
        </ol>
      </nav>
      <h1>{current.name}({current.code})</h1>
      <DepartmentSelect />
      {children.length > 0 && <section aria-labelledby="child-categories">
        <h2 id="child-categories">하위 분류</h2>
        <ul className="category-grid">
          {children.map((item) => <li key={item.path}>
            <a className="card category-card child-category" href={categoryPath(item.path)}>
              {item.name} <span className="badge">({item.code})</span>
            </a>
          </li>)}
        </ul>
      </section>}
      <section aria-labelledby="category-equipment">
        <h2 id="category-equipment">공개 장비</h2>
        <EquipmentResults equipment={equipment} emptyTitle="이 분류의 공개 장비가 없습니다"
          emptyDescription="상위 분류로 이동하거나 다른 분류를 선택해 주세요." />
      </section>
    </section>
  )
}
