import {
  ArrowUpRight, Binoculars, Droplets, Hammer, LayoutGrid, Mountain,
  Scissors, Shield, Weight, Wrench,
} from 'lucide-react'
import { SearchForm } from './SearchForm'
import { DepartmentSelect } from './DepartmentSelect'
import { equipmentCategories } from '../data/equipment-categories'
import { categoryPath } from './public-paths'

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
        <h1 id="home-title">구조정보 공유 플랫폼</h1>
        <p>현장에 필요한 구조장비와 전문지식을 한곳에서</p>
        <SearchForm />
      </section>
      <section className="categories" aria-labelledby="equipment-heading">
        <h2 id="equipment-heading"><LayoutGrid size={21} aria-hidden="true" /> 구조장비</h2>
        <DepartmentSelect />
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
      <section className="categories" aria-labelledby="measurement-heading">
        <h2 id="measurement-heading"><LayoutGrid size={21} aria-hidden="true" /> 측정장비</h2>
        <ul className="category-grid"><li><a className="card category-card" href="/measurements"><span className="category-name">측정장비 정보</span><ArrowUpRight size={17} aria-hidden="true" /></a></li>
          <li><a className="card category-card" href="/measurements/calibration"><span className="category-name">검·교정 현황</span><ArrowUpRight size={17} aria-hidden="true" /></a></li></ul>
      </section>
      <a className="card insight-banner" href="/insights">
        <span><strong>구조 인사이트</strong><span>구조기술·현장 노하우·전문지식</span></span>
        <ArrowUpRight aria-hidden="true" />
      </a>
    </>
  )
}
