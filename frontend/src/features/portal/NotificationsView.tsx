import { CheckCheck, CircleAlert, FileText, Info, ShieldCheck, type LucideIcon } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Alert, AlertDescription } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import type { AppNotification, Page, Plan, Theme } from '../../types'

const NOTIFICATION_ICONS: Record<AppNotification['kind'], LucideIcon> = {
  security: ShieldCheck,
  review: CircleAlert,
  document: FileText,
}

export interface NotificationsViewProps {
  notifications: AppNotification[]
  unreadCount: number
  selectedPlan: Plan
  theme: Theme
  profileName: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onOpenNotification: (notification: AppNotification) => void
  onMarkAllNotificationsRead: () => void
  onProfileImageError: () => void
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-muted-foreground">
        <FileText className="size-5" aria-hidden="true" />
      </span>
      <p className="max-w-md text-sm text-muted-foreground">
        Belum ada notifikasi. Aktivitas generasi dan ekspor akan tampil di sini.
      </p>
    </div>
  )
}

export function NotificationsView({
  notifications,
  unreadCount,
  selectedPlan,
  theme,
  profileName,
  profileImageUrl,
  onNavigate,
  onThemeChange,
  onOpenNotification,
  onMarkAllNotificationsRead,
  onProfileImageError,
}: NotificationsViewProps) {
  return (
    <AppShell
      activePage="notifications"
      title="Notifikasi"
      eyebrow="PEMBARUAN AKUN"
      actions={
        <Button variant="outline" onClick={onMarkAllNotificationsRead} disabled={unreadCount === 0}>
          <CheckCheck aria-hidden="true" />
          Tandai semua dibaca
        </Button>
      }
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
          Informasi proses, keamanan, dan dokumen proyek Anda.
        </p>
        <Card className="gap-0 overflow-hidden py-0">
          <CardHeader className="border-b border-border py-4">
            <CardTitle>
              {unreadCount ? `${unreadCount} belum dibaca` : 'Semua sudah dibaca'}
            </CardTitle>
            <CardDescription>AKTIVITAS TERBARU</CardDescription>
          </CardHeader>
          {notifications.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border">
              {notifications.map((notification) => {
                const Icon = NOTIFICATION_ICONS[notification.kind]
                return (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => onOpenNotification(notification)}
                      className="flex w-full items-start gap-3 px-6 py-4 text-left transition-colors hover:bg-accent"
                    >
                      <span
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground',
                          notification.unread && 'bg-primary/10 text-primary',
                        )}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <strong className="truncate text-sm font-semibold">
                            {notification.title}
                          </strong>
                          {notification.unread && (
                            <span className="size-2 shrink-0 rounded-full bg-primary" />
                          )}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted-foreground">
                          {notification.message}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {notification.time}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyState />
          )}
        </Card>
        <Alert>
          <Info className="size-4" aria-hidden="true" />
          <AlertDescription>
            Notifikasi mengikuti aktivitas generasi dan ekspor proyek selama sesi aktif.
          </AlertDescription>
        </Alert>
      </div>
    </AppShell>
  )
}
