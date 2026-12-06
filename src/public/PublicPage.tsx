import { ArrowLeft } from 'lucide-react'
import { equipmentCategories } from '../data/equipment-categories'
import { categoryPath, searchPath } from './public-paths'

export function PublicPage({ path, query }: { path: string; query: string }) {
  const category = equipmentCategories.find(({ code }) => categoryPath(code) === path)
  let title = '페이지를 찾을 수 없습니다'
  let description = '홈에서 구조장비 분류를 확인할 수 있습니다.'

  if (category) {
    title = `${category.name}(${category.code})`
    description = '하위 분류와 장비 목록은 준비 중입니다.'
  } else if (path === searchPath) {
    title = '통합 검색'
    description = '장비 검색 결과는 준비 중입니다.'
  } else if (path === '/favorites') {
    title = '즐겨찾기'
    description = '장비 즐겨찾기 기능은 준비 중입니다.'
  } else if (path === '/corrections') {
    title = '오류 및 수정 요청'
    description = '오류 신고 및 수정 요청 접수 기능은 준비 중입니다.'
  }

  return (
    <section className="card notice-page">
      <h1>{title}</h1>
      {path === searchPath && query && <p>검색어: {query}</p>}
      <p className="muted">{description}</p>
      <a href="/" className="button button-quiet"><ArrowLeft size={18} aria-hidden="true" /> 홈으로</a>
    </section>
  )
}
