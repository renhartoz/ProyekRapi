import {
  ArrowRight,
  CircleAlert,
  Download,
  Eye,
  FileCheck2,
  FileText,
  FolderGit,
  Gauge,
  Info,
  Plus,
  ShieldCheck,
  Database,
  type LucideIcon,
} from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PLAN_INFO } from '../../components/layout/navigation'
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import { deriveDashboardMetrics } from '../../lib/dashboardMetrics'
import type { AppNotification, HistoryItem, Page, Plan, TemplateType, Theme } from '../../types'
import { SpecMatrixDialog } from './SpecMatrixDialog'

const TEMPLATE_LABELS: Record<TemplateType, string> = {
  GEMASTIK: 'GEMASTIK',
  NASA_SPACE_APPS: 'NASA Space Apps',
  CLIENT_HANDOVER: 'Client Handover',
}

const STATUS_ICONS: Record<string, LucideIcon> = {
  Diekspor: FileCheck2,
  'Menunggu klarifikasi': CircleAlert,
  'Siap ditinjau': Eye,
  Terverifikasi: ShieldCheck,
  'Sedang diproses': FileText,
  'Menunggu antrean': FileText,
  'Gagal diproses': CircleAlert,
}

const PIPELINE_STEPS = [
  {
    title: 'Pemindaian keamanan',
    detail: 'Berkas sensitif diblokir sebelum pengindeksan.',
    icon: ShieldCheck,
  },
  {
    title: 'Retrieval RAG',
    detail: 'Konteks kode aman, memo audio, dan catatan teks.',
    icon: Database,
  },
  {
    title: 'Hybrid Guardrails',
    detail: 'AUTOMATE · AUGMENT · NEEDS_INPUT.',
    icon: Gauge,
  },
  {
    title: 'Export Engine',
    detail: 'Proposal PDF dan README.md siap diunduh.',
    icon: Download,
  },
] satisfies { title: string; detail: string; icon: LucideIcon }[]

function KpiTile({ label, value, icon: Icon }: { label: string; value: string; icon: LucideIcon }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      </div>
      <p className="mt-2 font-mono text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const Icon = STATUS_ICONS[status] ?? FileText
  return (
    <Badge variant="outline" className="gap-1.5">
      <Icon className="size-3" aria-hidden="true" />
      {status}
    </Badge>
  )
}

function EmptyState({ onNavigate }: { onNavigate: (page: Page) => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-muted-foreground">
        <FileText className="size-5" aria-hidden="true" />
      </span>
      <h2 className="text-lg font-semibold">Belum ada proyek</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        Buat dokumen pertama Anda dari repositori GitHub, atau jelajahi contoh ruang kerja untuk
        melihat alur ProyekRapi.
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={() => onNavigate('create')}>
          <Plus aria-hidden="true" />
          Buat dokumen baru
        </Button>
        <Button variant="outline" onClick={() => onNavigate('workspace')}>
          Lihat contoh ruang kerja
        </Button>
      </div>
    </div>
  )
}

function PipelineCard({ blockedFileCount }: { blockedFileCount: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pipeline & keamanan</CardTitle>
        <CardDescription>Alur generasi dokumen dari repositori hingga ekspor.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3">
          {PIPELINE_STEPS.map((step) => {
            const Icon = step.icon
            return (
              <li className="flex items-start gap-3" key={step.title}>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{step.title}</span>
                  <span className="block text-xs text-muted-foreground">{step.detail}</span>
                </span>
              </li>
            )
          })}
        </ul>
        {blockedFileCount > 0 && (
          <p className="text-xs text-muted-foreground">
            <ShieldCheck className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />
            {blockedFileCount} berkas sensitif diblokir pada sesi ini.
          </p>
        )}
        <SpecMatrixDialog />
      </CardContent>
    </Card>
  )
}

function PlanCard({ plan, onNavigate }: { plan: Plan; onNavigate: (page: Page) => void }) {
  const info = PLAN_INFO[plan]
  return (
    <Card>
      <CardHeader>
        <CardTitle>Paket Anda</CardTitle>
        <CardDescription>Status paket aktif untuk ruang kerja ini.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm font-medium">{info.label}</p>
        <p className="font-mono text-2xl font-semibold tabular-nums">
          {info.price}
          <span className="text-sm font-normal text-muted-foreground">{info.period}</span>
        </p>
        <p className="text-sm text-muted-foreground">{info.description}</p>
        <Button variant="outline" onClick={() => onNavigate('plans')} className="self-start">
          Lihat semua paket
          <ArrowRight aria-hidden="true" />
        </Button>
      </CardContent>
    </Card>
  )
}

function NotificationsPreview({
  notifications,
  onNavigate,
  onOpenNotification,
}: {
  notifications: AppNotification[]
  onNavigate: (page: Page) => void
  onOpenNotification: (notification: AppNotification) => void
}) {
  const preview = notifications.slice(0, 3)
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Notifikasi terbaru</h3>
          <button
            type="button"
            onClick={() => onNavigate('notifications')}
            className="text-sm font-medium text-primary hover:underline"
          >
            Lihat semua
          </button>
        </div>
        <div className="flex flex-col gap-1">
          {preview.map((notification) => {
            const Icon =
              notification.kind === 'security'
                ? ShieldCheck
                : notification.kind === 'review'
                  ? CircleAlert
                  : FileText
            return (
              <button
                type="button"
                key={notification.id}
                onClick={() => onOpenNotification(notification)}
                className="flex items-start gap-3 rounded-md p-2 text-left transition-colors hover:bg-accent"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{notification.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {notification.message}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {notification.time}
                </span>
              </button>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

export interface OverviewViewProps {
  profileName: string
  profileImageUrl: string
  history: HistoryItem[]
  notifications: AppNotification[]
  unreadCount: number
  selectedPlan: Plan
  theme: Theme
  isMockApi: boolean
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onOpenHistoryItem: (item: HistoryItem) => void
  onOpenNotification: (notification: AppNotification) => void
  onProfileImageError: () => void
}

export function OverviewView({
  profileName,
  profileImageUrl,
  history,
  notifications,
  unreadCount,
  selectedPlan,
  theme,
  isMockApi,
  onNavigate,
  onThemeChange,
  onOpenHistoryItem,
  onOpenNotification,
  onProfileImageError,
}: OverviewViewProps) {
  const metrics = deriveDashboardMetrics(history)
  const firstName = profileName.trim().split(/\s+/)[0] || 'Pengguna'
  const recentProjects = history.slice(0, 5)
  const confidenceLabel = metrics.averageConfidence === null ? '—' : `${metrics.averageConfidence}%`

  return (
    <AppShell
      activePage="dashboard"
      title={`Halo, ${firstName}`}
      eyebrow="Ringkasan"
      actions={
        <Button onClick={() => onNavigate('create')}>
          <Plus aria-hidden="true" />
          Buat dokumen baru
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
        {isMockApi && (
          <Alert>
            <Info className="size-4" aria-hidden="true" />
            <AlertTitle>Mode demo aktif</AlertTitle>
            <AlertDescription>
              Generasi dan ekspor menggunakan data contoh selama backend belum diaktifkan.
            </AlertDescription>
          </Alert>
        )}

        <section aria-label="Ringkasan metrik" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KpiTile label="Proyek" value={String(metrics.projectCount)} icon={FolderGit} />
          <KpiTile label="Diekspor" value={String(metrics.exportedCount)} icon={FileCheck2} />
          <KpiTile
            label="Berkas diblokir"
            value={String(metrics.blockedFileCount)}
            icon={ShieldCheck}
          />
          <KpiTile label="Confidence rata-rata" value={confidenceLabel} icon={Gauge} />
        </section>

        <section aria-label="Proyek terbaru" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Proyek terbaru</h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-sm font-medium text-primary hover:underline"
              >
                Lihat semua
              </button>
            )}
          </div>
          {history.length > 0 ? (
            <Card className="gap-0 overflow-hidden py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Proyek</TableHead>
                    <TableHead>Template</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Diubah</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentProjects.map((item) => (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer"
                      tabIndex={0}
                      role="button"
                      aria-label={`Buka proyek ${item.projectTitle}`}
                      onClick={() => onOpenHistoryItem(item)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          onOpenHistoryItem(item)
                        }
                      }}
                    >
                      <TableCell>
                        <span className="flex items-center gap-2 font-medium">
                          <FolderGit
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.projectTitle}</span>
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {TEMPLATE_LABELS[item.templateType]}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={item.status} />
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {item.updatedAt}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : (
            <EmptyState onNavigate={onNavigate} />
          )}
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PipelineCard blockedFileCount={metrics.blockedFileCount} />
          <PlanCard plan={selectedPlan} onNavigate={onNavigate} />
        </div>

        {notifications.length > 0 && (
          <NotificationsPreview
            notifications={notifications}
            onNavigate={onNavigate}
            onOpenNotification={onOpenNotification}
          />
        )}
      </div>
    </AppShell>
  )
}
