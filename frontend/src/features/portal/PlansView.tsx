import { ArrowRight, Check, FileText, LockKeyhole, Sparkles } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import type { BillingPlan, BillingStatus, Page, Plan, Theme } from '../../types'

const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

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
  billingPlans?: BillingPlan[]
  billingStatus?: BillingStatus | null
  isApiMode?: boolean
  isBillingBusy?: boolean
  subscriptionsEnabled?: boolean
  onCheckout?: (plan: 'pro' | 'project_pack', mode?: 'invoice' | 'subscription') => void
  onCancel?: () => void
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
        <CardTitle className="mt-2 text-lg">{isProject ? 'Paket Proyek' : 'Pro Bulanan'}</CardTitle>
        <CardDescription>
          {isProject
            ? 'Untuk kebutuhan dokumentasi satu proyek.'
            : 'Untuk developer dengan kebutuhan revisi berulang.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="font-mono text-2xl font-semibold tabular-nums">
          {isProject ? 'Rp29.000' : 'Rp99.000'}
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
  billingPlans = [],
  billingStatus = null,
  isApiMode = false,
  isBillingBusy = false,
  subscriptionsEnabled = false,
  onCheckout,
  onCancel,
  onNavigate,
  onThemeChange,
  onPlanSelect,
  onProfileImageError,
}: PlansViewProps) {
  const serverPlans = isApiMode
    ? billingPlans.filter((plan) => plan.plan === 'project_pack' || plan.plan === 'pro')
    : []
  const isInternal = billingStatus?.plan === 'internal'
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
        {isApiMode ? (
          <>
            {isInternal && (
              <div className="billing-internal-banner rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                Akses internal aktif: kuota tidak terbatas dan tidak ada penagihan.
              </div>
            )}
            {billingStatus && (
              <Card className="billing-status-card">
                <CardHeader>
                  <CardTitle className="text-base">Status penagihan</CardTitle>
                  <CardDescription>
                    Paket aktif: {billingStatus.plan} · sumber: {billingStatus.source}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-sm">
                  <p>
                    Proyek: {billingStatus.projects_used}/
                    {billingStatus.unlimited ? '∞' : billingStatus.projects_limit} · Ekspor:{' '}
                    {billingStatus.exports_used}/
                    {billingStatus.unlimited ? '∞' : billingStatus.exports_limit}
                  </p>
                  {billingStatus.current_period_end && (
                    <p className="text-muted-foreground">
                      Aktif sampai{' '}
                      {new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' }).format(
                        new Date(billingStatus.current_period_end),
                      )}
                    </p>
                  )}
                  {billingStatus.plan === 'pro' &&
                    billingStatus.status === 'active' &&
                    !billingStatus.cancel_at_period_end &&
                    onCancel && (
                      <Button
                        variant="outline"
                        className="self-start"
                        onClick={onCancel}
                        disabled={isBillingBusy}
                      >
                        Batalkan perpanjangan
                      </Button>
                    )}
                  {billingStatus.cancel_at_period_end && (
                    <p className="text-muted-foreground">
                      Perpanjangan dibatalkan; akses berakhir pada akhir periode.
                    </p>
                  )}
                  {billingStatus.invoices.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <strong className="text-xs uppercase tracking-wide text-muted-foreground">
                        Invoice terakhir
                      </strong>
                      {billingStatus.invoices.slice(0, 5).map((invoice) => (
                        <a
                          key={invoice.id}
                          className="text-xs underline underline-offset-2"
                          href={invoice.invoice_url}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          {invoice.plan} · {idrFormatter.format(invoice.amount)} · {invoice.status}
                        </a>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {serverPlans.map((plan) => {
                const active = billingStatus?.plan === plan.plan
                return (
                  <Card
                    key={plan.plan}
                    className={cn('gap-5', active && 'border-primary ring-1 ring-primary')}
                  >
                    <CardHeader>
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-lg">{plan.name}</CardTitle>
                        <Badge variant="outline">
                          {plan.interval === 'month' ? 'BULANAN' : 'SEKALI BAYAR'}
                        </Badge>
                      </div>
                      <CardDescription>
                        {plan.plan === 'pro'
                          ? 'Kuota bulanan untuk pemakaian berulang.'
                          : 'Satu proyek dengan ekspor terbatas, tanpa reset bulanan.'}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                      <p className="font-mono text-2xl font-semibold tabular-nums">
                        {idrFormatter.format(plan.price_idr)}
                        <span className="text-sm font-normal text-muted-foreground">
                          {plan.interval === 'month' ? ' / bulan' : ' / paket'}
                        </span>
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {plan.projects} proyek · {plan.exports} ekspor
                      </p>
                      {active ? (
                        <Badge variant="secondary" className="self-start">
                          Paket aktif
                        </Badge>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            className="self-start"
                            disabled={isBillingBusy || isInternal}
                            onClick={() => onCheckout?.(plan.plan as 'pro' | 'project_pack')}
                          >
                            {plan.plan === 'pro' ? 'Langganan sekarang' : 'Beli paket'}
                            <ArrowRight aria-hidden="true" />
                          </Button>
                          {plan.plan === 'pro' && subscriptionsEnabled && (
                            <Button
                              variant="outline"
                              disabled={isBillingBusy || isInternal}
                              onClick={() => onCheckout?.('pro', 'subscription')}
                            >
                              Langganan otomatis
                            </Button>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )
              })}
            </div>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <LockKeyhole className="size-4" aria-hidden="true" />
              Pembayaran diproses oleh Xendit. Kartu dan token tidak disimpan di server kami.
            </p>
          </>
        ) : (
          <>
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
          </>
        )}
      </div>
    </AppShell>
  )
}
