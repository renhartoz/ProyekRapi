import {
  ArrowRight,
  CircleAlert,
  Eye,
  FileCheck2,
  FileText,
  FolderGit,
  Info,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Alert, AlertDescription } from '../../components/ui/alert'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import type { HistoryItem, Page, Plan, TemplateType, Theme } from '../../types'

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

export interface HistoryViewProps {
  history: HistoryItem[]
  unreadCount: number
  selectedPlan: Plan
  theme: Theme
  profileName: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onOpenHistoryItem: (item: HistoryItem) => void
  onProfileImageError: () => void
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
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-muted-foreground">
        <FolderGit className="size-5" aria-hidden="true" />
      </span>
      <p className="max-w-md text-sm text-muted-foreground">
        Belum ada proyek yang dibuat pada sesi ini.
      </p>
      <Button onClick={() => onNavigate('create')}>
        Buat dokumen baru
        <ArrowRight aria-hidden="true" />
      </Button>
    </div>
  )
}

export function HistoryView({
  history,
  unreadCount,
  selectedPlan,
  theme,
  profileName,
  profileImageUrl,
  onNavigate,
  onThemeChange,
  onOpenHistoryItem,
  onProfileImageError,
}: HistoryViewProps) {
  return (
    <AppShell
      activePage="history"
      title="Riwayat proyek"
      eyebrow="ARSIP DOKUMEN"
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
          Temukan kembali dokumen yang pernah dibuat dan lanjutkan peninjauan.
        </p>
        <Card className="gap-0 overflow-hidden py-0">
          {history.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Proyek</TableHead>
                  <TableHead>Template</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Diubah</TableHead>
                  <TableHead>
                    <span className="sr-only">Aksi</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((item) => (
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
                    <TableCell className="text-right">
                      <ArrowRight
                        className="inline size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <EmptyState onNavigate={onNavigate} />
          )}
        </Card>
        <Alert>
          <Info className="size-4" aria-hidden="true" />
          <AlertDescription>
            Setiap proyek yang digenerate atau diekspor pada sesi ini dapat dibuka kembali di sini.
          </AlertDescription>
        </Alert>
      </div>
    </AppShell>
  )
}
