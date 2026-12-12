import { cn } from '@/lib/utils'
import { BrandMark } from '../BrandMark'
import { Badge } from '../ui/badge'
import type { Page, Plan } from '../../types'
import { NAV_GROUPS, PLAN_INFO, isNavItemActive } from './navigation'

export interface SidebarNavProps {
  activePage: Page
  unreadCount: number
  onNavigate: (page: Page) => void
}

export function SidebarNav({ activePage, unreadCount, onNavigate }: SidebarNavProps) {
  return (
    <nav aria-label="Navigasi utama" className="flex flex-col gap-5 px-3">
      {NAV_GROUPS.map((group) => (
        <div className="flex flex-col gap-1" key={group.label}>
          <p className="px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {group.label}
          </p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const Icon = item.icon
              const active = isNavItemActive(activePage, item.id)
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'sidebar-nav-item flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      active
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <Badge variant="secondary" className="ml-auto font-mono text-xs">
                        {unreadCount}
                      </Badge>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export function ProfileAvatar({
  profileName,
  profileImageUrl,
  onProfileImageError,
  className,
}: {
  profileName: string
  profileImageUrl: string
  onProfileImageError: () => void
  className?: string
}) {
  const initial = profileName.trim() ? profileName.trim().charAt(0).toUpperCase() : 'P'
  return (
    <span
      className={cn(
        'flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-medium',
        className,
      )}
    >
      {profileImageUrl ? (
        <img
          src={profileImageUrl}
          alt=""
          className="size-full object-cover"
          onError={onProfileImageError}
        />
      ) : (
        initial
      )}
    </span>
  )
}

export interface SidebarProps {
  activePage: Page
  unreadCount: number
  plan: Plan
  profileName: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
}

export function Sidebar({
  activePage,
  unreadCount,
  plan,
  profileName,
  profileImageUrl,
  onNavigate,
  onProfileImageError,
}: SidebarProps) {
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-card md:flex">
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-5">
        <span className="flex size-7 items-center justify-center" aria-hidden="true">
          <BrandMark size="sm" />
        </span>
        <span className="text-sm font-semibold tracking-tight">
          Proyek<span className="text-primary">Rapi</span>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-4">
        <SidebarNav activePage={activePage} unreadCount={unreadCount} onNavigate={onNavigate} />
      </div>
      <div className="shrink-0 border-t border-border p-3">
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Paket Anda
          </p>
          <p className="mt-1 text-sm font-medium">{PLAN_INFO[plan].label}</p>
          <button
            type="button"
            onClick={() => onNavigate('plans')}
            className="mt-2 text-xs font-medium text-primary hover:underline"
          >
            Kelola paket
          </button>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="mt-3 flex w-full items-center gap-3 rounded-md p-2 text-left transition-colors hover:bg-accent"
        >
          <ProfileAvatar
            profileName={profileName}
            profileImageUrl={profileImageUrl}
            onProfileImageError={onProfileImageError}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{profileName}</span>
            <span className="block truncate text-xs text-muted-foreground">Lihat profil</span>
          </span>
        </button>
      </div>
    </aside>
  )
}
