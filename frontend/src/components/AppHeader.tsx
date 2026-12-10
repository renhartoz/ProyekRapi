import type { ReactNode } from 'react'
import {
  Bell,
  CreditCard,
  FileText,
  History,
  LayoutDashboard,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import type { Page } from '../types'

const navigationItems = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { id: 'create', label: 'Buat Dokumen', icon: FileText },
  { id: 'plans', label: 'Paket', icon: CreditCard },
  { id: 'history', label: 'Riwayat', icon: History },
] satisfies { id: Page; label: string; icon: LucideIcon }[]

export interface AppHeaderProps {
  activePage: Page
  onNavigate: (page: Page) => void
  unreadCount?: number
  logoSrc: string
  profileImageUrl: string
  onProfileImageError: () => void
  variant?: 'default' | 'workspace'
  workspaceActions?: ReactNode
}

export function AppHeader({
  activePage,
  onNavigate,
  unreadCount = 0,
  logoSrc,
  profileImageUrl,
  onProfileImageError,
  variant = 'default',
  workspaceActions,
}: AppHeaderProps) {
  const brandButton = (
    <button
      className="brand"
      type="button"
      aria-label="ProyekRapi beranda"
      onClick={() => onNavigate('dashboard')}
    >
      <span className="brand-mark rainbow-interactive" aria-hidden="true">
        <img src={logoSrc} alt="" />
      </span>
      <span className="brand-name">
        Proyek<span>Rapi</span>
      </span>
    </button>
  )

  const accountButtons = (
    <>
      <button
        className={`notification-button rainbow-interactive ${activePage === 'notifications' ? 'active' : ''}`}
        type="button"
        onClick={() => onNavigate('notifications')}
        aria-label={`Buka notifikasi, ${unreadCount} belum dibaca`}
      >
        <Bell size={17} />
        {unreadCount > 0 && <span className="notification-indicator">{unreadCount}</span>}
      </button>
      <button
        className={`notification-button settings-button rainbow-interactive ${activePage === 'settings' ? 'active' : ''}`}
        type="button"
        onClick={() => onNavigate('settings')}
        aria-label="Buka pengaturan"
      >
        <Settings size={17} />
      </button>
      <button
        className={`avatar-button rainbow-interactive ${activePage === 'profile' ? 'active' : ''}`}
        type="button"
        onClick={() => onNavigate('profile')}
        aria-label="Buka profil"
      >
        {profileImageUrl ? <img src={profileImageUrl} alt="" onError={onProfileImageError} /> : 'P'}
      </button>
    </>
  )

  return (
    <header
      className={`${variant === 'workspace' ? 'workspace-header' : 'app-header'} app-shell-header`}
    >
      {variant === 'workspace' ? <div className="header-left">{brandButton}</div> : brandButton}
      <nav className="app-navigation" aria-label="Navigasi utama">
        {navigationItems.map((item) => {
          const Icon = item.icon
          const isActive =
            variant === 'workspace' && activePage === 'workspace'
              ? item.id === 'create'
              : activePage === item.id
          return (
            <button
              className={`top-nav-item rainbow-interactive ${isActive ? 'active' : ''}`}
              type="button"
              key={item.id}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={15} />
              {item.label}
            </button>
          )
        })}
      </nav>
      {variant === 'workspace' ? (
        <div className="workspace-actions">
          {workspaceActions}
          {accountButtons}
        </div>
      ) : (
        <div className="header-account-actions">{accountButtons}</div>
      )}
    </header>
  )
}
