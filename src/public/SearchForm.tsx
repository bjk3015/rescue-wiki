import { Search } from 'lucide-react'
import { searchPath } from './public-paths'

export function SearchForm({ query = '' }: { query?: string }) {
  return (
    <form className="search-form" action={searchPath} role="search">
      <label className="search-field">
        <Search size={20} aria-hidden="true" />
        <span className="sr-only">장비명, 별칭, 제조사, 모델명, 분류번호 검색</span>
        <input name="q" type="search" placeholder="장비명, 제조사, 모델명 검색" defaultValue={query} required />
      </label>
      <button className="button button-primary" type="submit">검색</button>
    </form>
  )
}
