import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import PlaceholderPage from './pages/PlaceholderPage'
import { ALL_NAV_ITEMS } from './config/navigation'

const COLLAPSE_KEY = 'chopard-cc.sidebar-collapsed'

const PAGES: Record<string, ComponentType> = {
  '/': lazy(() => import('./pages/overview/OverviewPage')),
  '/cases': lazy(() => import('./pages/explore/CasesPage')),
  '/channels-regions': lazy(() => import('./pages/explore/ChannelsRegionsPage')),
  '/products': lazy(() => import('./pages/explore/ProductsPage')),
  '/time-to-resolution': lazy(() => import('./pages/performance/TimeToResolutionPage')),
  '/sla-breaches': lazy(() => import('./pages/performance/SlaBreachesPage')),
  '/docs/data-activation': lazy(() => import('./pages/data-activation/DataActivationPage')),
  '/settings': lazy(() => import('./pages/settings/SettingsPage')),
  '/case-support/product-information': lazy(() => import('./pages/case-support/ProductInformationPage')),
  '/workbench': lazy(() => import('./pages/workbench/WorkbenchOverviewPage')),
  '/agents/academy': lazy(() => import('./pages/agents/AgentAcademyPage')),
  '/docs/synthetic-universe': lazy(() => import('./pages/synthetic-universe/SyntheticUniversePage')),
}

export default function App() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1')

  useEffect(() => {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0')
  }, [collapsed])

  return (
    <div className="app-shell">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <main className="app-main">
        <Routes>
          {ALL_NAV_ITEMS.map((item) => {
            const Page = PAGES[item.path]
            return (
              <Route
                key={item.path}
                path={item.path}
                element={
                  Page ? (
                    <Suspense fallback={null}>
                      <Page />
                    </Suspense>
                  ) : (
                    <PlaceholderPage item={item} />
                  )
                }
              />
            )
          })}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}
