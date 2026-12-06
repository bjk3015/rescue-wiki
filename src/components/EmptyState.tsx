import { Archive } from 'lucide-react'

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="card empty-state">
      <Archive className="empty-icon" size={23} aria-hidden="true" />
      <div>
        <p className="empty-title">{title}</p>
        <p className="muted">{description}</p>
      </div>
    </div>
  )
}
