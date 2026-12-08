import type { LucideIcon } from 'lucide-react'
import {
  Clock,
  Gem,
  Globe,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  MessageSquareText,
  Network,
  Orbit,
  Package,
  Settings,
  ShieldAlert,
  Smile,
  Tags,
  Undo2,
  Users,
  Wrench,
} from 'lucide-react'

export type NavBadge =
  | { kind: 'count'; value: number }
  | { kind: 'pill'; label: string }

export interface NavItem {
  path: string
  label: string
  icon: LucideIcon
  description: string
  badge?: NavBadge
  disabled?: boolean
}

// Two interfaces share one shell. Workbench: the customer care team's case tools.
// Explorer: performance, taxonomy and how the workbench agents are doing.
export type AppMode = 'workbench' | 'explorer'

export interface NavSection {
  title: string
  mode: AppMode | 'both'
  comingSoon?: boolean
  items: NavItem[]
}

export const SLA_HOURS = 48
export const SLA_TARGET_HOURS = 24

// Information architecture. Items marked disabled are not navigable yet (Coming soon).
export const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Explore',
    mode: 'explorer',
    items: [
      {
        path: '/',
        label: 'Customer Care Overview',
        icon: LayoutDashboard,
        description: 'Customer themes and headline case-closure performance against the 48h SLA.',
      },
      {
        path: '/cases',
        label: 'Cases',
        icon: Tags,
        description: 'Every case received, split by Salesforce Type, with cases per week stacked by type over any date range.',
      },
      {
        path: '/channels-regions',
        label: 'Channels & Regions',
        icon: Globe,
        description: 'Case mix by origin (boutique, email, WeChat, WhatsApp), country and language.',
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
      {
        path: '/products',
        label: 'Products',
        icon: Gem,
        description: 'Questions by collection and product reference (Alpine Eagle, Happy Sport, L.U.C ...).',
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
    ],
  },
  {
    title: 'Performance',
    mode: 'explorer',
    items: [
      {
        path: '/time-to-resolution',
        label: 'Time to Resolution',
        icon: Clock,
        description: 'Which Salesforce case types take the most time to close in total over the last year: case volume against time per case, by month of closure.',
      },
      {
        path: '/customer-satisfaction',
        label: 'Customer Satisfaction',
        icon: Smile,
        description: 'Not tracked today. Planned: an engineered CSAT score from the sentiment of each case conversation, checked against the optional NPS survey where a response exists.',
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
      {
        path: '/sla-breaches',
        label: 'SLA Breaches',
        icon: ShieldAlert,
        description: `Cases closed outside ${SLA_HOURS}h and open cases at risk, with drivers by dimension.`,
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
      {
        path: '/team',
        label: 'Team Performance',
        icon: Users,
        description: 'Case owner workload, closure rates and resolution time.',
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
    ],
  },
  {
    title: 'Workbench',
    mode: 'workbench',
    items: [
      {
        path: '/workbench',
        label: 'Open cases',
        icon: Inbox,
        description: 'Open cases by category: how many, how old, and how many are past the 48h SLA.',
      },
    ],
  },
  {
    title: 'Case Support',
    mode: 'workbench',
    items: [
      {
        path: '/case-support/product-information',
        label: 'Product Information',
        icon: MessageSquareText,
        description: 'Product information cases the agent has drafted or could not answer: review, edit and approve replies with the product and price data behind them.',
      },
      {
        path: '/case-support/order-information',
        label: 'Order Information',
        icon: Package,
        description: 'Order status, delivery and payment questions, answered from the order and shipment data.',
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
      {
        path: '/case-support/after-sales',
        label: 'After Sales Services',
        icon: Wrench,
        description: 'Repairs, servicing and warranty cases: status of the piece in the workshop and the reply to the customer.',
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
      {
        path: '/case-support/returns',
        label: 'Returns',
        icon: Undo2,
        description: 'Return and exchange requests: eligibility, the return process and refund status.',
        badge: { kind: 'pill', label: 'Coming soon' },
        disabled: true,
      },
    ],
  },
  {
    title: 'Agents',
    mode: 'explorer',
    items: [
      {
        path: '/agents/academy',
        label: 'Agent Academy',
        icon: GraduationCap,
        description:
          'How the workbench agents are doing: how often reviewers approve drafts unchanged, edit them or reject them, and how close each agent is to replying to customers directly.',
      },
    ],
  },
  {
    title: 'Docs',
    mode: 'explorer',
    items: [
      {
        path: '/docs/data-activation',
        label: 'Data Activation',
        icon: Network,
        description: 'Business surface, KPIs and the grain hierarchy linking data signals to time-to-resolution and satisfaction.',
      },
      {
        path: '/docs/synthetic-universe',
        label: 'Synthetic Universe',
        icon: Orbit,
        description:
          'The assumed world behind the demo data: who writes in, what they ask, how cases flow, and the deliberate noise built in to test analysis and agentic workflows.',
      },
    ],
  },
  {
    title: 'Manage',
    mode: 'both',
    items: [
      {
        path: '/settings',
        label: 'Settings',
        icon: Settings,
        description: 'Snowflake target the app reads from, defined in backend/targets.toml.',
      },
    ],
  },
]

export const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((s) => s.items)

export const MODES: { id: AppMode; label: string; home: string; description: string }[] = [
  { id: 'workbench', label: 'Workbench', home: '/workbench', description: 'Case tools for the customer care team' },
  { id: 'explorer', label: 'Explorer', home: '/', description: 'Performance, taxonomy and agent academy' },
]

export function sectionsFor(mode: AppMode) {
  return NAV_SECTIONS.filter((s) => s.mode === mode || s.mode === 'both')
}

// The mode a path belongs to, or null for pages shared by both (Settings).
export function modeOfPath(path: string): AppMode | null {
  const section = NAV_SECTIONS.find((s) => s.items.some((i) => i.path === path))
  return section && section.mode !== 'both' ? section.mode : null
}
