import { LayoutGrid } from 'lucide-react'
import { equipmentCategories } from '../data/equipment-categories'

export function HomePage() {
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">구조위키</h1>
      <section aria-labelledby="equipment-heading" className="mt-8">
        <h2 id="equipment-heading" className="mb-4 flex items-center gap-2 text-xl font-semibold">
          <LayoutGrid size={20} aria-hidden="true" />
          구조장비(03)
        </h2>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {equipmentCategories.map(({ code, name }) => (
            <li
              key={code}
              className="rounded-lg border border-line bg-panel px-3 py-4 font-medium break-keep sm:px-4"
            >
              {name}<span className="inline-block text-muted">({code})</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
