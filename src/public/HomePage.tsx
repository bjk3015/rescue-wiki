import { useSiteSettings } from './VisitorTools'
import {
  ArrowUpRight, Binoculars, Droplets, Hammer, LayoutGrid, Mountain,
  Scissors, Shield, Weight, Wrench,
} from 'lucide-react'
import { HomeEquipment } from './EquipmentListings'
import { SearchForm } from './SearchForm'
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
  const settings = useSiteSettings()
  return (
    <>
      <section className="card hero" aria-labelledby="home-title">
        <h1 id="home-title">구조위키</h1>
        {settings.intro && <p>{settings.intro}</p>}
        <SearchForm />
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
        <HomeEquipment />
      </section>
    </>
  )
}
