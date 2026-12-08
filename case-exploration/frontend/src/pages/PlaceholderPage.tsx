import type { NavItem } from '../config/navigation'
import './PlaceholderPage.css'

export default function PlaceholderPage({ item }: { item: NavItem }) {
  const Icon = item.icon
  return (
    <div className="page">
      <header className="page-header">
        <h1 className="page-title">{item.label}</h1>
        <p className="page-subtitle">{item.description}</p>
      </header>
      <section className="placeholder-panel">
        <Icon size={28} strokeWidth={1} />
        <span className="placeholder-caption">Coming soon</span>
      </section>
    </div>
  )
}
