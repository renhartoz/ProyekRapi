import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Page, Plan, Theme } from '../../types'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { MobileNav } from './MobileNav'
import { PageHeader } from './PageHeader'

export interface AppShellProps {
  activePage: Page
  title: string
  eyebrow?: string
  actions?: ReactNode
  topbarActions?: ReactNode
  children: ReactNode
  contentClassName?: string
  showPageHeader?: boolean
  mainClassName?: string
  theme: Theme
  onThemeChange: (theme: Theme) => void
  unreadCount: number
  plan: Plan
  profileName: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
}

export function AppShell({
  activePage,
  title,
  eyebrow,
  actions,
  topbarActions,
  children,
  contentClassName,
  showPageHeader = true,
  mainClassName,
  theme,
  onThemeChange,
  unreadCount,
  plan,
  profileName,
  profileImageUrl,
  onNavigate,
  onProfileImageError,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <div className="flex h-dvh bg-background text-foreground">
      <Sidebar
        activePage={activePage}
        unreadCount={unreadCount}
        plan={plan}
        profileName={profileName}
        profileImageUrl={profileImageUrl}
        onNavigate={onNavigate}
        onProfileImageError={onProfileImageError}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          activePage={activePage}
          theme={theme}
          onThemeChange={onThemeChange}
          unreadCount={unreadCount}
          profileName={profileName}
          profileImageUrl={profileImageUrl}
          onNavigate={onNavigate}
          onProfileImageError={onProfileImageError}
          onMenuOpen={() => setMobileOpen(true)}
          actions={topbarActions}
        />
        <main className={cn('min-h-0 flex-1', mainClassName ?? 'overflow-y-auto')}>
          {showPageHeader ? (
            <div
              className={cn('mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8', contentClassName)}
            >
              <PageHeader title={title} eyebrow={eyebrow} actions={actions} />
              <div className="mt-6">{children}</div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
      <MobileNav
        open={mobileOpen}
        onOpenChange={setMobileOpen}
        activePage={activePage}
        unreadCount={unreadCount}
        onNavigate={onNavigate}
      />
    </div>
  )
}
