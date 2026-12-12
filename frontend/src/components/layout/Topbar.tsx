import type { ReactNode } from 'react'
import { Bell, ChevronRight, CircleUserRound, Menu, Moon, Settings, Sun } from 'lucide-react'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import type { Page, Theme } from '../../types'
import { PAGE_LABELS } from './navigation'
import { ProfileAvatar } from './Sidebar'

export interface TopbarProps {
  activePage: Page
  theme: Theme
  onThemeChange: (theme: Theme) => void
  unreadCount: number
  profileName: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
  onMenuOpen: () => void
  actions?: ReactNode
}

export function Topbar({
  activePage,
  theme,
  onThemeChange,
  unreadCount,
  profileName,
  profileImageUrl,
  onNavigate,
  onProfileImageError,
  onMenuOpen,
  actions,
}: TopbarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-card px-4 sm:px-6">
      <button
        type="button"
        onClick={onMenuOpen}
        className="flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:hidden"
        aria-label="Buka menu navigasi"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="hidden text-muted-foreground transition-colors hover:text-foreground sm:block"
        >
          ProyekRapi
        </button>
        <ChevronRight className="hidden size-4 text-muted-foreground sm:block" aria-hidden="true" />
        <span className="truncate font-medium">{PAGE_LABELS[activePage]}</span>
      </nav>
      <div className="ml-auto flex items-center gap-1">
        {actions}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onThemeChange(theme === 'light' ? 'dark' : 'light')}
          aria-label={theme === 'light' ? 'Aktifkan tema gelap' : 'Aktifkan tema terang'}
        >
          {theme === 'light' ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onNavigate('notifications')}
          aria-label={`Buka notifikasi, ${unreadCount} belum dibaca`}
          className="relative"
        >
          <Bell aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-medium leading-none text-primary-foreground">
              {unreadCount}
            </span>
          )}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="ml-1 flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              aria-label="Buka menu profil"
            >
              <ProfileAvatar
                profileName={profileName}
                profileImageUrl={profileImageUrl}
                onProfileImageError={onProfileImageError}
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>{profileName}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onNavigate('profile')}>
              <CircleUserRound aria-hidden="true" />
              Profil
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onNavigate('settings')}>
              <Settings aria-hidden="true" />
              Pengaturan
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
