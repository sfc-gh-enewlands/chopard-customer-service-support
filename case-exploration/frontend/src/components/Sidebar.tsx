import { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Compass, Inbox, PanelLeftClose, PanelLeftOpen, type LucideIcon } from 'lucide-react'
import logo from '../assets/chopard-logo.svg?raw'
import { MODES, modeOfPath, sectionsFor, type AppMode, type NavItem } from '../config/navigation'
import './Sidebar.css'

const APP_VERSION = '0.1.0'
const MODE_KEY = 'chopard-cc.mode'
const LAST_PATH_KEY = 'chopard-cc.last-path.'
const MODE_ICON: Record<AppMode, LucideIcon> = { workbench: Inbox, explorer: Compass }

// The URL decides the mode; shared pages (Settings) keep whichever mode was last used.
function useMode(): [AppMode, (m: AppMode) => void] {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [mode, setMode] = useState<AppMode>(
    () => modeOfPath(pathname) ?? ((localStorage.getItem(MODE_KEY) as AppMode) || 'explorer'),
  )

  useEffect(() => {
    const own = modeOfPath(pathname)
    if (own && own !== mode) setMode(own)
    localStorage.setItem(LAST_PATH_KEY + (own ?? mode), pathname)
  }, [pathname])

  useEffect(() => {
    localStorage.setItem(MODE_KEY, mode)
  }, [mode])

  const switchTo = (m: AppMode) => {
    if (m === mode) return
    setMode(m)
    const home = MODES.find((x) => x.id === m)!.home
    navigate(localStorage.getItem(LAST_PATH_KEY + m) ?? home)
  }
  return [mode, switchTo]
}

function ModeToggle({ mode, onChange, collapsed }: { mode: AppMode; onChange: (m: AppMode) => void; collapsed: boolean }) {
  return (
    <div className={`mode-toggle${collapsed ? ' is-collapsed' : ''}`} role="tablist" aria-label="Interface">
      {MODES.map((m) => {
        const Icon = MODE_ICON[m.id]
        const active = m.id === mode
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`mode-option${active ? ' is-active' : ''}`}
            onClick={() => onChange(m.id)}
            title={collapsed ? `${m.label}: ${m.description}` : m.description}
          >
            <Icon size={collapsed ? 16 : 13} strokeWidth={1.6} />
            {!collapsed && <span>{m.label}</span>}
          </button>
        )
      })}
    </div>
  )
}

interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
}

function NavEntry({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const Icon = item.icon
  const content = (
    <>
      <span className="nav-icon">
        <Icon size={18} strokeWidth={1.5} />
        {collapsed && item.badge && <span className="nav-dot" aria-hidden />}
      </span>
      {!collapsed && <span className="nav-label">{item.label}</span>}
      {!collapsed && item.badge?.kind === 'pill' && (
        <span className="nav-pill">
          <span className="nav-pill-dot" aria-hidden />
          {item.badge.label}
        </span>
      )}
      {!collapsed && item.badge?.kind === 'count' && (
        <span className="nav-count">{item.badge.value}</span>
      )}
    </>
  )

  if (item.disabled) {
    return (
      <span className="nav-item is-disabled" title={collapsed ? item.label : undefined}>
        {content}
      </span>
    )
  }

  return (
    <NavLink
      to={item.path}
      end={item.path === '/'}
      className={({ isActive }) => `nav-item${isActive ? ' is-active' : ''}`}
      title={collapsed ? item.label : undefined}
      aria-label={item.label}
    >
      {content}
    </NavLink>
  )
}

export default function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose
  const [mode, setMode] = useMode()
  const sections = sectionsFor(mode)

  return (
    <aside className={`sidebar${collapsed ? ' is-collapsed' : ''}`}>
      <div className="sidebar-header">
        {!collapsed && (
          <div className="brand">
            <span className="brand-logo" dangerouslySetInnerHTML={{ __html: logo }} />
            <span className="brand-product">Customer Care</span>
            <span className="brand-version">v{APP_VERSION}</span>
            <ModeToggle mode={mode} onChange={setMode} collapsed={false} />
          </div>
        )}
        {collapsed && <span className="brand-monogram">C</span>}
        <button
          type="button"
          className="sidebar-toggle"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
        >
          <ToggleIcon size={18} strokeWidth={1.5} />
        </button>
        {collapsed && <ModeToggle mode={mode} onChange={setMode} collapsed />}
      </div>

      <nav className="sidebar-nav">
        {sections.filter((s) => !collapsed || s.items.length > 0).map((section, i) => (
          <div className="nav-section" key={section.title}>
            {collapsed ? (
              i > 0 && <hr className="nav-divider" />
            ) : (
              <div className="nav-section-title">
                {section.title}
                {section.comingSoon && <span className="nav-pill">Coming soon</span>}
              </div>
            )}
            {section.items.map((item) => (
              <NavEntry key={item.path} item={item} collapsed={collapsed} />
            ))}
          </div>
        ))}
      </nav>
    </aside>
  )
}
