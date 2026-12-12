import {
  Bell,
  CircleUserRound,
  CreditCard,
  FilePlus2,
  History,
  LayoutDashboard,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import type { Page, Plan } from '../../types'

export const PAGE_LABELS: Record<Page, string> = {
  dashboard: 'Ringkasan',
  create: 'Buat Dokumen',
  history: 'Riwayat',
  notifications: 'Notifikasi',
  plans: 'Paket',
  settings: 'Pengaturan',
  profile: 'Profil',
  workspace: 'Riwayat',
}

export interface NavItem {
  id: Page
  label: string
  icon: LucideIcon
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Ruang Kerja',
    items: [
      { id: 'dashboard', label: PAGE_LABELS.dashboard, icon: LayoutDashboard },
      { id: 'create', label: PAGE_LABELS.create, icon: FilePlus2 },
      { id: 'history', label: PAGE_LABELS.history, icon: History },
    ],
  },
  {
    label: 'Akun',
    items: [
      { id: 'notifications', label: PAGE_LABELS.notifications, icon: Bell },
      { id: 'plans', label: PAGE_LABELS.plans, icon: CreditCard },
      { id: 'settings', label: PAGE_LABELS.settings, icon: Settings },
      { id: 'profile', label: PAGE_LABELS.profile, icon: CircleUserRound },
    ],
  },
]

export interface PlanInfo {
  label: string
  price: string
  period: string
  description: string
}

export const PLAN_INFO: Record<Plan, PlanInfo> = {
  project: {
    label: 'Paket Penyelesaian Proyek',
    price: 'Rp25.000',
    period: '/ proyek',
    description: 'Satu generasi dokumen teknis dan proposal dari repositori.',
  },
  monthly: {
    label: 'Langganan Bulanan',
    price: 'Rp50.000',
    period: '/ bulan',
    description: 'Revisi dokumentasi berulang untuk proyek yang terus berkembang.',
  },
}

export function isNavItemActive(activePage: Page, id: Page): boolean {
  if (activePage === 'workspace' && id === 'history') return true
  return activePage === id
}
