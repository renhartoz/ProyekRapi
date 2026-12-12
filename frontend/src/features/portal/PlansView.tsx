import { ArrowRight, Check, FileText, LockKeyhole, Sparkles } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import type { Page, Plan, Theme } from '../../types'

const PROJECT_FEATURES = [
  'Satu kali integrasi repositori',
  'README teknis siap ditinjau',
  'Proposal bisnis dalam template pilihan',
  'Ekspor Markdown dan PDF',
]

const MONTHLY_FEATURES = [
  'Fleksibilitas revisi dokumen berulang',
  'Cocok untuk proyek yang terus berkembang',
  'README dan proposal dalam satu alur',
  'Dukungan template kompetisi dan klien',
]

export interface PlansViewProps {
  selectedPlan: Plan
  theme: Theme
  unreadCount: number
  profileName: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onPlanSelect: (plan: Plan) => void
  onProfileImageError: () => void
}

interface PlanCardProps {
  plan: Plan
  selected: boolean
  featured?: boolean
  onSelect: (plan: Plan) => void
  onNavigate: (page: Page) => void
}

function PlanCard({ plan, selected, featured = false, onSelect, onNavigate }: PlanCardProps) {
  const isProject = plan === 'project'
  const Icon = isProject ? FileText : Sparkles
  const features = isProject ? PROJECT_FEATURES : MONTHLY_FEATURES

  return (
    <Card
      className={cn(
        'relative gap-5',
        selected && 'border-primary ring-1 ring-primary',
        featured && 'border-primary/40',
      )}
    >
      {featured && (
        <Badge variant="secondary" className="absolute -top-3 left-6">
          FLEKSIBEL UNTUK PROYEK AKTIF
        </Badge>
      )}
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <span className="flex size-10 items-center justify-center rounded-md bg-secondary text-muted-foreground">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <Badge variant="outline">{isProject ? 'SEKALI PAKAI' : 'BERLANGGANAN'}</Badge>
        </div>
        <CardTitle className="mt-2 text-lg!">
          {isProject ? 'Paket Penyelesaian Proyek' : 'Langganan Bulanan'}
        </CardTitle>
        <CardDescription>
          {isProject
            ? 'Untuk kebutuhan dokumentasi satu proyek.'
            : 'Untuk developer dengan kebutuhan revisi berulang.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="font-mono text-2xl font-semibold tabular-nums">
          {isProject ? 'Rp25.000' : 'Rp50.000'}
          <span className="text-sm font-normal text-muted-foreground">
            {isProject ? ' / proyek' : ' / bulan'}
          </span>
        </p>
        <ul className="flex flex-col gap-2">
          {features.map((feature) => (
            <li key={feature} className="flex items-start gap-2 text-sm text-muted-foreground">
              <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              {feature}
            </li>
          ))}
        </ul>
        {selected && (
          <Badge variant="secondary" className="self-start">
            Paket aktif
          </Badge>
        )}
        <Button
          className="self-start"
          onClick={() => {
            onSelect(plan)
            onNavigate('create')
          }}
        >
          {isProject ? 'Gunakan paket ini' : 'Pilih langganan'}
          <ArrowRight aria-hidden="true" />
        </Button>
      </CardContent>
    </Card>
  )
}

export function PlansView({
  selectedPlan,
  theme,
  unreadCount,
  profileName,
  profileImageUrl,
  onNavigate,
  onThemeChange,
  onPlanSelect,
  onProfileImageError,
}: PlansViewProps) {
  return (
    <AppShell
      activePage="plans"
      title="Pilih cara kerja yang cocok untukmu"
      eyebrow="PAKET PROYEKRAPI"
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
        <p className="max-w-2xl text-sm text-muted-foreground">
          Pilih kebutuhan satu proyek atau revisi berulang setiap bulan.
        </p>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <PlanCard
            plan="project"
            selected={selectedPlan === 'project'}
            onSelect={onPlanSelect}
            onNavigate={onNavigate}
          />
          <PlanCard
            plan="monthly"
            selected={selectedPlan === 'monthly'}
            featured
            onSelect={onPlanSelect}
            onNavigate={onNavigate}
          />
        </div>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <LockKeyhole className="size-4" aria-hidden="true" />
          Paket contoh untuk prototype. Pembayaran belum diaktifkan.
        </p>
      </div>
    </AppShell>
  )
}
