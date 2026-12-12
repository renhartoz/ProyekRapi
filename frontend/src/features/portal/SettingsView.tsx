import { Check, Moon, Sun } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import type { Page, Plan, Theme } from '../../types'

export interface SettingsViewProps {
  theme: Theme
  unreadCount: number
  selectedPlan: Plan
  profileName: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onProfileImageError: () => void
}

interface ThemeOptionProps {
  value: Theme
  active: boolean
  label: string
  detail: string
  icon: typeof Sun
  onSelect: (theme: Theme) => void
}

function ThemeOption({ value, active, label, detail, icon: Icon, onSelect }: ThemeOptionProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect(value)}
      className={cn(
        'flex items-center gap-3 rounded-lg border p-4 text-left transition-colors',
        active
          ? 'border-primary bg-primary/5'
          : 'border-border hover:border-primary hover:bg-accent',
      )}
    >
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
      {active && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
    </button>
  )
}

export function SettingsView({
  theme,
  unreadCount,
  selectedPlan,
  profileName,
  profileImageUrl,
  onNavigate,
  onThemeChange,
  onProfileImageError,
}: SettingsViewProps) {
  return (
    <AppShell
      activePage="settings"
      title="Pengaturan"
      eyebrow="PREFERENSI APLIKASI"
      theme={theme}
      onThemeChange={onThemeChange}
      unreadCount={unreadCount}
      plan={selectedPlan}
      profileName={profileName}
      profileImageUrl={profileImageUrl}
      onNavigate={onNavigate}
      onProfileImageError={onProfileImageError}
    >
      <div className="flex flex-col gap-6">
        <p className="text-sm text-muted-foreground">
          Sesuaikan tampilan ProyekRapi dengan suasana kerja yang nyaman.
        </p>
        <Card>
          <CardHeader>
            <CardTitle>Tema warna</CardTitle>
            <CardDescription>
              Pilih tema untuk semua halaman. Pilihan ini tersimpan di perangkat Anda.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div
              role="group"
              aria-label="Pilih tema warna"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              <ThemeOption
                value="light"
                active={theme === 'light'}
                label="Aura Terang"
                detail="Mode terang · Violet & Slate"
                icon={Sun}
                onSelect={onThemeChange}
              />
              <ThemeOption
                value="dark"
                active={theme === 'dark'}
                label="Aura Gelap"
                detail="Mode gelap · Obsidian & Violet"
                icon={Moon}
                onSelect={onThemeChange}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  )
}
