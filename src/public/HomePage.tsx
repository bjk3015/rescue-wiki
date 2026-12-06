import {
  ArrowUpRight, Binoculars, Droplets, Hammer, LayoutGrid, Mountain,
  Scissors, Search, Shield, Weight, Wrench,
} from 'lucide-react'
import { EmptyState } from '../components/EmptyState'
import { equipmentCategories } from '../data/equipment-categories'
import { categoryPath, searchPath } from './public-paths'

const categoryIcons = {
  '01': Wrench,
  '02': Mountain,
  '03': Droplets,
  '04': Shield,
  '05': Scissors,
  '06': Weight,
  '07': Binoculars,
  '08': Hammer,
} satisfies Record<(typeof equipmentCategories)[number]['code'], typeof Wrench>

export function HomePage() {
  return (
    <>
      <section className="card hero" aria-labelledby="home-title">
        <h1 id="home-title">구조위키</h1>
        <form className="search-form" action={searchPath} role="search" aria-describedby="search-status">
          <label className="search-field">
            <Search size={20} aria-hidden="true" />
            <span className="sr-only">장비명, 제조사, 모델명 검색</span>
            <input name="q" type="search" placeholder="장비명, 제조사, 모델명 검색" required />
          </label>
          <button className="button button-primary" type="submit">검색</button>
        </form>
        <p className="muted search-status" id="search-status">장비 검색 결과는 준비 중입니다.</p>
      </section>
      <section className="categories" aria-labelledby="equipment-heading">
        <h2 id="equipment-heading"><LayoutGrid size={21} aria-hidden="true" /> 구조장비(03)</h2>
        <ul className="category-grid">
          {equipmentCategories.map(({ code, name }) => {
            const Icon = categoryIcons[code]
            return (
              <li key={code}>
                <a className="card category-card" href={categoryPath(code)}>
                  <span className="category-meta">
                    <span className="category-icon"><Icon size={21} aria-hidden="true" /></span>
                    <ArrowUpRight className="category-arrow" size={17} aria-hidden="true" />
                  </span>
                  <span className="category-name">{name} <span className="badge">({code})</span></span>
                </a>
              </li>
            )
          })}
        </ul>
      </section>
      <section className="equipment-section" aria-labelledby="public-equipment-heading">
        <h2 id="public-equipment-heading">공개 장비</h2>
        <EmptyState title="등록된 공개 장비가 없습니다" description="장비가 공개되면 이곳에서 확인할 수 있습니다." />
      </section>
    </>
  )
}
